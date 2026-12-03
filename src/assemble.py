# -*- coding: utf-8 -*-
"""把原版 100.html 改造成宝可梦版：注入数据 + 逻辑补丁，其余原样保留。"""
import json, os, re
from pathlib import Path

ROOT = os.path.dirname(os.path.abspath(__file__))        # src/
REPO = os.path.dirname(ROOT)                              # 仓库根
SRC = os.path.join(ROOT, 'base', '100.html')              # 原版外壳
OUT = os.path.join(REPO, 'index.html')                    # 产出

VERS = [
  ('red','红',1,1996,'kanto','red-blue','#e3350d'),
  ('green','绿',1,1996,'kanto','red-blue','#3fa129'),
  ('blue','蓝',1,1996,'kanto','red-blue','#2f6eb5'),
  ('yellow','皮卡丘',1,1998,'kanto','yellow','#f2c53d'),
  ('gold','金',2,1999,'original-johto','gold','#d4a72c'),
  ('silver','银',2,1999,'original-johto','silver','#9fb2c0'),
  ('crystal','水晶',2,2000,'original-johto','crystal','#74c7d6'),
  ('ruby','红宝石',3,2002,'hoenn','ruby-sapphire','#b02a3a'),
  ('sapphire','蓝宝石',3,2002,'hoenn','ruby-sapphire','#2b5fa8'),
  ('emerald','绿宝石',3,2004,'hoenn','emerald','#2f8f6b'),
  ('firered','火红',3,2004,'kanto','firered-leafgreen','#e04a1e'),
  ('leafgreen','叶绿',3,2004,'kanto','firered-leafgreen','#4c9a2a'),
  ('diamond','钻石',4,2006,'original-sinnoh','diamond-pearl','#7a9ec9'),
  ('pearl','珍珠',4,2006,'original-sinnoh','diamond-pearl','#d98ab5'),
  ('platinum','白金',4,2008,'extended-sinnoh','platinum','#b9b4a8'),
  ('heartgold','心金',4,2009,'updated-johto','heartgold-soulsilver','#d8a13a'),
  ('soulsilver','魂银',4,2009,'updated-johto','heartgold-soulsilver','#a9b6c6'),
  ('black','黑',5,2010,'original-unova','black-white','#3a3a46'),
  ('white','白',5,2010,'original-unova','black-white','#e8e6df'),
  ('black2','黑2',5,2012,'updated-unova','black-white','#4a4458'),
  ('white2','白2',5,2012,'updated-unova','black-white','#d9d2c4'),
  ('x','X',6,2013,'kalos','x-y','#2f6fbe'),
  ('y','Y',6,2013,'kalos','x-y','#d8354f'),
  ('or','欧米加红宝石',6,2014,'updated-hoenn','oras','#c0392b'),
  ('as','阿尔法蓝宝石',6,2014,'updated-hoenn','oras','#2f6fa8'),
  ('sun','太阳',7,2016,'original-alola','home','#f08a24'),
  ('moon','月亮',7,2016,'original-alola','home','#5a4b9c'),
  ('us','究极太阳',7,2017,'updated-alola','home','#e0762b'),
  ('um','究极月亮',7,2017,'updated-alola','home','#6a52b8'),
  ('sword','剑',8,2019,'galar','home','#2f7fb5'),
  ('shield','盾',8,2019,'galar','home','#b03a3a'),
  ('bd','晶灿钻石',8,2021,'original-sinnoh','home','#8fb2d8'),
  ('sp','明亮珍珠',8,2021,'original-sinnoh','home','#e3a2c4'),
  ('pla','传说 阿尔宙斯',8,2022,'hisui','home','#8a7a5c'),
  ('scarlet','朱',9,2022,'paldea','home','#c0392b'),
  ('violet','紫',9,2022,'paldea','home','#7b4fa8'),
]

