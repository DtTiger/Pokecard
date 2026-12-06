# -*- coding: utf-8 -*-
"""把原版 100.html 改造成宝可梦版：注入数据 + 逻辑补丁，其余原样保留。"""
import argparse, base64, hashlib, json, os, re, shutil
from collections import defaultdict
from pathlib import Path

from card_versions import VERS, special_version_overrides

ROOT = os.path.dirname(os.path.abspath(__file__))        # src/
REPO = os.path.dirname(ROOT)                              # 仓库根
SRC = os.path.join(ROOT, 'base', '100.html')              # 原版外壳
OUT = os.path.join(REPO, 'index.html')                    # 产出

parser = argparse.ArgumentParser()
parser.add_argument('--cdn-url', default='https://dttiger-pokecard-assets.pages.dev/')
parser.add_argument('--mirror-dir', type=Path, help='生成可直接上传至 Cloudflare Pages 的静态资源目录')
args = parser.parse_args()
cdn_url = args.cdn_url.rstrip('/') + '/'

pokedex = json.load(open(os.path.join(ROOT, 'data', 'pokedex.json'), encoding='utf-8'))
rosters = json.load(open(os.path.join(ROOT, 'data', 'rosters.json'), encoding='utf-8'))
special_forms = json.load(open(os.path.join(ROOT, 'data', 'special_forms.json'), encoding='utf-8'))
# PokéAPI pokemon_stats.csv, pokemon_stats_past.csv and pokemon_forms.csv.
stat_history = json.loads((Path(ROOT) / 'data' / 'stat_history.json').read_text(encoding='utf-8'))
current_stats = {int(id_): stats for id_, stats in stat_history['current'].items()}
past_stats = defaultdict(list)
for id_, end_gen, stat_id, value in stat_history['past']:
    past_stats[id_].append((end_gen, stat_id, value))
for rows in past_stats.values():
    rows.sort(reverse=True)
shape_versions = special_version_overrides(stat_history)


def stats_for_generation(id_, base, generation):
    stats = list(base)
    for end_gen, stat_id, value in past_stats.get(id_, ()):
        if generation <= end_gen and 1 <= stat_id <= 6:
            stats[stat_id - 1] = value
        elif generation == 1 and stat_id == 9:
            stats[3] = stats[4] = value
    # Gen I had one Special stat. Both battle stat slots use it, but BST counts it once.
    return stats, sum(stats) - (stats[4] if generation == 1 else 0)


for form in special_forms:
    if form['id'] in shape_versions:
        generation, versions = shape_versions[form['id']]
        base = current_stats.get(form['id'], form['stats'])
        form['stats'], form['bst'] = stats_for_generation(form['id'], base, generation)
        form['versions'] = versions

moves_gt80 = json.load(open(os.path.join(ROOT, 'data', 'moves_gt80.json'), encoding='utf-8'))
battle_moves = json.loads((Path(ROOT) / 'data' / 'battle_moves.json').read_text(encoding='utf-8'))
learnsets = json.loads((Path(ROOT) / 'data' / 'learnsets.json').read_text(encoding='utf-8'))
abilities = json.loads((Path(ROOT) / 'data' / 'abilities.json').read_text(encoding='utf-8'))
active_move_ids = {move['id'] for move in battle_moves}
# Retain the card IDs already present in older saves, while drawing from the new catalog.
retired_moves = json.loads((Path(ROOT) / 'data' / 'retired_moves.json').read_text(encoding='utf-8'))
legacy_moves = {move['id']: move for move in moves_gt80 + retired_moves if move['id'] not in active_move_ids}
moves = battle_moves + [{**move, 'legacy': True} for move in legacy_moves.values()]
held_items = json.load(open(os.path.join(ROOT, 'data', 'held_items.json'), encoding='utf-8'))
item_rules = json.loads((Path(ROOT) / 'data' / 'item_rules.json').read_text(encoding='utf-8'))
assert item_rules.keys() <= {item['key'] for item in held_items}, 'unknown item in local table'
held_items = [
    {**item, **item_rules[item['key']], 'notes': '', 'obtainable': True}
    if item['key'] in item_rules else {**item, 'obtainable': False}
    for item in held_items
]

item_copy = json.loads((Path(ROOT) / 'data' / 'item_copy.json').read_text(encoding='utf-8'))
assert {item['effectType'] for item in held_items} <= item_copy.keys(), 'missing bilingual item description'

