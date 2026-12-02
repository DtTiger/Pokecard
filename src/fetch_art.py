# -*- coding: utf-8 -*-
"""下载各版本精灵图（jsdelivr 多源回退），并生成图鉴名单与统一 webp 素材。"""
import json, os, io, time, urllib.request, threading
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.abspath(__file__))        # src/
REPO = os.path.dirname(ROOT)                              # 仓库根
RAW = os.path.join(REPO, '.cache', 'raw')                 # 下载缓存，已在 .gitignore
ART = os.path.join(REPO, 'art')                           # 最终素材
DATA = os.path.join(ROOT, 'data')
SHA = 'c0542f7c51215d9672439012838c99f520596cbd'   # PokeAPI/sprites 固定提交，来自 Pokemon 工程 manifest
CDN = [
    'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@{sha}/sprites/pokemon/{path}',
    'https://gcore.jsdelivr.net/gh/PokeAPI/sprites@{sha}/sprites/pokemon/{path}',
    'https://testingcf.jsdelivr.net/gh/PokeAPI/sprites@{sha}/sprites/pokemon/{path}',
]
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'}

# 精灵图目录 → 使用它的版本
SETS = {
    'red-blue':            ('generation-i/red-blue',                  ['red', 'green', 'blue']),
    'yellow':              ('generation-i/yellow',                    ['yellow']),
    'gold':                ('generation-ii/gold',                     ['gold']),
    'silver':              ('generation-ii/silver',                   ['silver']),
    'crystal':             ('generation-ii/crystal',                  ['crystal']),
    'ruby-sapphire':       ('generation-iii/ruby-sapphire',           ['ruby', 'sapphire']),
    'emerald':             ('generation-iii/emerald',                 ['emerald']),
    'firered-leafgreen':   ('generation-iii/firered-leafgreen',       ['firered', 'leafgreen']),
    'diamond-pearl':       ('generation-iv/diamond-pearl',            ['diamond', 'pearl']),
    'platinum':            ('generation-iv/platinum',                 ['platinum']),
    'heartgold-soulsilver':('generation-iv/heartgold-soulsilver',     ['heartgold', 'soulsilver']),
    'black-white':         ('generation-v/black-white',               ['black', 'white', 'black2', 'white2']),
    'x-y':                 ('generation-vi/x-y',                      ['x', 'y']),
    'oras':                ('generation-vi/omega-ruby-alpha-sapphire', ['or', 'as']),
    # 第七世代之后官方没有按作品拆分的精灵图，统一使用 Pokémon HOME 的 3D 模型
    'home':                ('home',                                    ['sun', 'moon', 'us', 'um', 'sword', 'shield', 'bd', 'sp', 'pla', 'scarlet', 'violet']),
}

POKEDEX_NAMES = {
    'kanto': ['red', 'green', 'blue', 'yellow', 'firered', 'leafgreen'],
    'original-johto': ['gold', 'silver', 'crystal'],
    'hoenn': ['ruby', 'sapphire', 'emerald'],
    'original-sinnoh': ['diamond', 'pearl', 'bd', 'sp'],
    'extended-sinnoh': ['platinum'],
    'updated-johto': ['heartgold', 'soulsilver'],
    'original-unova': ['black', 'white'],
    'updated-unova': ['black2', 'white2'],
    'kalos': ['x', 'y'],
    'updated-hoenn': ['or', 'as'],
    'original-alola': ['sun', 'moon'],
    'updated-alola': ['us', 'um'],
    'galar': ['sword', 'shield'],
    'hisui': ['pla'],
    'paldea': ['scarlet', 'violet'],
}
DEX_ENDPOINTS = {
    'kalos': ['kalos-central', 'kalos-coastal', 'kalos-mountain'],
    'galar': ['galar', 'isle-of-armor', 'crown-tundra'],
    'paldea': ['paldea', 'kitakami', 'blueberry'],
}