pokedex = json.load(open(os.path.join(ROOT, 'data', 'pokedex.json'), encoding='utf-8'))
rosters = json.load(open(os.path.join(ROOT, 'data', 'rosters.json'), encoding='utf-8'))

mon = []
for key in sorted(pokedex, key=lambda k: int(k)):
    sp = pokedex[key]
    st = sp['stats']
    mon.append([
        int(sp['id']), sp['name'], sp['types'],
        [st['hp'], st['attack'], st['defense'], st['special-attack'], st['special-defense'], st['speed']],
        sp['bst'], sp['generation'],
        'L' if sp.get('legendary') else ('M' if sp.get('mythical') else '')
    ])

vers = [{'id': v[0], 'name': v[1], 'gen': v[2], 'year': v[3], 'dex': v[4], 'set': v[5], 'color': v[6]} for v in VERS]

art_root = Path(REPO) / 'art'
art = {
    name: sorted(int(image.stem) for image in (art_root / name).glob('*.webp') if image.stem.isdecimal())
    for name in sorted({version['set'] for version in vers})
}

data_js = 'window.__POKE_PATCH__=' + json.dumps(
    {'mon': mon, 'vers': vers, 'roster': rosters, 'art': art},
    ensure_ascii=False, separators=(',', ':')
) + ';\n'
logic = open(os.path.join(ROOT, 'patch_logic.js'), encoding='utf-8').read()
battle = open(os.path.join(ROOT, 'battle_ui.js'), encoding='utf-8').read()
pack_config = (Path(ROOT) / 'pack_config.js').read_text(encoding='utf-8')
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
pack_anchor = 'const PACK_KINDS={'
assert html.count(pack_anchor) == 1, 'pack configuration anchor not unique'
html = html.replace(pack_anchor, pack_config + '\n' + pack_anchor, 1)
anchor = "updateSharedDock(screen);\nsetLang(detectLang(),false);paintLangButton();"
assert html.count(anchor) == 1, 'anchor not unique'
html = html.replace(anchor, data_js + logic + '\n' + anchor)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
open(OUT, 'w', encoding='utf-8').write(html)

# Service Worker：把首页与卡图缓存到本地，第二次打开秒开（版本号取内容指纹，构建一变就换缓存）
import hashlib
build_id = hashlib.sha1(html.encode('utf-8')).hexdigest()[:8]
sw = """/* Pokecard 离线缓存 —— 由 assemble.py 生成，请勿手改 */
const CACHE = 'pokecard-%s';
const CORE = ['./', './index.html'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).catch(() => {})
    .then(() => self.skipWaiting()));
});
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    // 页面：直接给本地副本；半小时内不重复拉整页，过期了再在后台悄悄更新
    e.respondWith((async () => {
      const cached = await caches.match('./index.html');
      if (!cached) {
        const res = await fetch(req);
        if (res && res.ok) caches.open(CACHE).then(c => c.put('./index.html', res.clone()));
        return res;
      }
      const stamp = await caches.match('./__stamp');
      const last = stamp ? Number(await stamp.text()) : 0;
      if (Date.now() - last > 30 * 60 * 1000) {
        caches.open(CACHE).then(async c => {
          await c.put('./__stamp', new Response(String(Date.now())));
          const res = await fetch(req).catch(() => null);
          if (res && res.ok) await c.put('./index.html', res.clone());
        });
      }
      return cached;
    })());
    return;
  }
  // 卡图 / 脚本：缓存优先，拿到的新的就存下来
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
    if (res && res.ok && (res.type === 'basic' || res.type === 'default')) {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(req, copy));
    }
    return res;
  })));
});
""" % build_id
open(os.path.join(REPO, 'sw.js'), 'w', encoding='utf-8').write(sw)
print('service worker:', 'sw.js', 'cache', 'pokecard-' + build_id)
print('written', OUT, round(os.path.getsize(OUT) / 1048576, 2), 'MB')
print('mon', len(mon), 'vers', len(vers), 'rosters', len(rosters))