mon = []
stats_by_generation = defaultdict(dict)
for key in sorted(pokedex, key=lambda k: int(k)):
    sp = pokedex[key]
    id_ = int(sp['id'])
    st = sp['stats']
    base = current_stats.get(id_, [
        st['hp'], st['attack'], st['defense'], st['special-attack'], st['special-defense'], st['speed']
    ])
    bst = sum(base)
    for generation in range(sp['generation'], max(v[2] for v in VERS) + 1):
        gen_stats, gen_bst = stats_for_generation(id_, base, generation)
        if (gen_stats, gen_bst) != (base, bst):
            stats_by_generation[generation][id_] = [gen_stats, gen_bst]
    mon.append([
        id_, sp['name'], sp['types'], base,
        bst, sp['generation'],
        'L' if sp.get('legendary') else ('M' if sp.get('mythical') else '')
    ])

vers = [{'id': v[0], 'name': v[1], 'gen': v[2], 'year': v[3], 'dex': v[4], 'set': v[5], 'color': v[6]} for v in VERS]

art_root = Path(REPO) / 'art'
art = {
    name: sorted(int(image.stem) for image in (art_root / name).glob('*.webp') if image.stem.isdecimal())
    for name in sorted({version['set'] for version in vers})
}

data_js = 'window.__POKE_PATCH__=' + json.dumps(
    {'mon': mon, 'vers': vers, 'roster': rosters, 'art': art, 'statsByGen': stats_by_generation,
     'specialVers': [
         {'id': 'za', 'name': '传说 Z-A', 'gen': 9, 'year': 2025, 'set': 'home', 'color': '#329266'},
         {'id': 'lgp', 'name': "Let's Go! 皮卡丘", 'gen': 7, 'year': 2018, 'dex': 'kanto', 'set': 'home', 'color': '#f2c53d'},
         {'id': 'lge', 'name': "Let's Go! 伊布", 'gen': 7, 'year': 2018, 'dex': 'kanto', 'set': 'home', 'color': '#b57850'},
     ],
     'special': special_forms, 'moves': moves, 'items': held_items, 'itemCopy': item_copy,
     'learnsets': learnsets, 'abilities': abilities},
    ensure_ascii=False, separators=(',', ':')
) + ';\n'
logic = open(os.path.join(ROOT, 'patch_logic.js'), encoding='utf-8').read()
learnset_rules = (Path(ROOT) / 'battle_learnsets.js').read_text(encoding='utf-8')
logic = logic.replace('/*__BATTLE_LEARNSETS__*/', learnset_rules, 1)
ability_lookup = (Path(ROOT) / 'battle_ability_lookup.js').read_text(encoding='utf-8')
logic = logic.replace('/*__BATTLE_ABILITY_LOOKUP__*/', ability_lookup, 1)
battle = open(os.path.join(ROOT, 'battle_ui.js'), encoding='utf-8').read()
battle_engine = (Path(ROOT) / 'battle_engine.js').read_text(encoding='utf-8')
battle_engine = battle_engine.replace('/*__BATTLE_MOVES__*/', (Path(ROOT) / 'battle_moves.js').read_text(encoding='utf-8'), 1)
battle_engine = battle_engine.replace('/*__BATTLE_DYNAMAX__*/', (Path(ROOT) / 'battle_dynamax.js').read_text(encoding='utf-8'), 1)
battle_engine = battle_engine.replace('/*__BATTLE_ABILITIES__*/', (Path(ROOT) / 'battle_abilities.js').read_text(encoding='utf-8'), 1)
battle_engine = battle_engine.replace('/*__BATTLE_FIELD__*/', (Path(ROOT) / 'battle_field.js').read_text(encoding='utf-8'), 1)
roster_adapter = (Path(ROOT) / 'battle_rosters.js').read_text(encoding='utf-8')
pack_config = (Path(ROOT) / 'pack_config.js').read_text(encoding='utf-8')
relay_source = (Path(REPO) / 'server' / 'server.js').read_text(encoding='utf-8')
nickname_policy = relay_source.split('/* BEGIN SHARED NICKNAME POLICY */', 1)[1].split('/* END SHARED NICKNAME POLICY */', 1)[0]
assert battle.count('/*__NICKNAME_POLICY__*/') == 1 and 'function validateName(' in nickname_policy
battle = battle.replace('/*__NICKNAME_POLICY__*/', nickname_policy.strip(), 1)
logic = logic.replace('/*__BATTLE_UI__*/', battle)