lock = threading.Lock()
done = [0]


def http_json(url, timeout=40):
    for _ in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                return json.load(r)
        except Exception:
            time.sleep(1.5)
    raise RuntimeError('json fail ' + url)


def fetch_rosters():
    path = os.path.join(DATA, 'rosters.json')
    if os.path.exists(path):
        return json.load(open(path, encoding='utf-8'))
    out = {}
    for key, endpoints in DEX_ENDPOINTS.items():
        ids = set()
        for ep in endpoints:
            d = http_json(f'https://pokeapi.co/api/v2/pokedex/{ep}')
            for e in d['pokemon_entries']:
                ids.add(int(e['pokemon_species']['url'].rstrip('/').split('/')[-1]))
        out[key] = sorted(ids)
        print('roster', key, len(ids))
    for key in POKEDEX_NAMES:
        if key in out:
            continue
        d = http_json(f'https://pokeapi.co/api/v2/pokedex/{key}')
        out[key] = sorted({int(e['pokemon_species']['url'].rstrip('/').split('/')[-1]) for e in d['pokemon_entries']})
        print('roster', key, len(out[key]))
    os.makedirs(DATA, exist_ok=True)
    json.dump(out, open(path, 'w', encoding='utf-8'))
    return out


def download(path_in_repo, dest):
    if os.path.exists(dest) and os.path.getsize(dest) > 100:
        return True
    for base in CDN:
        url = base.format(sha=SHA, path=path_in_repo)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                body = r.read()
            if len(body) > 100:
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                with open(dest, 'wb') as f:
                    f.write(body)
                return True
        except Exception:
            continue
    return False


def main():
    rosters = fetch_rosters()
    # 每个套装需要哪些宝可梦：使用该套装的所有版本名单的并集
    tasks = []
    for set_id, (dirname, vers) in SETS.items():
        need = set()
        for v in vers:
            for key, vlist in POKEDEX_NAMES.items():
                if v in vlist:
                    need |= set(rosters[key])
        for pid in sorted(need):
            tasks.append((set_id, dirname, pid))
    print('download tasks', len(tasks))

    fails = []
    def work(t):
        set_id, dirname, pid = t
        dest = os.path.join(RAW, set_id, f'{pid}.png')
        path_in_repo = f'other/home/{pid}.png' if set_id == 'home' else f'versions/{dirname}/{pid}.png'
        ok = download(path_in_repo, dest)
        with lock:
            done[0] += 1
            if done[0] % 100 == 0:
                print('progress', done[0], '/', len(tasks), flush=True)
        if not ok:
            fails.append(t)

    with ThreadPoolExecutor(max_workers=14) as ex:
        list(ex.map(work, tasks))
    print('missing', len(fails))
    json.dump([f'{s}/{p}' for s, _, p in fails], open(os.path.join(DATA, 'missing.json'), 'w'), indent=1)

    # 转 webp
    from PIL import Image
    total = 0
    for set_id, (dirname, vers) in SETS.items():
        src_dir = os.path.join(RAW, set_id)
        out_dir = os.path.join(ART, set_id)
        os.makedirs(out_dir, exist_ok=True)
        if not os.path.isdir(src_dir):
            continue
        for f in os.listdir(src_dir):
            if not f.endswith('.png'):
                continue
            pid = f[:-4]
            dst = os.path.join(out_dir, pid + '.webp')
            try:
                im = Image.open(os.path.join(src_dir, f)).convert('RGBA')
                bb = im.getbbox()
                if bb:
                    im = im.crop(bb)
                if max(im.size) > 240:
                    im.thumbnail((224, 224), Image.BILINEAR)
                im.save(dst, 'WEBP', quality=86, method=4)
                total += os.path.getsize(dst)
            except Exception as e:
                print('convert fail', set_id, pid, e)
    print('webp total MB', round(total / 1048576, 2))


if __name__ == '__main__':
    main()