html = open(SRC, encoding='utf-8', errors='ignore').read()
html = re.sub(r'<!-- Google Tag Manager -->.*?<!-- End Google Tag Manager -->\s*', '', html, flags=re.S)
html = re.sub(r'<script\b[^>]*\bsrc="https://static\.cloudflareinsights\.com/[^"]+"[^>]*>\s*</script>\s*', '', html)
title = '宝可梦 · 全图鉴'
tagline = '开卡包、补全图鉴、组建对战阵容。'
html = html.replace('<html lang="en"', '<html lang="zh-CN"', 1)
html = html.replace('<title>1 in 100 Billion</title>', f'<title>{title}</title>', 1)
html = html.replace('content="Open card packs and discover people from across human history."', f'content="{tagline}"', 1)
html = html.replace('<link rel="canonical" href="https://100bcards.com/">',
                    '<link rel="icon" href="art/default/25.webp" type="image/webp">', 1)
html = html.replace('<span class="number">1 in&nbsp;</span>100 Billion', '<span class="number">宝可梦</span>全图鉴', 1)
html = html.replace('>Draw one of every human who ever lived!</p>', f'>{tagline}</p>', 1)
html = html.replace("heading.firstElementChild.textContent=tr('1000亿');", "heading.firstElementChild.textContent='宝可梦';", 1)
html = html.replace("heading.lastChild.nodeValue=tr('分之一');", "heading.lastChild.nodeValue='全图鉴';", 1)
html = html.replace("byId('gameTagline').textContent=tr('从地球历史上的所有人类中抽一个！');",
                    f"byId('gameTagline').textContent='{tagline}';", 1)
html = html.replace("document.title=tr('1000亿分之一');", f"document.title='{title}';", 1)
# 成就（奖杯）系统在补丁层已关闭；原版这里还会先跑一次 checkTrophies，
# 会在补丁生效前弹横幅、补发经验，所以直接去掉这次调用。
trophy_boot = 'trophyReady=true;\ncheckTrophies(trophyFirstRun);'
assert html.count(trophy_boot) == 1, 'trophy boot anchor not unique'
html = html.replace(trophy_boot, 'trophyReady=true;', 1)
# 补丁层新增的中文界面不参与自动翻译（否则会被词典切碎成「特殊卡 Pack」这种半英半中）
i18n_skip_old = "const I18N_SKIP={acceptNode:n=>n.nodeName==='SCRIPT'||n.nodeName==='STYLE'?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT};"
i18n_skip_new = "const I18N_SKIP={acceptNode:n=>n.nodeName==='SCRIPT'||n.nodeName==='STYLE'||(n.nodeType===1?n:n.parentElement)?.closest?.('.notr')?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT};"
assert html.count(i18n_skip_old) == 1, 'i18n skip anchor not unique'
html = html.replace(i18n_skip_old, i18n_skip_new, 1)
i18n_attr_old = 'function trAttrs(el){\n  for(const a of I18N_ATTRS){'
assert html.count(i18n_attr_old) == 1, 'i18n attrs anchor not unique'
html = html.replace(i18n_attr_old, "function trAttrs(el){\n  if(el.closest?.('.notr'))return;\n  for(const a of I18N_ATTRS){", 1)
# 字体：不再内嵌两套 woff（各约 800KB base64），直接用系统字，省掉 1.2MB 压缩体积
SYSTEM_STACK = 'system-ui,-apple-system,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif'
font_faces = re.findall(r'@font-face\{font-family:Archive;[^}]*\}', html)
assert len(font_faces) == 2, f'expected 2 embedded fonts, got {len(font_faces)}'
for face in font_faces:
    html = html.replace(face, '', 1)
html = re.sub(r'Archive(?!s)', SYSTEM_STACK, html)
html = html.replace(',sans-serif,sans-serif', ',sans-serif')
# 语言：只保留 简体中文 / 繁體中文 / English，其余 14 种词典连同愿望文案整段删掉
dropped = []
lines = html.split('\n')
kept = []
i = 0
while i < len(lines):
    body = lines[i].rstrip('\r')
    m = re.match(r"^I18N\['([\w-]+)'\]=\{ready:true,", body)
    if m and m.group(1) not in ('en', 'zh-Hant'):
        code = m.group(1)
        i += 1
        while i < len(lines) and not lines[i].rstrip('\r').endswith('}};'):
            i += 1
        if i < len(lines):
            i += 1
        if i < len(lines) and re.match(r"^i18nWishes\('%s'," % re.escape(code), lines[i].rstrip('\r')):
            i += 1
        dropped.append(code)
        continue
    kept.append(lines[i])
    i += 1
html = '\n'.join(kept)
# 有些循环会给所有语言写文案（I18N[lang].words[...]），被删掉的语言用一个惰性空词典兜住
i18n_decl = 'const I18N={}; // lang -> {words:{zh:text}, pats:{id:template}}'
assert html.count(i18n_decl) == 1, 'I18N decl anchor not unique'
html = html.replace(i18n_decl,
    'const I18N=new Proxy({}, {get(t, k){ if (k in t) return t[k]; '
    'const stub = {ready:false, words:{}, pats:{}}; t[k] = stub; return stub; }});', 1)
# 已删掉的语言还会有 if(I18N["xx"])Object.assign(...) 这类补丁块，一并清掉
stale = [ln for ln in html.split('\n')
         if re.match(r'if\(I18N\["([\w-]+)"\]\)Object\.assign', ln)
         and re.match(r'if\(I18N\["([\w-]+)"\]', ln).group(1) not in ('en', 'zh', 'zh-Hant')]
for ln in stale:
    html = html.replace(ln, '', 1)
print('stale i18n patches removed:', len(stale))
lan_lines = [ln for ln in html.split('\n') if ln.startswith('const LANGS=[')]
assert len(lan_lines) == 1, 'LANGS anchor not unique'
html = html.replace(lan_lines[0], "const LANGS=[['en','English'],['zh','简体中文'],['zh-Hant','繁體中文']];", 1)
print('dropped langs:', ', '.join(dropped))
# 保留累计经验、等级迁移补偿和已发宝箱计数。
lvl_old = "{lv:raw.level.lv,charge:raw.level.charge,tints:"
assert html.count(lvl_old) == 1, 'level save anchor not unique'
html = html.replace(lvl_old,
    "{lv:raw.level.lv,charge:raw.level.charge,"
    "expTotal:Number.isFinite(raw.level.expTotal)&&raw.level.expTotal>=0?raw.level.expTotal:undefined,"
    "levelExpCredit:Number.isFinite(raw.level.levelExpCredit)&&raw.level.levelExpCredit>=0?raw.level.levelExpCredit:undefined,"
    "chestsGiven:Number.isFinite(raw.level.chestsGiven)&&raw.level.chestsGiven>=0?raw.level.chestsGiven:undefined,tints:", 1)
# 免费货架（究极卡包）改经验制：给 goldTaken 留一个可替换的钩子，进度文案交给补丁层渲染
gold_taken_old = 'const goldTaken=m=>save.level.lv<goldNeed(m);'
assert html.count(gold_taken_old) == 1, 'goldTaken anchor not unique'
html = html.replace(gold_taken_old,
    'const goldTaken=m=>(window.__pkGoldTaken?window.__pkGoldTaken(m):save.level.lv<goldNeed(m));', 1)
timer_old = '${goldNeed(state)}级可免费领取'
assert html.count(timer_old) == 1, 'free timer anchor not unique'
html = html.replace(timer_old,
    '${window.__pkExpNeed?window.__pkExpNeed(state):goldNeed(state)+\'级可免费领取\'}', 1)
timer_old2 = "byId('freeTimer').textContent=goldNeed(state)+'级可免费领取';"
assert html.count(timer_old2) == 1, 'free timer anchor2 not unique'
html = html.replace(timer_old2,
    "byId('freeTimer').textContent=window.__pkExpNeed?window.__pkExpNeed(state):goldNeed(state)+'级可免费领取';", 1)
# 存档里加上经验进度字段
html = html.replace("goldClaimLevel:0,baseAt:0}", "goldClaimLevel:0,goldClaimExp:0,baseAt:0}", 1)
old_market_field = "goldClaimLevel:readGoldClaimLevel(rm),baseAt:"
assert html.count(old_market_field) == 1, 'market load anchor not unique'
html = html.replace(old_market_field,
    "goldClaimLevel:readGoldClaimLevel(rm),goldClaimExp:Number.isFinite(rm.goldClaimExp)&&rm.goldClaimExp>=0?rm.goldClaimExp:0,baseAt:", 1)
# ===== 第 6 档稀有度「钻石 (tier=5)」扩展 =====
rar_old = ("  {key:'UR', threshold:1_000, label:'至臻', rank:'前100000000分之一', short:'前亿分之一'},\n];")
rar_new = ("  {key:'UR', threshold:1_000, label:'至臻', rank:'前100000000分之一', short:'前亿分之一'},\n"
           "  {key:'DR', threshold:1, label:'钻石', rank:'钻石限定', short:'钻石'},\n];")
assert html.count(rar_old) == 1, 'RARITIES anchor not unique'
html = html.replace(rar_old, rar_new, 1)

lc_old = 'LEVEL_CHARGE=[1,2,5,10,50]'
lc_new = 'LEVEL_CHARGE=[1,2,5,10,50,100]'
assert html.count(lc_old) == 1, 'LEVEL_CHARGE anchor not unique'
html = html.replace(lc_old, lc_new, 1)

en_old = "const EXP_NAMES=['普通卡','稀有卡','超稀有卡','SSR卡','UR卡'];"
en_new = "const EXP_NAMES=['普通卡','稀有卡','超稀有卡','SSR卡','UR卡','钻石卡'];"
assert html.count(en_old) == 1, 'EXP_NAMES anchor not unique'
html = html.replace(en_old, en_new, 1)

eb_old = "['#ff3d7f','#ff9f0a','#f5c400','#18c98f','#2f9bff','#a855f7']];"
eb_new = "['#ff3d7f','#ff9f0a','#f5c400','#18c98f','#2f9bff','#a855f7'],['#e0faff','#7ce8ff','#b9d6ff','#e5b8ff','#ffffff','#4cc9f0']];"
assert html.count(eb_old) == 1, 'EXP_BASE anchor not unique'
html = html.replace(eb_old, eb_new, 1)

ef_old = "'linear-gradient(90deg,#ff3d7f,#ff9f0a,#f5c400,#18c98f,#2f9bff,#a855f7)'];"
ef_new = "'linear-gradient(90deg,#ff3d7f,#ff9f0a,#f5c400,#18c98f,#2f9bff,#a855f7)','linear-gradient(90deg,#e0faff,#7ce8ff,#b9d6ff,#e5b8ff,#7ce8ff)'];"
assert html.count(ef_old) == 1, 'EXP_FILL anchor not unique'
html = html.replace(ef_old, ef_new, 1)

tc_old = "['#ff9f0a','#ffc93c','#ff7a1a','#ffd978'],['#ff3d7f','#ff9f0a','#ffd60a','#22d39a','#2f9bff','#a855f7']];"
tc_new = "['#ff9f0a','#ffc93c','#ff7a1a','#ffd978'],['#ff3d7f','#ff9f0a','#ffd60a','#22d39a','#2f9bff','#a855f7'],['#e0faff','#7ce8ff','#b9d6ff','#e5b8ff','#ffffff','#4cc9f0']];"
assert html.count(tc_old) == 1, 'TIER_COLORS anchor not unique'
html = html.replace(tc_old, tc_new, 1)

rd_old = 'const REVEAL_DONE=[650,1250,2600,4700,7000];'
rd_new = 'const REVEAL_DONE=[650,1250,2600,4700,7000,10300];'
assert html.count(rd_old) == 1, 'REVEAL_DONE anchor not unique'
html = html.replace(rd_old, rd_new, 1)

tint_old = 'Math.max(0,Math.min(4,t|0))'
tint_new = 'Math.max(0,Math.min(5,t|0))'
assert html.count(tint_old) == 1, 'level tint clamp anchor not unique'
html = html.replace(tint_old, tint_new, 1)

foil_old = '''${reveal&&p.tier===4?'<div class="foil-skin"'''
foil_new = '''${reveal&&p.tier>=4?'<div class="foil-skin"'''
assert html.count(foil_old) == 1, 'foil-skin anchor not unique'
html = html.replace(foil_old, foil_new, 1)

motes_old = '''${p.tier===4?`<div class="ur-motes"'''
motes_new = '''${p.tier>=4?`<div class="ur-motes"'''
assert html.count(motes_old) == 1, 'ur-motes anchor not unique'
html = html.replace(motes_old, motes_new, 1)

# 钻石 (tier=5) 专属晶钻揭晓，插在 tier===3 分支之后、UR 分支之前
diamond_branch = (
    "  if(tier===5){ // 钻石限定：冰蓝 / 银白 / 棱镜色的专属晶钻揭晓\n"
    "    dimTo(.95);sfx('urBuild');\n"
    "    const dia=['#e0faff','#7ce8ff','#b9d6ff','#e5b8ff','#ffffff','#4cc9f0'];\n"
    "    rays.classList.remove('go');void rays.offsetWidth;rays.classList.add('go');\n"
    "    band(dia,{duration:2.7,thick:1.45,amp:26,alpha:.92});\n"
    "    band(dia.slice().reverse(),{duration:2.9,thick:.62,amp:18,alpha:.5,delay:.25});\n"
    "    bubble(innerWidth/2,innerHeight+10,60,{colors:dia,spreadX:innerWidth*.55,size:[4,16],rise:[140,320],life:[2.2,3.4],window:2});\n"
    "    at(2000,()=>{sfx('urDrop');splash('DR','dr');flash.className='flash DR';void flash.offsetWidth;flash.classList.add('go');});\n"
    "    at(4000,()=>{card.classList.add('foil');present();});\n"
    "    at(5100,()=>{sfx('urShimmer');card.classList.add('dissolve');});\n"
    "    at(6400,()=>{card.classList.remove('foil','dissolve');sfx('urLand');const [x,y,r]=cardCenter();ripples(x,y,dia,7,big,2.6,.24);emit(x,y,90,{colors:dia,spread:TAU,speed:[45,220],life:[1.4,3.6],size:[1.5,4],jitter:r.width});});\n"
    "    at(9300,()=>{dimTo(0);rays.classList.remove('go');});\n"
    "    return;\n"
    "  }\n"
)
cer_old = "    at(8400,()=>dimTo(0));\n    return;\n  }\n  // UR: a beat builds"
cer_new = "    at(8400,()=>dimTo(0));\n    return;\n  }\n" + diamond_branch + "  // UR: a beat builds"
assert html.count(cer_old) == 1, 'ceremony diamond anchor not unique'
html = html.replace(cer_old, cer_new, 1)

pack_anchor = 'const PACK_KINDS={'
assert html.count(pack_anchor) == 1, 'pack configuration anchor not unique'
html = html.replace(pack_anchor, pack_config + '\n' + pack_anchor, 1)
anchor = "updateSharedDock(screen);\nsetLang(detectLang(),false);paintLangButton();"
assert html.count(anchor) == 1, 'anchor not unique'
html = html.replace(anchor, data_js + logic + '\n' + anchor)

# 游戏脚本独立发布，入口与样式仍由 GitHub Pages 提供。
build_marker = '__POKECARD_BUILD_ID__'
boot = (Path(ROOT) / 'load_game.js').read_text(encoding='utf-8')
builder = Path(__file__).read_text(encoding='utf-8')
build_id = hashlib.sha256((html + boot + cdn_url + builder + battle_engine + roster_adapter + relay_source).encode('utf-8')).hexdigest()[:16]
runtime_prelude = '\n'.join([
    "'use strict';",
    'const LV_MAX = 1000;',
    re.search(r'  const WIN_PTS = .*?MAX_ROUND = \d+;', battle).group(),
    data_js.replace('window.__POKE_PATCH__=', 'const DATA = ', 1),
    'const LEARNSETS = DATA.learnsets;',
    learnset_rules,
    ability_lookup,
    'const randomFor = ' + html.split('const randomFor = ', 1)[1].split('\n};', 1)[0] + '\n};',
    '  const STAT_CN =' + logic.split('  const STAT_CN =', 1)[1].split('  /* 每个版本', 1)[0],
    '  const PROTECTION_LEVEL_CUTOFF' + battle.split('  const PROTECTION_LEVEL_CUTOFF', 1)[1].split('  const REDUCE', 1)[0],
    '  const CHART =' + battle.split('  const CHART =', 1)[1].split('  const emptyLineup', 1)[0],
    '  const HP_EARLY_LEVEL' + battle.split('  const HP_EARLY_LEVEL', 1)[1].split('  const nameplate', 1)[0],
    battle_engine,
    roster_adapter,
    f"module.exports = {{build:'{build_id}', roster, createBot, simulate, BOT_TEAM_LIMIT, HARD_BOT_TEAM_LIMIT, MAX_ROUND}};",
])
(Path(REPO) / 'server' / 'battle-runtime.cjs').write_text(runtime_prelude + '\n', encoding='utf-8', newline='\n')
assert html.count(build_marker) == 1, 'service worker build marker not unique'
html = html.replace(build_marker, build_id)
script_tag = '\n<script>\n'
start = html.rindex(script_tag) + len(script_tag)
end = html.index('\n</script>', start)
game = html[start:end].encode('utf-8')
assert b'window.__POKE_PATCH__=' in game and b'function storeSave()' in game
bundle_path = Path('assets') / f'game.{build_id}.js'
# 写入原始字节，使两处静态主机交付相同的脚本。
bundle = Path(REPO) / bundle_path
bundle.parent.mkdir(exist_ok=True)
bundle.write_bytes(game)
# 保留上一版脚本，供旧首页及离线缓存完成升级。
integrity = 'sha384-' + base64.b64encode(hashlib.sha384(game).digest()).decode('ascii')
boot = boot.replace('__POKECARD_ASSETS__', json.dumps({
    'path': bundle_path.as_posix(), 'mirror': cdn_url, 'integrity': integrity,
}))
status = """
<style>
  /* 启动 / 强更提示：全屏遮罩 + 居中文字（文字浮在遮罩之上） */
  #gameBoot{position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;
    gap:16px;padding:24px;box-sizing:border-box;text-align:center;color:#f7f2e6;
    font:600 .95rem/1.6 system-ui,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
    background:rgba(14,11,18,.86);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);
    transition:opacity .25s ease;-webkit-tap-highlight-color:transparent}
  #gameBoot[hidden]{display:none!important}
  #gameBoot .boot-spin[hidden]{display:none!important}
  #gameBoot .boot-spin{width:34px;height:34px;border-radius:50%;border:2.5px solid #ffffff38;border-top-color:#f2c53d;
    animation:boot-spin .9s linear infinite}
  @keyframes boot-spin{to{transform:rotate(360deg)}}
  @media (prefers-reduced-motion:reduce){#gameBoot .boot-spin{animation-duration:2.4s}}
  #gameBoot .boot-text{position:relative;z-index:1;max-width:19rem;letter-spacing:.02em;text-shadow:0 2px 12px #000a}
  #gameBoot .boot-btn{z-index:1;margin-top:2px;padding:9px 24px;border:1px solid #d8a95a;border-radius:99px;
    background:linear-gradient(120deg,#e0b878,#fbeecd 46%,#e8cb95 74%,#c99a4e);color:#3a2500;
    font:800 .9rem/1.15 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;letter-spacing:.04em;
    box-shadow:0 12px 22px -16px #000,inset 0 1px 0 #fff9;transition:transform .16s;cursor:pointer}
  #gameBoot .boot-btn:active{transform:scale(.95)}
  #gameBoot .boot-btn[hidden]{display:none!important}
</style>
<p id="gameUpdate" class="game-update notr" role="status" hidden></p>
<div id="gameBoot" role="status" aria-live="polite">
  <span class="boot-spin" aria-hidden="true"></span>
  <span class="boot-text">正在准备宝可梦卡包…</span>
  <button type="button" class="boot-btn" hidden>重试</button>
</div>"""
page = html[:start - len(script_tag)] + status + script_tag + boot.rstrip() + html[end:]
page = page.replace('<head>', f'<head>\n<meta name="pokecard-build" content="{build_id}">', 1)
Path(OUT).write_text(page, encoding='utf-8', newline='\n')
Path(REPO, 'version.json').write_text(json.dumps({'build': build_id}) + '\n', encoding='utf-8', newline='\n')

if args.mirror_dir:
    mirror_bundle = args.mirror_dir / bundle_path
    mirror_bundle.parent.mkdir(parents=True, exist_ok=True)
    mirror_bundle.write_bytes(game)
    shutil.copytree(art_root, args.mirror_dir / 'art', dirs_exist_ok=True)
    (args.mirror_dir / '_headers').write_text(
        '/*\n  Access-Control-Allow-Origin: *\n  X-Robots-Tag: noindex\n'
        '/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n',
        encoding='utf-8', newline='\n',
    )

sw = """/* Pokecard 离线缓存 —— 由 assemble.py 生成，请勿手改 */
const BUILD = '__POKECARD_BUILD_ID__';
const PAGE_PREFIX = 'pokecard-page-';
const PAGE_CACHE = PAGE_PREFIX + BUILD;
const ART_CACHE = 'pokecard-assets-v2';
const PAGE = new URL(self.registration.scope);
const INDEX = new URL('index.html', PAGE);
const ART = new URL('art/', PAGE);
const MIRROR = new URL(__POKECARD_CDN__);
const SCRIPTS = 'pokecard-scripts-v1';
const BUNDLE = __POKECARD_BUNDLE__;
const BUNDLE_URL = new URL(BUNDLE, PAGE);
const INTEGRITY = __POKECARD_INTEGRITY__;
let retryMirrorAfter = 0;
const isLegacy = name => /^pokecard-[a-f0-9]{8}$/.test(name);
const isHome = url => url.origin === PAGE.origin &&
  (url.pathname === PAGE.pathname || url.pathname === INDEX.pathname);
async function isCurrentPage(response) {
  const marker = `name="pokecard-build" content="${BUILD}"`;
  return response.ok && response.headers.get('content-type')?.includes('text/html') &&
    (await response.clone().text()).includes(marker);
}
async function saveCurrentPage(cache, response) {
  if (await isCurrentPage(response)) await cache.put(PAGE.href, response);
}

self.addEventListener('install', event => {
  if (!self.registration.active) return;
  event.waitUntil((async () => {
    const pageUrl = new URL(PAGE);
    pageUrl.searchParams.set('pokecard-build', BUILD);
    const page = await fetch(pageUrl, {cache: 'reload'});
    if (!(await isCurrentPage(page))) throw new Error('The new game page is not published yet');

    const scripts = await caches.open(SCRIPTS);
    if (!(await scripts.match(BUNDLE_URL.href))) {
      const options = {integrity: INTEGRITY, credentials: 'omit'};
      let script;
      try {
        script = await fetch(new URL(BUNDLE, MIRROR), {...options,
          signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined});
        if (!script.ok) throw new Error('Resource mirror failed');
      } catch {
        script = await fetch(BUNDLE_URL, options);
      }
      if (!script.ok) throw new Error('The new game script is unavailable');
      await scripts.put(BUNDLE_URL.href, new Response(await script.blob()));
    }
    await (await caches.open(PAGE_CACHE)).put(PAGE.href, page);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const page = await caches.open(PAGE_CACHE);
    const upgrading = !!(await page.match(PAGE.href));
    const keys = await caches.keys();
    const oldPages = keys.filter(name => name.startsWith(PAGE_PREFIX) && name !== PAGE_CACHE);
    await Promise.all(oldPages.slice(0, -1).map(name => caches.delete(name)));
    await self.clients.claim();
    if (!upgrading) return;
    for (const client of await self.clients.matchAll({type: 'window'})) {
      if (isHome(new URL(client.url))) client.navigate(client.url).catch(() => {});
    }
  })());
});

self.addEventListener('message', event => {
  const data = event.data;
  if (!event.source?.url || !isHome(new URL(event.source.url))) return;
  if (data?.type !== 'cache-open-page' || data.build !== BUILD) return;
  event.waitUntil((async () => {
    const cache = await caches.open(PAGE_CACHE);
    if (await cache.match(PAGE.href)) return;
    const response = await fetch(event.source.url, {mode: 'same-origin', cache: 'only-if-cached'});
    await saveCurrentPage(cache, response);
  })().catch(() => {}));
});

async function previousCacheMatch(request, home) {
  const keys = await caches.keys();
  for (const name of keys.reverse()) {
    const previousPage = home && name.startsWith(PAGE_PREFIX) && name !== PAGE_CACHE;
    if (!previousPage && !isLegacy(name)) continue;
    const key = home ? (previousPage ? PAGE.href : INDEX.href) : request;
    const hit = await caches.match(key, {cacheName: name});
    if (hit) return hit;
  }
}

async function fetchArt(request, url) {
  if (Date.now() >= retryMirrorAfter) {
    try {
      const mirrorURL = new URL('art/' + url.pathname.slice(ART.pathname.length) + url.search, MIRROR);
      const response = await fetch(mirrorURL, {
        credentials: 'omit',
        signal: AbortSignal.timeout ? AbortSignal.timeout(2500) : undefined
      });
      // 同源图片请求可直接交给页面，也可供 Canvas 读取。
      if (response.ok && response.headers.get('content-type')?.startsWith('image/')) {
        return new Response(await response.blob(), {
          headers: {'Content-Type': response.headers.get('content-type')}
        });
      }
    } catch (error) {
      retryMirrorAfter = Date.now() + 30 * 1000;
    }
  }
  return fetch(request);
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const home = request.mode === 'navigate' && isHome(url);
  const art = url.origin === ART.origin && url.pathname.startsWith(ART.pathname);
  if (!home && !art) return;

  const key = home ? PAGE.href : request;
  let write;
  const reply = (async () => {
    const cache = await caches.open(home ? PAGE_CACHE : ART_CACHE).catch(() => null);
    const hit = await cache?.match(key).catch(() => null);
    if (hit) return hit;
    if (!home) {
      const previous = await previousCacheMatch(request, false).catch(() => null);
      if (previous) {
        if (cache) write = cache.put(key, previous.clone());
        return previous;
      }
    }
    try {
      const response = home ? await fetch(request, {cache: 'reload'}) : await fetchArt(request, url);
      if (cache && home) write = saveCurrentPage(cache, response.clone());
      else if (cache && response.ok && response.status !== 206) {
        write = cache.put(key, response.clone());
      }
      return response;
    } catch (error) {
      const previous = home && await previousCacheMatch(request, true).catch(() => null);
      if (previous) return previous;
      throw error;
    }
  })();
  event.respondWith(reply);
  event.waitUntil(reply.then(() => write).catch(() => {}));
});
""".replace(build_marker, build_id).replace('__POKECARD_CDN__', json.dumps(cdn_url))
sw = sw.replace('__POKECARD_BUNDLE__', json.dumps(bundle_path.as_posix()))
sw = sw.replace('__POKECARD_INTEGRITY__', json.dumps(integrity))
Path(REPO, 'sw.js').write_text(sw, encoding='utf-8', newline='\n')
print('service worker:', 'sw.js', 'cache', 'pokecard-page-' + build_id)
print('written', OUT, round(os.path.getsize(OUT) / 1048576, 2), 'MB')
print('mon', len(mon), 'vers', len(vers), 'rosters', len(rosters))
