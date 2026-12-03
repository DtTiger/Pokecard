/* ================= 宝可梦扩展：阵型 / 排行榜 / 实时匹配对战 =================
   依赖外层作用域：save、levelShown、VERS、MON
   性格与能力值统一走 window.__pokeMon（由补丁层提供），卡面 / 阵型 / 对战数字同源
   战斗：竖版战场（我方在下、对手在上）+ 出手顺序标记 + 属性克制
*/
(function(){
  const PVP_KEY = 'poke-pvp-v1';
  const MATCH_URL = location.origin === 'https://dttiger.github.io'
    ? 'wss://139.159.180.88/pokemon-pvp'
    : null;
  const S = window.__pokeMon || {};
  const STAT_CN = S.STAT_CN || ['HP', '攻击', '防御', '特攻', '特防', '速度'];
  const WIN_PTS = 3, DRAW_PTS = 1, MAX_ROUND = 7;
  const BATTLE_PACKS = {win: 4, draw: 2, lose: 1};
  /* 上阵限制：三只宝可梦的种族值总和不超过 1500（不再限制 UR 只数） */
  const TEAM_BST_LIMIT = 1500;
  const BST_HINT = `阵容种族值总和不能超过 ${TEAM_BST_LIMIT}`;
  /* 对战结算：50% 概率额外掉 1 个特殊卡包（属性球 / 究极球，不含大师球） */
  const SPECIAL_RATE = .5;
  /* 每日前 5 场：每场结算额外送 1 包，高级球 90% / 究极球 9% / 大师球 1%，大师球每天最多 1 张 */
  const DAILY_BATTLES = 5;
  const DAILY_MASTER_CAP = 1;
  const DAILY_ODDS = [[90, 'ultra:1'], [9, 'beast:1'], [1, 'master:1']];
  const SPECIAL_POOL = Object.keys(PACK_CONF).filter(key => {
    const conf = PACK_CONF[key];
    return conf && conf.weights && conf.ball !== 'master' && !['base', 'poke', 'great', 'ultra'].includes(key);
  });
  const TEAM_SIZE = 3;
  const MATCH_TIMEOUT = 15000;
  const MATCH_START_DELAY = 2000;
  const TEAM_UNLOCK_HINT = '收集至少 3 只宝可梦后解锁对战';
  const TEAM_READY_HINT = '请上阵 3 只宝可梦后再开始匹配';
  const T_LUNGE = 300, T_GAP = 240;
  const PROTECTION_LEVEL_CUTOFF = 50;
  const LEVEL_GAP_LIMIT = 50;
  const PROTECTION_SCALE = 1000;
  const PROTECTION_PER_LEVEL = 4;
  function levelProtection(attackerLevel, defenderLevel){
    if (defenderLevel >= PROTECTION_LEVEL_CUTOFF) return 0;
    const gap = Math.max(0, Math.min(LEVEL_GAP_LIMIT, attackerLevel - defenderLevel));
    return gap * PROTECTION_PER_LEVEL;
  }
  const DEFENSE_LIMIT = 200;
  const DEFENSE_CURVE = 200;
  const effectiveDefense = defense => Math.max(0, Math.min(defense, DEFENSE_LIMIT));
  const percent = ratio => `${Math.round(ratio * 1000) / 10}%`;
  function defensePercent(defense){
    const points = effectiveDefense(defense);
    return percent(points / (DEFENSE_CURVE + points));
  }
  const protectionPercent = protection => percent(protection / PROTECTION_SCALE);
  const REDUCE = (() => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e){ return false; } })();
  const BOT_NAMES = ['小林', '阿彻', '红莲', '青岚', '沙罗', '白露', '苍真', '小满', '游星', '千夜', '疾风', '月见', '铁心', '远野', '霜见', '长风'];

  /* ---------------- 属性克制（原作相克表） ---------------- */
  const TYPE_CN = {normal:'一般',fire:'火',water:'水',electric:'电',grass:'草',ice:'冰',fighting:'格斗',
    poison:'毒',ground:'地面',flying:'飞行',psychic:'超能力',bug:'虫',rock:'岩石',ghost:'幽灵',
    dragon:'龙',dark:'恶',steel:'钢',fairy:'妖精'};
  const CHART = {
    normal:   {rock:.5, ghost:0, steel:.5},
    fire:     {fire:.5, water:.5, grass:2, ice:2, bug:2, rock:.5, dragon:.5, steel:2},
    water:    {fire:2, water:.5, grass:.5, ground:2, rock:2, dragon:.5},
    electric: {water:2, electric:.5, grass:.5, ground:0, flying:2, dragon:.5},
    grass:    {fire:.5, water:2, grass:.5, poison:.5, ground:2, flying:.5, bug:.5, rock:2, dragon:.5, steel:.5},
    ice:      {fire:.5, water:.5, grass:2, ice:.5, ground:2, flying:2, dragon:2, steel:.5},
    fighting: {normal:2, ice:2, poison:.5, flying:.5, psychic:.5, bug:.5, rock:2, ghost:0, dark:2, steel:2, fairy:.5},
    poison:   {grass:2, poison:.5, ground:.5, rock:.5, ghost:.5, steel:0, fairy:2},
    ground:   {fire:2, electric:2, grass:.5, poison:2, flying:0, bug:.5, rock:2, steel:2},
    flying:   {electric:.5, grass:2, fighting:2, bug:2, rock:.5, steel:.5},
    psychic:  {fighting:2, poison:2, psychic:.5, dark:0, steel:.5},
    bug:      {fire:.5, grass:2, fighting:.5, poison:.5, flying:.5, psychic:2, ghost:.5, dark:2, steel:.5, fairy:.5},
    rock:     {fire:2, ice:2, fighting:.5, ground:.5, flying:2, bug:2, steel:.5},
    ghost:    {normal:0, psychic:2, ghost:2, dark:.5},
    dragon:   {dragon:2, steel:.5, fairy:0},
    dark:     {fighting:.5, psychic:2, ghost:2, dark:.5, fairy:.5},
    steel:    {fire:.5, water:.5, electric:.5, ice:2, rock:2, steel:.5, fairy:2},
    fairy:    {fire:.5, fighting:2, poison:.5, dragon:2, dark:2, steel:.5}
  };
  const chartOf = (a, d) => (CHART[a] && CHART[a][d] != null) ? CHART[a][d] : 1;
  /* 双属性防御连乘；攻击方两只属性各算一遍，取更有利的那只出手 */
  function effectiveness(atkTypes, defTypes){
    let best = null;
    for (const a of atkTypes){
      let m = 1;
      for (const d of defTypes) m *= chartOf(a, d);
      if (best === null || m > best) best = m;
    }
    return best === null ? 1 : best;
  }
  const effLabel = m => m === 0 ? '无效' : m >= 2 ? '效果绝佳' : m <= .5 ? '效果不好' : '';
  const effClass = m => m === 0 ? 'x0' : m >= 2 ? 'x2' : m <= .5 ? 'x05' : '';

  /* ---------------- 存档 ---------------- */
  const emptyLineup = () => Array(TEAM_SIZE).fill('');
  const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  function loadPvp(){
    let raw = {};
    try { raw = JSON.parse(localStorage.getItem(PVP_KEY) || '{}') || {}; } catch (e){ raw = {}; }
    const lineup = emptyLineup();
    if (Array.isArray(raw.lineup)) for (let i = 0; i < TEAM_SIZE; i++) if (typeof raw.lineup[i] === 'string') lineup[i] = raw.lineup[i];
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
      name: typeof raw.name === 'string' ? raw.name : '',
      points: Number(raw.points) || 0,
      wins: Number(raw.wins) || 0,
      draws: Number(raw.draws) || 0,
      losses: Number(raw.losses) || 0,
      lineup,
      lineupInitialized: raw.lineupInitialized === true,
      board: Array.isArray(raw.board) ? raw.board.slice(0, 50) : [],
      history: Array.isArray(raw.history) ? raw.history.slice(-20) : [],
      daily: raw.daily && typeof raw.daily === 'object'
        ? {day: String(raw.daily.day || ''), battles: Number(raw.daily.battles) || 0, masters: Number(raw.daily.masters) || 0}
        : {day: '', battles: 0, masters: 0}
    };
  }
  let pvp = loadPvp();
  const savePvp = () => { try { localStorage.setItem(PVP_KEY, JSON.stringify(pvp)); } catch (e){} };

  /* ---------------- 每日对战奖励 ---------------- */
  const dailyKey = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
  function dailyState(){
    const today = dailyKey();
    if (!pvp.daily || pvp.daily.day !== today){
      pvp.daily = {day: today, battles: 0, masters: 0};
    }
    return pvp.daily;
  }
  function rollDailyPack(){
    const st = dailyState();
    if (st.battles >= DAILY_BATTLES) return null;
    let roll = Math.random() * 100, key = DAILY_ODDS[DAILY_ODDS.length - 1][1];
    for (const [w, k] of DAILY_ODDS){ if ((roll -= w) < 0){ key = k; break; } }
    // 大师球每天只有 1 张，撞上限就降级成究极球
    if (key === 'master:1' && st.masters >= DAILY_MASTER_CAP) key = 'beast:1';
    if (key === 'master:1') st.masters += 1;
    st.battles += 1;
    return key;
  }

  /* ---------------- 名称校验 ---------------- */
  const NAME_BLOCK = [
    '傻逼', '煞笔', '沙比', '智障', '脑残', '弱智', '杂种', '畜牲', '混蛋', '王八蛋', '去死', '死全家', '尼玛', '你妈',
    '黄片', '裸聊', '约炮', '做爱', '性交', '色情', '嫖娼', '一夜情',
    '杀人', '血洗', '炸死', '恐怖分子', '自杀', '贩毒', '毒品', '枪支',
    '加微信', '微信号', '加qq', '代练', '出售账号', '免费领', '刷单', '返利', '外挂',
    '主席', '总统', '总理', '书记', '部长', '省长', '市长', '县长', '政府', '公安', '警察', '解放军', '军队', '党委'
  ];
  const NAME_RESERVED = ['管理员', '官方', '客服', 'gm', 'admin', 'system', '系统'];
  function validateName(raw){
    const name = String(raw == null ? '' : raw).trim().replace(/\s+/g, ' ');
    if (!name) return {ok: false, msg: '名字不能为空'};
    if ([...name].length > 8) return {ok: false, msg: '最多 8 个字'};
    if (!/^[\u4e00-\u9fa5a-zA-Z0-9_\-·]+$/.test(name)) return {ok: false, msg: '只能用中文、字母、数字和 _ - ·'};
    const low = name.toLowerCase();
    if (NAME_RESERVED.some(w => low.includes(w))) return {ok: false, msg: '这个名字有冒充嫌疑，换一个吧'};
    const flat = low.replace(/[^a-z0-9\u4e00-\u9fa5]/g, '');
    if (NAME_BLOCK.some(w => flat.includes(w))) return {ok: false, msg: '包含不当词汇，换一个吧'};
    return {ok: true, name};
  }
  const nameOf = () => (validateName(pvp.name).ok ? pvp.name : '训练家');

  /* ---------------- 卡 → 战斗数据 ---------------- */
  const artOf = c => S.artPath(c);
  const fb = c => `this.onerror=null;this.src='art/default/${c.id}.webp'`;
  function cardOf(key, level){
    if (!key) return null;
    const m = S.info ? S.info(key, level) : null;
    if (!m) return null;
    return {key, id: m.id, vi: m.vi, nat: m.nat, name: m.name, types: m.types, base: m.base, stats: m.stats,
            bst: m.bst, gen: m.gen, flag: m.flag, ver: m.ver,
            nature: m.nature, up: m.up, down: m.down, enhancement: m.enhancement};
  }

  const lvOf = () => (levelShown.lv || save.level.lv || 1);
  const teamHpBonus = mons => mons.reduce((sum, card) => sum + (card.enhancement || 0), 0);
  /* 血量 = 系数 × 上阵三只 HP 属性之和（HP 属性已含性格与强化）
     · 1 ~ 200 级：系数 = 1 + 等级 × 2 / 150
     · 200 级以上：系数 = 1 + 400 / 150 + (等级 - 200) / 1000
       （200 级处连续，之后每级只 +0.001，避免高等级打不完） */
  const HP_LEVEL_RATE = 2, HP_LEVEL_DIV = 150;
  const HP_KNEE = 200;
  const teamHpStat = mons => mons.reduce((sum, card) => sum + (card.stats ? card.stats[0] : 0), 0);
  const hpScale = lv => {
    const L = Math.max(1, lv);
    if (L <= HP_KNEE) return 1 + L * HP_LEVEL_RATE / HP_LEVEL_DIV;
    return 1 + (HP_KNEE * HP_LEVEL_RATE) / HP_LEVEL_DIV + (L - HP_KNEE) / 1000;
  };
  const hpFor = (lv, mons = []) => Math.max(1, Math.round(teamHpStat(mons) * hpScale(lv)));
  const nameplate = (c, name = c.name) => `<span class="poke-nameplate"><span class="poke-name">${name}</span>${enhancementBadge(c.enhancement)}</span>`;
  const natNote = c => c.up < 0 ? '无修正' : `${STAT_CN[c.up]} +10%　${STAT_CN[c.down]} -10%`;
  const atkOf = c => Math.max(c.stats[1], c.stats[3]);
  const isPhysical = c => c.stats[1] >= c.stats[3];
  const typeCN = c => c.types.map(t => TYPE_CN[t] || t).join('/');

  /* ---------------- 样式 ---------------- */
  try {
    const st = document.createElement('style');
    st.textContent = `
    #pokeOverlay{--pp:#f4efe4;--pink:#221b25;--pmut:#7d7282;--pline:#221b2524;--pgold:#a7772f;
      position:fixed;inset:0;z-index:80;display:flex;flex-direction:column;background:var(--pp);color:var(--pink);
      font-family:"PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif;overflow:auto;overscroll-behavior:contain}
    #pokeOverlay[hidden]{display:none!important}
    .po-bar{position:sticky;top:0;z-index:9;height:54px;flex:none;display:flex;align-items:center;gap:10px;padding:0 14px;
      background:#f4efe4f2;backdrop-filter:blur(8px);border-bottom:1px solid var(--pline)}
    .po-bar h2{margin:0;font-size:16px;font-weight:800;letter-spacing:.14em;flex:1}
    .po-bar button{height:30px;min-width:30px;padding:0 12px;border-radius:15px;border:1px solid var(--pline);background:#ffffffb0;
      font-size:12px;font-weight:700;color:inherit}
    .po-body{flex:1;padding:14px 14px 44px;max-width:560px;width:100%;margin:0 auto;box-sizing:border-box}
    .po-card{background:linear-gradient(180deg,#fffdf8,#f6f0e2);border:1px solid var(--pline);border-radius:14px;padding:12px;
      box-shadow:0 12px 26px -22px #00000090}
    .po-row{display:flex;align-items:center;gap:8px}
    .po-muted{color:var(--pmut);font-size:11.5px;letter-spacing:.03em}
    .po-tag{font-size:10px;font-weight:800;letter-spacing:.06em;padding:2px 7px;border-radius:8px;background:#221b2510;color:#5c5566}
    .po-btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;height:50px;border-radius:25px;font-size:14px;
      font-weight:800;letter-spacing:.12em;color:#241a06;background:linear-gradient(120deg,#d8a95a,#f6e6bd 46%,#dcbd84 72%,#b8873f);
      box-shadow:0 12px 24px -16px #b8873f}
    .po-btn.ghost{color:#221b25;background:#ffffffb8;border:1px solid var(--pline);box-shadow:none}
    .po-btn[disabled]{opacity:.45;filter:saturate(.5)}
    .po-slots{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px}
    .po-slot{position:relative;border-radius:12px;border:1px dashed #221b2533;background:#ffffff80;min-height:112px;
      display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:8px 4px;text-align:center;color:inherit}
    .po-slot.filled{border-style:solid;border-color:#221b2522;background:linear-gradient(180deg,#fffdf8,#f2ecdd)}
    .po-slot img{width:52px;height:52px;object-fit:contain}
    .po-slot b{font-size:11.5px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .po-slot small{font-size:9.5px;color:var(--pmut)}
    .po-combat{display:flex;flex-wrap:wrap;gap:2px 8px;color:#5c5566;font-size:11px;line-height:1.45}
    .po-combat span{white-space:nowrap}
    .po-combat strong{color:var(--pink);font-weight:800;font-variant-numeric:tabular-nums}
    .po-slot .po-combat{justify-content:center;margin-top:2px;gap:1px 5px}
    .po-slot .x{position:absolute;right:5px;top:4px;width:18px;height:18px;border-radius:9px;background:#221b2514;
      font-size:11px;line-height:18px;text-align:center;color:#5c5566}
    .po-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 14px;margin-top:9px}
    .po-stat{display:grid;grid-template-columns:28px 1fr 34px;align-items:center;gap:6px;font-size:10px;color:#5c5566}
    .po-stat>i{display:block;height:4px;border-radius:2px;background:#221b2514;position:relative;overflow:hidden}
    .po-stat>i em{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,#b8873f,#e8c87a);border-radius:2px}
    .po-stat b{font-weight:800;color:#221b25;text-align:right;font-variant-numeric:tabular-nums}
    .po-stat b.up{color:#c0392b}.po-stat b.down{color:#2f6fa8}
    .po-list{display:flex;flex-direction:column;gap:6px;margin-top:10px}
    .po-line{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:10px;background:#ffffffa8;
      border:1px solid var(--pline);font-size:12px;color:inherit;text-align:left;width:100%}
    .po-line.me{background:linear-gradient(90deg,#fff4d9,#fffaf0);border-color:#dcbd8499}
    .po-line .rank{width:20px;font-weight:800;color:#a7772f;font-variant-numeric:tabular-nums;flex:none}
    .po-line .name{flex:1;font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .po-line .pts{font-weight:800;font-variant-numeric:tabular-nums;color:#a7772f;flex:none}
    .po-picker-card{flex:1;min-width:0;display:grid;gap:3px}
    .po-picker-card .po-row{gap:4px 8px;flex-wrap:wrap}
    .po-picker-score{display:grid;justify-items:end;line-height:1.25;gap:1px}
    .po-picker-score small{font-size:10px;font-weight:600;color:#5c5566}
    .po-hp{height:8px;border-radius:4px;background:#221b2514;overflow:hidden;margin-top:6px}
    .po-hp i{display:block;height:100%;width:100%;background:linear-gradient(90deg,#3fae6a,#8fd8a8);transition:width .35s ease}
    .po-hp.foe i{background:linear-gradient(90deg,#c0392b,#f08a7a)}
    .po-mons{display:flex;flex-direction:column;gap:5px}
    .po-mon{display:grid;grid-template-columns:30px 1fr;gap:6px;align-items:center;padding:5px 6px;border-radius:9px;
      background:#ffffffb0;border:1px solid #221b2512}
    .po-mon img{width:30px;height:30px;object-fit:contain;grid-row:span 2}
    .po-mon .po-nm{display:flex;align-items:center;gap:5px;min-width:0}
    .po-mon .po-nm b{font-size:10.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .po-mon .po-nm .nat{flex:none;font-size:8.5px;font-weight:800;padding:1px 5px;border-radius:6px;background:#221b2510;color:#5c5566}
    .po-mon .po-num{grid-column:2;font-size:8.8px;color:var(--pmut);font-variant-numeric:tabular-nums}
    .po-log{margin-top:10px;max-height:150px;overflow:auto;display:flex;flex-direction:column;gap:4px;font-size:11px;line-height:1.5}
    .po-log div{padding:5px 9px;border-radius:8px;background:#ffffffb0;border:1px solid #221b2510}
    .po-log div.me{border-color:#3fae6a4d;background:#f2fbf5}
    .po-log div.foe{border-color:#c0392b4d;background:#fdf3f2}
    .po-log b{font-weight:800}
    .po-log .rd{display:inline-block;min-width:26px;color:#a7772f;font-weight:800;letter-spacing:.06em}
    .po-log .eff{display:inline-block;font-weight:800;font-size:9.5px;padding:0 5px;border-radius:5px;margin-left:3px;vertical-align:1px}
    .po-log .eff.x2{background:#fbe3c9;color:#a94c12}
    .po-log .eff.x05{background:#e2ecf7;color:#3b6188}
    .po-log .eff.x0{background:#e8e4ee;color:#635b70}
    .po-result{text-align:center;padding:16px 0 2px}
    .po-result b{display:block;font-size:32px;font-weight:900;letter-spacing:.2em;margin-bottom:6px}
    .po-result.win b{color:#2f9e63}.po-result.draw b{color:#a7772f}.po-result.lose b{color:#c0392b}
    .po-actions{display:flex;gap:8px;margin-top:14px}
    .po-actions .po-btn{height:46px;letter-spacing:.08em}
    .po-search{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:52px 0}
    .po-spin{width:46px;height:46px;border-radius:50%;border:3px solid #221b2518;border-top-color:#a7772f;animation:po-spin 1s linear infinite}
    @keyframes po-spin{to{transform:rotate(360deg)}}
    .po-rule{margin:10px 0 0;padding:9px 11px;border-radius:10px;background:#221b250a;color:#6b6376;
      font-size:10.5px;line-height:1.7;letter-spacing:.02em}
    .po-rule b{color:#221b25}
    .po-hint{display:flex;align-items:center;justify-content:center;margin:2px 0 0;font-size:10px;color:#a7772f;letter-spacing:.08em}
    .po-name{display:flex;gap:8px;align-items:center;margin-top:10px}
    .po-name input{flex:1;min-width:0;height:40px;border-radius:10px;border:1px solid var(--pline);background:#fffdf8;
      padding:0 12px;font-size:13px;color:inherit;font-family:inherit;box-sizing:border-box}
    .po-name button{height:40px;padding:0 16px;border-radius:10px;border:1px solid var(--pline);background:#221b2510;
      font-size:12px;font-weight:800;color:inherit;flex:none}
    .po-sort-line{display:flex;align-items:center;gap:8px;margin:8px 0 0}
    .po-sort-line span{flex:none;font-size:11px;font-weight:800;letter-spacing:.14em;color:var(--pmut)}
    .po-sort-line select{flex:1;min-width:0;height:34px;border-radius:10px;border:1px solid var(--pline);background:#fffdf8;
      padding:0 10px;font:700 12px/1 "PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif;color:#221b25;
      -webkit-appearance:none;appearance:none;
      background-image:linear-gradient(45deg,transparent 50%,#6b6376 50%),linear-gradient(135deg,#6b6376 50%,transparent 50%);
      background-position:calc(100% - 15px) 14px,calc(100% - 10px) 14px;background-size:5px 5px,5px 5px;background-repeat:no-repeat}
    .po-search-line{display:flex;gap:8px;margin:10px 0 0}
    .po-search-line input{flex:1;min-width:0;height:38px;border-radius:10px;border:1px solid var(--pline);background:#fffdf8;
      padding:0 12px;font-size:12.5px;color:inherit;font-family:inherit;box-sizing:border-box}
    .po-search-line button{height:38px;padding:0 14px;border-radius:10px;border:1px solid var(--pline);background:#221b2510;
      font-size:11.5px;font-weight:800;color:inherit;flex:none}
    .po-icon-btn{position:relative;width:34px;height:34px;display:grid;place-items:center;border-radius:17px;color:inherit;
      border:1px solid;border-color:color-mix(in srgb, currentColor 26%, transparent);
      background:color-mix(in srgb, currentColor 8%, transparent)}
    .po-icon-btn svg{width:16px;height:16px}
    .po-icon-btn.locked{opacity:.42}
    #battleButton.locked{opacity:.45}

    /* ---------- 竖版战场：对手在上，我方在下 ---------- */
    .mt-top{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:8px;align-items:center;padding:10px 11px;
      border-radius:14px;background:linear-gradient(180deg,#fffdf8,#f6f0e2);border:1px solid var(--pline);
      box-shadow:0 12px 26px -24px #000}
    .mt-who{display:flex;align-items:baseline;gap:5px;font-size:11.5px;font-weight:800;margin-bottom:5px}
    .mt-who small{font-size:9px;color:var(--pmut);font-weight:700}
    .mt-who.r{justify-content:flex-end}
    .mt-hp{height:9px;border-radius:5px;background:#221b2516;overflow:hidden;position:relative}
    .mt-hp i{display:block;height:100%;width:100%;border-radius:5px;transition:width .3s ease;
      background:linear-gradient(90deg,#3fae6a,#8fd8a8)}
    .mt-hp.foe i{background:linear-gradient(90deg,#c0392b,#f08a7a)}
    .mt-hp.shake{animation:mt-hpshake .3s ease}
    @keyframes mt-hpshake{0%,100%{transform:translateX(0)}30%{transform:translateX(-3px)}70%{transform:translateX(3px)}}
    .mt-num{font-size:9.5px;color:var(--pmut);margin-top:3px;font-variant-numeric:tabular-nums;display:flex;gap:4px;
      white-space:nowrap;overflow:hidden}
    .mt-num.r{justify-content:flex-end}
    .mt-vsbadge{font-size:11px;font-weight:900;color:var(--pgold);letter-spacing:.1em}

    .mt-stage{position:relative;margin-top:10px;padding:24px 10px 12px;border-radius:16px;overflow:hidden;
      border:1px solid var(--pline);display:flex;flex-direction:column;gap:6px;justify-content:center;
      background:radial-gradient(130% 90% at 50% 0%,#fffdf6 0%,#f5eede 48%,#e9e0cd 100%)}
    .mt-stage:before{content:"";position:absolute;inset:0;pointer-events:none;
      background:repeating-linear-gradient(90deg,#221b2509 0 1px,transparent 1px 27px)}
    .mt-row{position:relative;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
    .mt-unit{position:relative;display:flex;flex-direction:column;align-items:center;gap:2px;padding:6px 4px 5px;
      border-radius:11px;background:#fffdf8d9;border:1px solid #221b2516;box-shadow:0 6px 14px -12px #000;
      transition:box-shadow .2s,opacity .35s,filter .35s;will-change:transform;min-width:0}
    .mt-unit .mt-art{width:44px;height:44px;display:grid;place-items:center;border-radius:9px;
      background:radial-gradient(circle at 50% 38%,#ffffff,#efe7d6 78%)}
    .mt-unit img{width:40px;height:40px;object-fit:contain}
    .mt-unit b{max-width:100%;font-size:10px;line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .mt-unit .mt-sub{max-width:100%;display:flex;gap:3px;align-items:center;justify-content:center;
      font-size:8.4px;color:var(--pmut);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden}
    .mt-unit .nat{flex:none;font-size:7.6px;font-weight:800;padding:0 3px;border-radius:4px;background:#221b250f;color:#5c5566}
    .mt-unit .ord{position:absolute;left:3px;top:3px;width:15px;height:15px;border-radius:8px;background:#221b25;color:#f6e6bd;
      font-size:9px;font-weight:900;line-height:15px;text-align:center;opacity:0;transform:scale(.4);
      transition:transform .16s,box-shadow .16s}
    .mt-unit .ord.on{opacity:1;transform:scale(1)}
    .mt-unit.turn{box-shadow:0 0 0 2px #dcbd84aa,0 8px 18px -12px #b8873f;z-index:3}
    .mt-unit.hit{animation:mt-hit .34s ease}
    .mt-unit.lunge-u{animation:mt-lunge-u .44s cubic-bezier(.3,.9,.3,1)}
    .mt-unit.lunge-d{animation:mt-lunge-d .44s cubic-bezier(.3,.9,.3,1)}
    .mt-unit.down{filter:grayscale(1) brightness(.96);opacity:.4}
    @keyframes mt-lunge-u{0%{transform:translateY(0)}32%{transform:translateY(-18px) scale(1.05)}100%{transform:translateY(0)}}
    @keyframes mt-lunge-d{0%{transform:translateY(0)}32%{transform:translateY(18px) scale(1.05)}100%{transform:translateY(0)}}
    @keyframes mt-hit{0%,100%{transform:translateX(0)}22%{transform:translateX(5px)}52%{transform:translateX(-4px)}78%{transform:translateX(3px)}}
    .mt-mid{display:flex;align-items:center;gap:8px;color:#a7772f;font-size:9px;font-weight:900;letter-spacing:.22em;padding:0 2px}
    .mt-mid:before,.mt-mid:after{content:"";height:1px;flex:1;background:linear-gradient(90deg,transparent,#221b2526,transparent)}
    .mt-banner{position:absolute;left:50%;top:5px;transform:translate(-50%,-16px);padding:3px 13px;border-radius:12px;
      background:#221b25ea;color:#f6e6bd;font-size:10px;font-weight:800;letter-spacing:.16em;opacity:0;
      transition:transform .22s;z-index:6;white-space:nowrap}
    .mt-banner.show{opacity:1;transform:translate(-50%,0)}
    .mt-dmg{position:absolute;z-index:7;font-weight:900;font-size:15px;letter-spacing:.02em;white-space:nowrap;
      text-shadow:0 1px 0 #ffffffcc,0 3px 8px #00000033;animation:mt-float .95s ease forwards;pointer-events:none}
    @keyframes mt-float{0%{opacity:0;transform:translate(-50%,8px) scale(.8)}
      22%{opacity:1;transform:translate(-50%,-3px) scale(1.12)}
      70%{opacity:1;transform:translate(-50%,-16px) scale(1)}
      100%{opacity:0;transform:translate(-50%,-30px) scale(1)}}
    .mt-flash{position:absolute;inset:0;border-radius:11px;pointer-events:none;opacity:0;
      background:radial-gradient(circle at 50% 50%,#fff 0%,#fff6 45%,transparent 72%)}
    .mt-flash.on{animation:mt-flash .32s ease}
    @keyframes mt-flash{0%{opacity:.95}100%{opacity:0}}
    .mt-unit.hit-static{box-shadow:0 0 0 2px #c0392b70,0 6px 14px -12px #000}
    .mt-dmg.static{animation:none!important;opacity:1!important;transform:translate(-50%,0)!important}
    .mt-skip{margin-top:10px}

    /* ---------- 对战奖励（一条显示） ---------- */
    .po-reward{position:relative;display:flex;align-items:center;gap:5px;margin-top:12px;
      padding:9px 10px;border-radius:13px;overflow:hidden;border:1px solid #e0b35e;
      background:linear-gradient(120deg,#fffaf0,#fdf0d2 46%,#f8e3b6);
      box-shadow:0 14px 26px -22px #a7772f,inset 0 1px 0 #fff}
    .po-reward:before{content:"";position:absolute;inset:0;pointer-events:none;border-radius:inherit;
      background:linear-gradient(112deg,#fff0 34%,#ffffffb0 48%,#fff0 62%) -140% 0/260% 100% no-repeat;
      animation:rw-sheen 4.8s ease-in-out infinite}
    @media(prefers-reduced-motion:reduce){.po-reward:before{animation:none}}
    @keyframes rw-sheen{0%,55%{background-position:-140% 0}100%{background-position:170% 0}}
    .po-reward .rw-mark{position:relative;width:8px;height:8px;flex:none;transform:rotate(45deg);border-radius:2px;
      background:linear-gradient(140deg,#f6d97a,#c08a2a)}
    .po-reward .rw-title{position:relative;flex:none;font-size:11.5px;font-weight:900;letter-spacing:.02em;color:#8a5a12}
    .po-reward .rw-tag{position:relative;flex:none;font-size:9.5px;font-weight:800;padding:1px 6px;border-radius:7px;
      background:#8a5a12;color:#ffeec2}
    .po-reward .rw-line{position:relative;flex:1;min-width:0;display:flex;align-items:center;flex-wrap:wrap;gap:3px;
      font-size:10px;font-weight:800;color:#5c4525}
    .po-reward .rw-cell{padding:1px 4px;border-radius:7px;background:#ffffffb0;border:1px solid #e0b35e40;color:#6b5124;white-space:nowrap}
    .po-reward .rw-cell.hit{background:#ffeec4;border-color:#d8a03a;color:#8a3f00}
    .po-reward .rw-cell.miss{color:#a3957c;background:#ffffff70;border-style:dashed}
    .po-reward .rw-sep{font-style:normal;color:#c9a86c;flex:none}
    .po-reward.lucky{box-shadow:0 0 0 1px #d8a03a,0 14px 26px -20px #a7772f,inset 0 1px 0 #fff;
      animation:rw-pop .5s cubic-bezier(.2,.9,.3,1) 1 both}
    @keyframes rw-pop{0%{opacity:0;transform:scale(.96)}60%{opacity:1;transform:scale(1.015)}100%{transform:scale(1)}}

    /* ---------- 规则折叠 ---------- */
    .po-rule-fold{margin-top:10px;border-radius:12px;border:1px solid #221b2524;background:#ffffff8c;overflow:hidden}
    .po-rule-fold>summary{display:flex;align-items:center;gap:7px;padding:10px 12px;cursor:pointer;
      font-size:11.5px;font-weight:800;letter-spacing:.1em;color:#5c5566;list-style:none;-webkit-tap-highlight-color:transparent}
    .po-rule-fold>summary::-webkit-details-marker{display:none}
    .po-rule-fold>summary i{width:7px;height:7px;margin-left:auto;border-right:1.6px solid currentColor;
      border-bottom:1.6px solid currentColor;transform:rotate(45deg) translateY(-2px);transition:transform .2s;opacity:.7}
    .po-rule-fold[open]>summary{border-bottom:1px solid #221b2514;color:#3c3446}
    .po-rule-fold[open]>summary i{transform:rotate(-135deg) translateY(-2px)}
    .po-rule-fold .po-rule{margin:0;border:0;background:none;padding:10px 12px 12px}
    `;
    document.head.appendChild(st);
  } catch (e){}

  /* ---------------- 覆盖层 + 页面栈 ---------------- */
  let overlay = null, body = null, titleEl = null;
  const stack = [];

  function ensureOverlay(){
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'pokeOverlay';
    overlay.className = 'notr';
    overlay.hidden = true;
    overlay.innerHTML = '<div class="po-bar"><button type="button" data-close>返回</button><h2></h2><span style="width:46px"></span></div><div class="po-body"></div>';
    document.body.appendChild(overlay);
    body = overlay.querySelector('.po-body');
    titleEl = overlay.querySelector('.po-bar h2');
    overlay.querySelector('[data-close]').addEventListener('click', back);
    return overlay;
  }
  function paint(){
    const top = stack[stack.length - 1];
    if (!top){                                     // 栈空 → 关闭，回到打开前的页面位置
      if (overlay) overlay.hidden = true;
      document.documentElement.style.overflow = '';
      cancelMatch(); clearTimeout(stepTimer);
      return;
    }
    ensureOverlay();
    overlay.hidden = false;
    document.documentElement.style.overflow = 'hidden';
    titleEl.textContent = top.title;
    body.innerHTML = '';
    top.build();
    overlay.scrollTop = 0;
    body.scrollTop = top.scroll || 0;
  }
  function go(title, build, opts){
    const cur = stack[stack.length - 1];
    if (cur) cur.scroll = body ? body.scrollTop : 0;
    if (opts && opts.replace && cur) stack.pop();
    stack.push({title, build, scroll: 0});
    paint();
  }
  function back(){
    const cur = stack[stack.length - 1];
    if (cur?.title === '匹配中' || cur?.title === '匹配成功') cancelMatch();
    if (cur?.title === '对战中') clearTimeout(stepTimer);
    if (cur) stack.pop();
    paint();
  }
  function popTo(n){ while (stack.length > n) stack.pop(); paint(); }

  /* ---------------- 阵型 ---------------- */
  function ownedKeys(limit = Infinity){
    const out = new Set();
    for (const k of save.keys){
      if (out.has(k) || !cardOf(k)) continue;
      out.add(k);
      if (out.size === limit) break;
    }
    return [...out];
  }
  const hasBattleTeam = () => ownedKeys(TEAM_SIZE).length === TEAM_SIZE;
  const bstOfKey = key => { const c = key ? cardOf(key) : null; return c ? c.bst : 0; };
  const lineupBst = (keys = pvp.lineup) => keys.reduce((n, key) => n + bstOfKey(key), 0);
  const lineupBstExcept = (exceptSlot) => pvp.lineup.reduce((n, key, i) => (i === exceptSlot ? n : n + bstOfKey(key)), 0);

  function ensureLineup(){
    const owned = new Set(save.keys);
    const used = new Set();
    const next = pvp.lineup.map(k => {
      if (!owned.has(k) || used.has(k) || !cardOf(k)) return '';
      used.add(k);
      return k;
    });
    let initialized = pvp.lineupInitialized;
    if (!initialized){
      const first = ownedKeys(TEAM_SIZE);
      if (first.length === TEAM_SIZE){
        const available = first.filter(k => !used.has(k));
        for (let i = 0; i < next.length; i++) if (!next[i]) next[i] = available.shift();
        initialized = true;
      }
    }
    // 种族值总和超限：每次挑最贵的一只，换成背包里更便宜且没上阵的；换不动就空出槽位
    let guard = 0;
    while (lineupBst(next) > TEAM_BST_LIMIT && guard++ < 12){
      let worst = -1, worstBst = 0;
      next.forEach((k, i) => { const b = bstOfKey(k); if (b > worstBst){ worst = i; worstBst = b; } });
      if (worst < 0) break;
      const cand = save.keys
        .filter(k => !next.includes(k) && !used.has(k) && cardOf(k) && cardOf(k).bst < worstBst)
        .sort((a, b) => cardOf(a).bst - cardOf(b).bst)[0];
      if (cand){ used.add(cand); next[worst] = cand; }
      else next[worst] = '';
    }
    if (initialized !== pvp.lineupInitialized || next.some((k, i) => k !== pvp.lineup[i])){
      pvp.lineup = next;
      pvp.lineupInitialized = initialized;
      savePvp();
    }
    return next;
  }
  const lineupCards = () => ensureLineup().map(key => cardOf(key)).filter(Boolean);

  function monRow(c){
    const mark = i => c.up === i ? `<u>${c.stats[i]}</u>` : c.down === i ? `<s>${c.stats[i]}</s>` : `${c.stats[i]}`;
    return `<div class="po-mon">
      <img src="${artOf(c)}" alt="" onerror="${fb(c)}">
      <span class="po-nm"><b>${nameplate(c)}</b><span class="nat">${c.nature}</span></span>
      <span class="po-num">攻 ${mark(1)} · 特 ${mark(3)} · 速 ${mark(5)}　${typeCN(c)}</span>
    </div>`;
  }
  function statBars(c){
    return [0, 1, 2, 3, 4, 5].map(i => {
      const cls = c.up === i ? 'up' : c.down === i ? 'down' : '';
      const mark = c.up === i ? '▲' : c.down === i ? '▼' : '';
      const pct = Math.min(100, c.stats[i] / 180 * 100);
      return `<span class="po-stat"><span>${STAT_CN[i]}</span><i><em style="width:${pct}%"></em></i>` +
        `<b class="${cls}">${c.stats[i]}${mark}</b></span>`;
    }).join('');
  }
  function combatStats(c){
    const attackLabel = isPhysical(c) ? '攻击' : '特攻';
    return `<span class="po-combat"><span>${attackLabel} <strong>${atkOf(c)}</strong></span><span>速度 <strong>${c.stats[5]}</strong></span></span>`;
  }
  function monTile(c){
    return `<div class="po-card" style="margin-top:10px">
      <div class="po-row">
        <img src="${artOf(c)}" alt="" onerror="${fb(c)}" style="width:62px;height:62px;object-fit:contain">
        <div style="min-width:0">
          <div class="po-row" style="gap:6px;flex-wrap:wrap"><b style="font-size:15px">${nameplate(c)}</b>
            <span class="po-tag">${c.ver.name}</span><span class="po-tag">${typeCN(c)}</span></div>
          <div class="po-muted" style="margin-top:4px">性格 <b style="color:#221b25">${c.nature}</b>　${natNote(c)}</div>
        </div>
      </div>
      <div class="po-stats">${statBars(c)}</div>
      <div class="po-muted" style="margin-top:8px">出手使用${isPhysical(c) ? '攻击' : '特攻'} ${atkOf(c)}。物理减伤 ${defensePercent(c.stats[2])} · 特殊减伤 ${defensePercent(c.stats[4])}。</div>
    </div>`;
  }

  function buildLineup(){
    const keys = ensureLineup();
    const slots = keys.map((key, i) => {
      const c = cardOf(key);
      if (!c) return `<button type="button" class="po-slot" data-slot="${i}"><span style="font-size:22px;color:#bcb4a6">＋</span><small>添加宝可梦</small></button>`;
      return `<button type="button" class="po-slot filled" data-slot="${i}">
        <span class="x" data-remove="${i}">×</span>
        <img src="${artOf(c)}" alt="" onerror="${fb(c)}">
        <b>${nameplate(c)}</b><small>${c.nature}</small>${combatStats(c)}</button>`;
    }).join('');
    const detail = keys.map(key => cardOf(key)).filter(Boolean).map(monTile).join('')
      || '<p class="po-muted" style="margin-top:12px">还没有上阵宝可梦，先去开包吧。</p>';
    body.innerHTML = `<div class="po-card">
        <div class="po-row" style="justify-content:space-between"><b style="font-size:13px">训练家名称</b>
          <span class="po-muted">排行榜显示这个名字</span></div>
        <div class="po-name">
          <input id="poNameInput" value="${(pvp.name || '').replace(/"/g, '&quot;')}" placeholder="最多 8 个字" maxlength="8" autocomplete="off" spellcheck="false">
          <button type="button" id="poNameSave">保存</button>
        </div>
        <div class="po-muted" id="poNameMsg" style="margin-top:6px">ID：${pvp.id}（名称只用于显示，可随时改）</div>
      </div>
      <div class="po-card" style="margin-top:10px">
        <div class="po-row" style="justify-content:space-between"><b style="font-size:13px">出战阵容 · 3 个槽位</b>
          <span class="po-muted">默认上阵最初获得的 3 只</span></div>
        <div class="po-slots">${slots}</div>
        <p class="po-hint">点槽位从已有的宝可梦里替换 · 改动自动保存 · <b>种族值总和 ${lineupBst()} / ${TEAM_BST_LIMIT}</b></p>
      </div>${detail}`;

    body.querySelectorAll('[data-slot]').forEach(btn => btn.addEventListener('click', ev => {
      if (ev.target.dataset.remove !== undefined) return;
      go('选择宝可梦', () => buildPicker(Number(btn.dataset.slot)));
    }));
    body.querySelectorAll('[data-remove]').forEach(el => el.addEventListener('click', ev => {
      ev.stopPropagation();
      pvp.lineup[Number(el.dataset.remove)] = '';
      savePvp();
      paint();
    }));
    const input = body.querySelector('#poNameInput'), msg = body.querySelector('#poNameMsg');
    const doSave = () => {
      const r = validateName(input.value);
      if (!r.ok){ msg.textContent = r.msg; msg.style.color = '#c0392b'; return; }
      pvp.name = r.name; savePvp();
      msg.textContent = `已保存：${r.name}`; msg.style.color = '#2f9e63';
      pokeToast('名称已保存');
    };
    body.querySelector('#poNameSave').addEventListener('click', doSave);
    input.addEventListener('keydown', ev => { if (ev.key === 'Enter'){ ev.preventDefault(); input.blur(); doSave(); } });
    input.addEventListener('input', () => { msg.textContent = `ID：${pvp.id}`; msg.style.color = ''; });
  }

  /* 选卡列表排序：种族值 / 攻击·特攻 / 编号，各两向 */
  const PICKER_SORTS = [
    ['default', '默认（开包顺序）'],
    ['bst-desc', '种族值 高→低'], ['bst-asc', '种族值 低→高'],
    ['atk-desc', '攻击/特攻 高→低'], ['atk-asc', '攻击/特攻 低→高'],
    ['id-desc', '编号 大→小'], ['id-asc', '编号 小→大']
  ];
  let pickerSort = 'default';
  try {
    const saved = localStorage.getItem('poke-picker-sort');
    if (PICKER_SORTS.some(([id]) => id === saved)) pickerSort = saved;
  } catch (e){}
  function sortPickerKeys(keys, mode){
    if (mode === 'default') return keys;
    const asc = mode.endsWith('asc');
    const field = mode.split('-')[0];
    const val = c => field === 'bst' ? c.bst : field === 'atk' ? atkOf(c) : c.id;
    return keys.slice().sort((a, b) => {
      const ca = cardOf(a), cb = cardOf(b);
      if (!ca || !cb) return 0;
      const d = (val(ca) - val(cb)) * (asc ? 1 : -1);
      return d || ca.id - cb.id || ca.bst - cb.bst;
    });
  }

  function buildPicker(slot, query){
    const keys = ownedKeys().reverse();
    const cur = pvp.lineup[slot];
    const q = (query || '').replace(/\D/g, '');
    const filtered = q ? keys.filter(k => String(k).split(':')[0] === String(Number(q))) : keys;
    const shown = sortPickerKeys(filtered, pickerSort);
    const othersBst = lineupBstExcept(slot);
    const rows = shown.slice(0, 300).map(k => {
      const c = cardOf(k);
      const used = pvp.lineup.includes(k) && k !== cur;
      const overBst = othersBst + c.bst > TEAM_BST_LIMIT;   // 换这只就超总和
      const off = used || overBst;
      const tagText = used ? '已在阵容中' : overBst ? `+${othersBst + c.bst} 超总和` : c.nature;
      return `<button type="button" class="po-line" data-pick="${k}" ${off ? 'disabled style="opacity:.45"' : ''}>
        <img src="${artOf(c)}" alt="" onerror="${fb(c)}" style="width:28px;height:28px;object-fit:contain;flex:none">
        <span class="po-picker-card">
          <span class="po-row"><span class="name">${nameplate(c, `No.${String(c.id).padStart(4, '0')} ${c.name}`)}${k === cur ? '（当前）' : ''}</span><span class="po-muted">${tagText}</span></span>
          ${combatStats(c)}
        </span>
        <span class="pts po-picker-score">${c.bst}<small>种族值</small></span></button>`;
    }).join('');
    body.innerHTML = `<div class="po-search-line">
        <input id="poPickNum" type="search" inputmode="numeric" maxlength="4" autocomplete="off"
          placeholder="按编号查找，例如 6 / 150" value="${q}">
        <button type="button" id="poPickClear">清除</button>
      </div>
      <label class="po-sort-line notr"><span>排序</span>
        <select id="poPickSort" aria-label="选卡排序">${PICKER_SORTS.map(([id, label]) =>
          `<option value="${id}"${id === pickerSort ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
      <div class="po-muted" style="margin-top:8px">${q
        ? `No.${String(Number(q)).padStart(4, '0')} 共 ${shown.length} 张（不同性格算不同卡）`
        : `已收集 ${keys.length} 张卡`}　放入第 ${slot + 1} 槽</div>
      <div class="po-muted po-ur-note" style="margin-top:4px">另两只合计 ${othersBst} · 本槽还能选 ${Math.max(0, TEAM_BST_LIMIT - othersBst)} 以内（总和上限 ${TEAM_BST_LIMIT}）</div>
      ${shown.length ? `<div class="po-list">${rows}</div>` : '<p class="po-muted" style="margin-top:12px">没有匹配的卡。</p>'}`;
    const input = body.querySelector('#poPickNum');
    input.addEventListener('input', () => {
      const v = input.value.replace(/\D/g, '').slice(0, 4);
      const scrollTop = body.scrollTop;
      buildPicker(slot, v);
      body.scrollTop = scrollTop;
      const next = body.querySelector('#poPickNum');
      if (next){ next.focus(); next.setSelectionRange(v.length, v.length); }
    });
    body.querySelector('#poPickClear').addEventListener('click', () => buildPicker(slot, ''));
    body.querySelector('#poPickSort').addEventListener('change', ev => {
      const v = ev.target.value;
      pickerSort = PICKER_SORTS.some(([id]) => id === v) ? v : 'default';
      try { localStorage.setItem('poke-picker-sort', pickerSort); } catch (e){}
      const scrollTop = body.scrollTop, keep = body.querySelector('#poPickNum')?.value || '';
      buildPicker(slot, keep);
      body.scrollTop = scrollTop;
      const next = body.querySelector('#poPickNum');
      if (next) next.focus({preventScroll: true});
    });
    body.querySelectorAll('[data-pick]').forEach(btn => btn.addEventListener('click', () => {
      if (btn.disabled) return;
      pvp.lineup[slot] = btn.dataset.pick;
      savePvp();
      back();
    }));
  }

  /* ---------------- 排行榜（只有真人） ---------------- */
  function mergeBoard(list){
    const map = new Map((pvp.board || []).map(e => [e.id, e]));
    for (const e of list){
      if (!e || !e.id) continue;
      const n = validateName(e.name);
      map.set(e.id, {id: String(e.id), name: n.ok ? n.name : '训练家',
                     points: Math.max(0, Number(e.points) || 0), level: Number(e.level) || 1});
    }
    pvp.board = [...map.values()].sort((a, b) => b.points - a.points).slice(0, 50);
    savePvp();
  }
  function rememberFoe(foe){
    if (!foe || !foe.id) return;
    mergeBoard([{id: foe.id, name: foe.name, points: foe.points || 0, level: foe.level}]);
  }
  function boardRows(){
    const map = new Map((pvp.board || []).map(e => [e.id, e]));
    map.set(pvp.id, {id: pvp.id, name: nameOf(), points: pvp.points, level: lvOf()});
    return [...map.values()].sort((a, b) => b.points - a.points || (a.id === pvp.id ? -1 : 1)).slice(0, 50);
  }

  function buildRank(){
    const list = boardRows();
    const myRank = list.findIndex(p => p.id === pvp.id) + 1;
    const rows = list.map((p, i) => `<div class="po-line ${p.id === pvp.id ? 'me' : ''}">
      <span class="rank">${i + 1}</span><span class="name">${p.name}${p.id === pvp.id ? '（你）' : ''}</span>
      <span class="po-muted" style="flex:none">Lv.${p.level}</span>
      <span class="pts">${p.points}</span></div>`).join('');
    body.innerHTML = `<div class="po-card">
        <div class="po-row" style="justify-content:space-between"><b style="font-size:13px">赛季积分</b>
          <span class="po-muted">胜 3 / 平 1 / 负 0</span></div>
        <div class="po-row" style="margin-top:10px;gap:14px;flex-wrap:wrap">
          <span class="po-muted">名次 <b style="color:#a7772f;font-size:15px">${myRank}</b></span>
          <span class="po-muted">积分 <b style="color:#a7772f;font-size:15px">${pvp.points}</b></span>
          <span class="po-muted">战绩 <b style="color:#2f9e63">${pvp.wins}胜</b> / <b style="color:#a7772f">${pvp.draws}平</b> / <b style="color:#c0392b">${pvp.losses}负</b></span>
        </div></div>
      <div class="po-list">${rows}</div>
      <p class="po-muted" style="margin-top:12px">${list.length > 1
        ? '只列真实对战过的玩家；连上匹配服务器后会同步全服榜单。'
        : '还没有遇到其他玩家。连上匹配服务器后这里会出现真人；没连服务器时只记你自己。'}</p>
      <div class="po-actions"><button type="button" class="po-btn ghost" id="poRankName">修改名称</button></div>`;
    body.querySelector('#poRankName').addEventListener('click', () => go('阵型', buildLineup));
  }

  /* ---------------- 对战 ---------------- */
  let matchTimer = 0, stepTimer = 0;

  /* 打完把积分上报给服务器（没有服务器就跳过，纯本地记分） */
  function reportScore(){
    if (!MATCH_URL) return;
    try {
      const s = new WebSocket(MATCH_URL);
      const timeout = setTimeout(() => s.close(), 7000);
      s.onclose = () => clearTimeout(timeout);
      s.onopen = () => {
        try { s.send(JSON.stringify({t:'report', build: APP_BUILD, id: pvp.id, name: nameOf(), level: lvOf(), points: pvp.points})); } catch (e){}
      };
      s.onmessage = event => {
        try { if (['reported', 'error'].includes(JSON.parse(event.data).t)) s.close(); } catch (e){}
      };
      s.onerror = () => { try { s.close(); } catch (e){} };
    } catch (e){}
  }

  function randomBot(level){
    const pool = MON.filter(m => m[4] >= 300);
    const picks = [];
    let guard = 0;
    while (picks.length < TEAM_SIZE && guard++ < 400){
      const m = pool[Math.floor(Math.random() * pool.length)];
      if (!picks.some(x => x[0] === m[0])) picks.push(m);
    }
    const mons = picks.map(m => cardOf(m[0] + ':' + Math.floor(Math.random() * VERS.length), 0)).filter(Boolean);
    return {id: '', name: BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)], level, mons, points: 0, bot: true};
  }

  /* ---- 实时匹配：WebSocket，15s 兜底 ---- */
  let cancelOnlineMatch = null;
  function cancelMatch(){
    clearTimeout(matchTimer);
    cancelOnlineMatch?.();
  }

  function wsMatch(payload, cb){
    let socket;
    try { socket = new WebSocket(MATCH_URL); } catch (e){ return cb.fail(e); }
    let finished = false, timer = 0, tick = 0;
    const cancel = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer); clearInterval(tick);
      cancelOnlineMatch = null;
      socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
      socket.close();
    };
    cancelOnlineMatch = cancel;
    const finish = (fn, arg) => {
      if (finished) return;
      cancel();
      fn(arg);
    };
    const send = obj => { try { socket.send(JSON.stringify(obj)); } catch (e){} };

    socket.onopen = () => {
      send({t: 'hello', id: pvp.id, name: nameOf(), level: payload.level, points: pvp.points});
      send({t: 'join', build: APP_BUILD, lineup: payload.lineup, enhancements: payload.enhancements});
      cb.onStatus('已连接服务器，正在排队…');
    };
    socket.onmessage = ev => {
      let m = null;
      try { m = JSON.parse(ev.data); } catch (e){ return; }
      if (!m || !m.t) return;
      if (m.t === 'waiting'){
        cb.onStatus(m.count ? `队列 ${m.count} 人，等待对手…` : '已进入队列，等待对手…');
      } else if (m.t === 'matched'){
        const foe = m.foe || {};
        const relaysEnhancements = foe.enhancements && typeof foe.enhancements === 'object' && !Array.isArray(foe.enhancements);
        const lineup = Array.isArray(foe.lineup) ? foe.lineup : [];
        const mons = lineup.map(key => cardOf(key, enhancementLevel(foe.enhancements?.[key]))).filter(Boolean);
        if (!mons.length) return finish(cb.fail, new Error('bad-foe'));
        finish(cb.ok, {id: String(foe.id || ''), name: validateName(foe.name).ok ? foe.name : '训练家',
                       level: Number(foe.level) || payload.level, mons, points: Number(foe.points) || 0,
                       bot: false, relaysEnhancements});
      } else if (m.t === 'board' && Array.isArray(m.list)){
        mergeBoard(m.list);
      } else if (m.t === 'error'){
        const error = new Error(m.msg || 'server-error');
        error.code = m.code;
        finish(cb.fail, error);
      }
    };
    socket.onerror = () => finish(cb.fail, new Error('ws-error'));
    socket.onclose = () => finish(cb.fail, new Error('ws-closed'));
    timer = setTimeout(() => finish(cb.fail, new Error('timeout')), MATCH_TIMEOUT);
    let left = Math.round(MATCH_TIMEOUT / 1000);
    tick = setInterval(() => {
      left--;
      if (left > 0) cb.onStatus(`正在匹配… ${left}s 后自动安排同等级对手`);
    }, 1000);
  }

  /* ---- 战斗模拟 ---- */
  function hashStr(s){
    let h = 2166136261;
    for (let i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function simulate(myMons, foeMons, myLevel, foeLevel, firstSide = 'me'){
    let meHp = hpFor(myLevel, myMons), foeHp = hpFor(foeLevel, foeMons);
    const start = {me: meHp, foe: foeHp};
    const myProtection = levelProtection(foeLevel, myLevel), foeProtection = levelProtection(myLevel, foeLevel);
    const rounds = [];
    let ended = false;
    for (let round = 1; round <= MAX_ROUND && !ended; round++){
      const order = [];
      myMons.forEach((c, i) => order.push({side: 'me', i, c}));
      foeMons.forEach((c, i) => order.push({side: 'foe', i, c}));
      order.sort((a, b) => b.c.stats[5] - a.c.stats[5] || hashStr(a.c.key) - hashStr(b.c.key)
        || Number(b.side === firstSide) - Number(a.side === firstSide));
      const events = [];
      for (const act of order){
        const atkSide = act.side === 'me' ? myMons : foeMons;
        const defSide = act.side === 'me' ? foeMons : myMons;
        const di = act.i % defSide.length;
        const a = atkSide[act.i], d = defSide[di];
        if (!a || !d) continue;
        const physical = isPhysical(a);
        const atk = physical ? a.stats[1] : a.stats[3];
        const def = physical ? d.stats[2] : d.stats[4];
        const mult = effectiveness(a.types, d.types);
        const protection = act.side === 'me' ? foeProtection : myProtection;
        const damage = atk * mult * DEFENSE_CURVE * (PROTECTION_SCALE - protection)
          / ((DEFENSE_CURVE + effectiveDefense(def)) * PROTECTION_SCALE);
        const dmg = damage > 0 ? Math.max(1, Math.floor(damage)) : 0;
        if (act.side === 'me') foeHp = Math.max(0, foeHp - dmg);
        else meHp = Math.max(0, meHp - dmg);
        events.push({round, side: act.side, i: act.i, di, atkName: a.name, defName: d.name,
                     physical, atk, def, mult, protection, dmg, meHp, foeHp});
        if (meHp <= 0 || foeHp <= 0){ ended = true; break; }
      }
      rounds.push({n: round, events, order: order.map(o => ({side: o.side, i: o.i})), last: round === MAX_ROUND});
    }
    let result = 'draw';
    if (meHp <= 0 && foeHp > 0) result = 'lose';
    else if (foeHp <= 0 && meHp > 0) result = 'win';
    return {rounds, meHp, foeHp, start, result, roundsPlayed: rounds.length};
  }

  function unitCard(c, side, i){
    return `<div class="mt-unit ${side}" data-side="${side}" data-i="${i}">
      <span class="ord"></span>
      <div class="mt-art"><img src="${artOf(c)}" alt="" onerror="${fb(c)}"></div>
      <b>${nameplate(c)}</b>
      <div class="mt-sub"><span class="nat">${c.nature}</span>速${c.stats[5]}</div>
    </div>`;
  }
  function stageHTML(myMons, foeMons, banner){
    return `<div class="mt-stage" data-stage>
      <div class="mt-banner" data-banner>${banner || ''}</div>
      <div class="mt-row foe">${foeMons.map((c, i) => unitCard(c, 'foe', i)).join('')}</div>
      <div class="mt-mid">VS</div>
      <div class="mt-row me">${myMons.map((c, i) => unitCard(c, 'me', i)).join('')}</div>
    </div>`;
  }
  function topBars(myMons, foe){
    const myLv = lvOf();
    const myHp = hpFor(myLv, myMons), foeHp = hpFor(foe.level, foe.mons);
    return `<div class="mt-top">
      <div>
        <div class="mt-who">${nameOf()}<small>Lv.${myLv}</small></div>
        <div class="mt-hp" data-hp="me"><i style="width:100%"></i></div>
        <div class="mt-num" data-num="me">HP ${myHp} / ${myHp}</div>
      </div>
      <div class="mt-vsbadge">VS</div>
      <div>
        <div class="mt-who r"><small>Lv.${foe.level}</small><span data-foe-name>对手</span></div>
        <div class="mt-hp foe" data-hp="foe"><i style="width:100%"></i></div>
        <div class="mt-num r" data-num="foe">HP ${foeHp} / ${foeHp}</div>
      </div>
    </div>`;
  }

  /* ---------------- 对战奖励面板 ---------------- */
  const packNameOf = key => (PACK_CONF[String(key).split(':')[0]] || {}).name || '卡包';
  function rollSpecialPack(){
    if (!SPECIAL_POOL.length) return null;
    return SPECIAL_POOL[Math.floor(Math.random() * SPECIAL_POOL.length)] + ':1';
  }
  /* 奖励面板：整块压成一条，不再一行一项 */
  function rewardLine(opt){
    return `<div class="po-reward${opt.luck ? ' lucky' : ''}"${opt.note ? ` title="${opt.note}"` : ''}>
      <span class="rw-mark" aria-hidden="true"></span>
      <b class="rw-title">${opt.title}</b>
      ${opt.tag ? `<span class="rw-tag">${opt.tag}</span>` : ''}
      <span class="rw-line">${opt.items.map(it => `<span class="rw-cell${it.hit ? ' hit' : ''}${it.miss ? ' miss' : ''}">${it.text}</span>`).join('')}</span>
    </div>`;
  }
  const specialRateText = `${Math.round(SPECIAL_RATE * 100)}%`;
  function entryRewardLine(){
    return rewardLine({
      title:'对战奖励',
      items:[
        {text:`胜${BATTLE_PACKS.win}包`, hit:true},
        {text:`平${BATTLE_PACKS.draw}包`},
        {text:`负${BATTLE_PACKS.lose}包`},
        {text:`${specialRateText}特殊包`, hit:true},
        {text:`每日+1包`, hit:true}
      ],
      note:`胜 ${WIN_PTS} / 平 ${DRAW_PTS} / 负 0 分；不论胜负，结算时都有 ${specialRateText} 概率额外获得 1 个特殊卡包（属性球 / 究极球，不含大师球）。每天前 ${DAILY_BATTLES} 场对战，每场再额外送 1 包：高级球 90% / 究极球 9% / 大师球 1%，大师球每天最多 1 张。`
    });
  }
  function resultRewardLine(result, pts, packs, special, dailyPack){
    const items = [
      {text:`基础包×${packs}`, hit:true},
      {text:`积分+${pts}`, hit: pts > 0}
    ];
    if (special) items.push({text:`✦${packNameOf(special)}`, hit:true});
    if (dailyPack) items.push({text:`每日+${packNameOf(dailyPack)}`, hit:true});
    else if (dailyState().battles >= DAILY_BATTLES) items.push({text:`今日场次已领完`, miss:true});
    return rewardLine({ title:'本场奖励', items, luck: !!special || !!dailyPack });
  }

  function buildEntry(){
    const mons = lineupCards();
    if (mons.length < TEAM_SIZE){
      body.innerHTML = `<div class="po-card"><p class="po-muted">${TEAM_READY_HINT}</p></div>
        <div class="po-actions"><button type="button" class="po-btn" id="poToLineup2">去阵型</button></div>`;
      body.querySelector('#poToLineup2').addEventListener('click', openLineup);
      return;
    }
    const lv = lvOf();
    const hpBonus = teamHpBonus(mons);
    body.innerHTML = `
      <div class="po-card">
        <div class="po-row" style="justify-content:space-between">
          <b style="font-size:13px">${nameOf()} · Lv.${lv}</b>
          <span class="po-muted">积分 ${pvp.points}｜${pvp.wins}胜 ${pvp.draws}平 ${pvp.losses}负｜今日奖励 ${Math.max(0, DAILY_BATTLES - dailyState().battles)}/${DAILY_BATTLES}</span>
        </div>
        <div class="po-hp"><i style="width:100%"></i></div>
        <div class="po-muted" style="margin-top:6px">生命值 <b style="color:#221b25">${hpFor(lv, mons)}</b>
          <span style="opacity:.7">（三只 HP ${teamHpStat(mons)} × ${hpScale(lv).toFixed(2)}（等级 ${lv} 加成）${hpBonus ? ` · 含强化 +${hpBonus}` : ''}）</span></div>
        <div class="po-mons" style="margin-top:10px">${mons.map(monRow).join('')}</div>
        <div class="po-muted" style="margin-top:8px">种族值总和 <b style="color:${lineupBst() > TEAM_BST_LIMIT ? '#c0392b' : '#221b25'}">${lineupBst()}</b> / ${TEAM_BST_LIMIT}</div>
      </div>
      <button type="button" class="po-btn" id="poMatch" style="margin-top:14px">开始匹配</button>
      ${entryRewardLine()}
      <details class="po-rule-fold">
        <summary><span>规则说明</span><i aria-hidden="true"></i></summary>
        <div class="po-rule">
          每回合 6 只按速度从快到慢各出手一次，打正对面的宝可梦；进攻取「攻击 / 特攻」较高项，
          防御降低物理伤害，特防降低特殊伤害。减伤收益递减，<b>${DEFENSE_LIMIT} 点达到 ${defensePercent(DEFENSE_LIMIT)} 减伤上限</b>。
          受击方低于 ${PROTECTION_LEVEL_CUTOFF} 级时，每比对手低 1 级额外免伤 ${protectionPercent(PROTECTION_PER_LEVEL)}，<b>相差 ${LEVEL_GAP_LIMIT} 级达到 ${protectionPercent(LEVEL_GAP_LIMIT * PROTECTION_PER_LEVEL)}</b>。
          属性免疫时无效，其余命中至少造成 1 点伤害。
          <b>${MAX_ROUND} 回合</b>未分胜负判平。胜 ${WIN_PTS} 分、平 ${DRAW_PTS} 分、负 0 分。
          每天前 ${DAILY_BATTLES} 场对战每场额外送 1 包（高级球 90% / 究极球 9% / 大师球 1%），大师球每天最多 1 张。
          ${MATCH_URL ? '' : '<br>本地练习会安排同等级对手，奖励照常结算。'}
        </div>
      </details>
      <div class="po-actions">
        <button type="button" class="po-btn ghost" id="poToLineup">调整阵型</button>
        <button type="button" class="po-btn ghost" id="poToRank">排行榜</button>
      </div>`;
    body.querySelector('#poMatch').addEventListener('click', startMatch);
    body.querySelector('#poToLineup').addEventListener('click', openLineup);
    body.querySelector('#poToRank').addEventListener('click', openRank);
  }

  function startMatch(){
    cancelMatch();
    const mons = lineupCards();
    if (mons.length < TEAM_SIZE){ pokeToast(TEAM_READY_HINT); return; }
    const totalBst = mons.reduce((n, c) => n + c.bst, 0);
    if (totalBst > TEAM_BST_LIMIT){ pokeToast(`${BST_HINT}（现在 ${totalBst}），去阵型换一只`); return; }
    const level = lvOf();
    const enhancements = Object.fromEntries(mons.filter(c => c.enhancement).map(c => [c.key, c.enhancement]));
    const payload = {level, lineup: mons.map(c => c.key), enhancements};
    const setStatus = t => { const el = body.querySelector('#poStatus'); if (el) el.textContent = t; };

    go('匹配中', () => {
      body.innerHTML = `<div class="po-search"><div class="po-spin"></div>
        <b style="font-size:14px;letter-spacing:.12em">正在匹配对手…</b>
        <p class="po-muted" id="poStatus" role="status">${MATCH_URL ? '正在连接对战服务…' : '正在安排同等级练习对手…'}</p>
        <button type="button" class="po-btn ghost" id="poCancel" style="width:150px;height:38px;font-size:12px">取消</button></div>`;
      body.querySelector('#poCancel').addEventListener('click', back);
    });
    const matching = stack.at(-1);

    const onMatched = (foe, note = '') => {
      if (stack.at(-1) !== matching) return;
      const usesEnhancements = foe.bot || foe.relaysEnhancements;
      const myMons = usesEnhancements ? mons : mons.map(c => cardOf(c.key, 0));
      if (!usesEnhancements && teamHpBonus(mons)) note = '本局使用未强化能力值';
      go('匹配成功', () => buildMatchSuccess(myMons, foe, note), {replace: true});
      pokeToast('匹配成功', {duration: 1000, animate: false});
      const confirmation = stack.at(-1);
      matchTimer = setTimeout(() => {
        if (stack.at(-1) === confirmation) go('对战中', () => buildBattle(myMons, foe), {replace: true});
      }, MATCH_START_DELAY);
    };
    const fallback = err => {
      if (err?.code === 'update-required'){
        setStatus('游戏版本已更新，正在检查并下载新版…');
        navigator.serviceWorker?.getRegistration().then(registration => registration?.update()).catch(() => {});
        return;
      }
      if (err?.code === 'version-unavailable'){
        setStatus('暂时无法确认游戏版本，请取消后重试。');
        return;
      }
      const note = err?.message === 'timeout' ? '暂未匹配到玩家，已安排练习对手' : '暂时连不上对战服务，已安排练习对手';
      onMatched(randomBot(level), note);
    };

    if (!MATCH_URL){
      matchTimer = setTimeout(() => onMatched(randomBot(level)), 1200);
      return;
    }
    wsMatch(payload, {onStatus: setStatus, ok: onMatched, fail: fallback});
  }

  function buildMatchSuccess(myMons, foe, note){
    const myLevel = lvOf();
    const protection = levelProtection(Math.max(myLevel, foe.level), Math.min(myLevel, foe.level));
    const levelNote = protection ? `${myLevel < foe.level ? '我方' : '对手'}获得 ${protectionPercent(protection)} 等级免伤。` : '';
    body.innerHTML = `${topBars(myMons, foe)}${stageHTML(myMons, foe.mons, '')}
      <p class="po-rule" role="status">${note ? `${note}。` : ''}${levelNote}2 秒后自动开始对战。</p>`;
    body.querySelector('[data-foe-name]').textContent = foe.name;
  }

  function buildBattle(myMons, foe){
    const myLv = lvOf(), myMax = hpFor(myLv, myMons), foeMax = hpFor(foe.level, foe.mons);
    const firstSide = foe.relaysEnhancements && foe.id < pvp.id ? 'foe' : 'me';
    const res = simulate(myMons, foe.mons, myLv, foe.level, firstSide);
    body.innerHTML = `${topBars(myMons, foe)}${stageHTML(myMons, foe.mons, '')}
      <div class="po-log" id="poLog"></div>
      <button type="button" class="po-btn ghost mt-skip" id="poSkip">跳过动画</button>`;

    body.querySelector('[data-foe-name]').textContent = foe.name;
    const bars = {me: body.querySelector('[data-hp="me"] i'), foe: body.querySelector('[data-hp="foe"] i')};
    const hpBox = {me: body.querySelector('[data-hp="me"]'), foe: body.querySelector('[data-hp="foe"]')};
    const nums = {me: body.querySelector('[data-num="me"]'), foe: body.querySelector('[data-num="foe"]')};
    const banner = body.querySelector('[data-banner]');
    const stage = body.querySelector('[data-stage]');
    const log = body.querySelector('#poLog');
    const units = {me: [], foe: []};
    stage.querySelectorAll('.mt-unit').forEach(el => units[el.dataset.side].push(el));

    const battle = stack.at(-1);
    let meHp = myMax, foeHp = foeMax, stopped = false, settled = false;
    const isPlaying = () => !stopped && stack.at(-1) === battle;
    const settle = () => {
      if (settled || stack.at(-1) !== battle) return;
      settled = true;
      finish(res, myMons, foe);
    };

    const paintHP = () => {
      bars.me.style.width = Math.max(0, meHp / myMax * 100) + '%';
      bars.foe.style.width = Math.max(0, foeHp / foeMax * 100) + '%';
      nums.me.textContent = `HP ${meHp} / ${myMax}`;
      nums.foe.textContent = `HP ${foeHp} / ${foeMax}`;
    };
    const showBanner = (text, ms) => {
      banner.textContent = text;
      banner.classList.add('show');
      clearTimeout(banner._t);
      banner._t = setTimeout(() => banner.classList.remove('show'), ms || 1100);
    };
    function floatText(el, text, color){
      if (!el) return;
      const box = stage.getBoundingClientRect(), r = el.getBoundingClientRect();
      const span = document.createElement('span');
      span.className = REDUCE ? 'mt-dmg static' : 'mt-dmg';
      span.textContent = text;
      span.style.color = color;
      span.style.left = (r.left - box.left + r.width / 2) + 'px';
      span.style.top = (r.top - box.top + 10) + 'px';
      stage.appendChild(span);
      setTimeout(() => span.remove(), 980);
    }
    function splash(el){
      if (!el) return;
      const f = document.createElement('span');
      f.className = 'mt-flash';
      el.appendChild(f);
      requestAnimationFrame(() => f.classList.add('on'));
      setTimeout(() => f.remove(), 340);
    }
    function logLine(ev){
      const mine = ev.side === 'me';
      const line = document.createElement('div');
      line.className = mine ? 'me' : 'foe';
      const eff = effLabel(ev.mult);
      line.innerHTML = `<span class="rd">R${ev.round}</span><b>${ev.atkName}</b> 用${ev.physical ? '攻击' : '特攻'} ${ev.atk} 打 <b>${ev.defName}</b> 的${ev.physical ? '防御' : '特防'} ${ev.def}` +
        (ev.mult > 0 ? `<span class="po-muted"> · 减伤 ${defensePercent(ev.def)}</span>` : '') +
        (ev.mult > 0 && ev.protection ? `<span class="po-muted"> · 等级免伤 ${protectionPercent(ev.protection)}</span>` : '') +
        (eff ? `<span class="eff ${effClass(ev.mult)}">${eff} ×${ev.mult}</span>` : '') +
        (ev.dmg > 0 ? `　<span style="color:${mine ? '#2f9e63' : '#c0392b'};font-weight:800">-${ev.dmg}</span>`
                    : '　<span class="po-muted">无伤害</span>');
      log.appendChild(line);
      log.scrollTop = log.scrollHeight;
    }

    /* 出手顺序：依次点亮 1-6 */
    function markOrder(list, animate, done){
      stage.querySelectorAll('.ord').forEach(o => { o.classList.remove('on'); o.textContent = ''; });
      let k = 0;
      const put = () => {
        if (!isPlaying()) return;
        const item = list[k];
        const pool = units[item.side] || [];
        const el = pool[item.i % pool.length];
        if (el){
          const o = el.querySelector('.ord');
          if (o){ o.textContent = k + 1; o.classList.add('on'); }
        }
        k++;
        if (k < list.length) setTimeout(put, animate ? 140 : 0);
        else if (done) setTimeout(done, animate ? 300 : 0);
      };
      if (!list.length){ if (done) done(); return; }
      put();
    }

    /* 整场拆成「回合字幕 + 逐次出手」脚本 */
    const script = [];
    res.rounds.forEach(r => {
      script.push({type: 'round', text: r.last ? `第 ${r.n} 回合 · 最后一回合` : `第 ${r.n} 回合`, order: r.order});
      r.events.forEach(ev => script.push({type: 'hit', ev}));
    });

    let idx = 0;
    function next(){
      if (!isPlaying()) return;
      if (idx >= script.length){
        stepTimer = setTimeout(settle, 420);
        return;
      }
      const step = script[idx++];
      if (step.type === 'round'){
        showBanner(step.text, 1150);
        markOrder(step.order, false);
        stepTimer = setTimeout(next, 700);
        return;
      }
      const ev = step.ev;
      const mine = ev.side === 'me';
      const enemyUnits = units[mine ? 'foe' : 'me'];
      const src = units[ev.side][ev.i % units[ev.side].length];
      const dst = enemyUnits.length ? enemyUnits[ev.di % enemyUnits.length] : null;
      if (src) src.classList.add('turn');
      logLine(ev);
      if (src && !REDUCE) src.classList.add(mine ? 'lunge-u' : 'lunge-d');
      setTimeout(() => {
        if (!isPlaying()) return;
        if (src) src.classList.remove('lunge-u', 'lunge-d');
        meHp = ev.meHp; foeHp = ev.foeHp;
        paintHP();
        if (dst){
          splash(dst);
          if (ev.dmg > 0){
            const hitCls = REDUCE ? 'hit-static' : 'hit';
            dst.classList.add(hitCls);
            setTimeout(() => dst.classList.remove(hitCls), REDUCE ? 420 : 360);
            floatText(dst, '-' + ev.dmg, mine ? '#c0392b' : '#2f9e63');
            hpBox[mine ? 'foe' : 'me'].classList.add('shake');
            setTimeout(() => hpBox[mine ? 'foe' : 'me'].classList.remove('shake'), 320);
          } else {
            floatText(dst, ev.mult === 0 ? '无效' : '无伤害', '#7d7282');
          }
        }
        if (src) src.classList.remove('turn');
        if (meHp <= 0 || foeHp <= 0){
          stopped = true;
          (meHp <= 0 ? units.me : units.foe).forEach(u => u.classList.add('down'));
          stepTimer = setTimeout(settle, 700);
          return;
        }
        stepTimer = setTimeout(next, T_GAP);
      }, REDUCE ? 0 : T_LUNGE);
    }

    body.querySelector('#poSkip').addEventListener('click', () => {
      if (stack.at(-1) !== battle) return;
      clearTimeout(stepTimer);
      stopped = true;
      meHp = res.meHp; foeHp = res.foeHp; paintHP();
      settle();
    });

    /* 开场：先按第 1 回合的速度顺序标记 1-6，再播第 1 回合 */
    paintHP();
    showBanner('准备', 700);
    stepTimer = setTimeout(() => {
      markOrder(res.rounds[0] ? res.rounds[0].order : [], true, () => {
        if (!isPlaying()) return;
        showBanner('第 1 回合', 1000);
        stepTimer = setTimeout(next, 620);
      });
    }, 380);
  }

  function finish(res, myMons, foe){
    clearTimeout(stepTimer);
    const pts = res.result === 'win' ? WIN_PTS : res.result === 'draw' ? DRAW_PTS : 0;
    const packs = BATTLE_PACKS[res.result];
    save.packs[BASE_PACK] = (save.packs[BASE_PACK] ?? 0) + packs;
    const special = rollSpecialPack();
    if (special) save.packs[special] = (save.packs[special] ?? 0) + 1;
    const dailyPack = rollDailyPack();                       // 每日前 5 场：额外 1 包
    if (dailyPack) save.packs[dailyPack] = (save.packs[dailyPack] ?? 0) + 1;
    storeSave();
    pvp.points += pts;
    if (res.result === 'win') pvp.wins++;
    else if (res.result === 'draw') pvp.draws++;
    else pvp.losses++;
    pvp.history.push({r: res.result, pts, at: Date.now(), special: special || undefined, daily: dailyPack || undefined});
    pvp.history = pvp.history.slice(-20);
    if (foe && !foe.bot) rememberFoe(foe);
    savePvp();
    reportScore();
    try { syncCurrentPack(); } catch (error){ console.warn('Battle reward inventory refresh failed', error); }

    const label = res.result === 'win' ? '胜利' : res.result === 'draw' ? '平局' : '失败';
    go('对战结果', () => {
      body.innerHTML = `
        <div class="po-result ${res.result}">
          <b>${label}</b>
          <p class="po-muted">${res.roundsPlayed} 回合　我方 ${res.meHp} : ${res.foeHp} 对手　积分 +${pts}（共 ${pvp.points}）</p>
          <p class="po-muted">战绩 ${pvp.wins}胜 ${pvp.draws}平 ${pvp.losses}负${res.result === 'draw' ? `　（${MAX_ROUND} 回合未分胜负）` : ''}</p>
        </div>
        ${resultRewardLine(res.result, pts, packs, special, dailyPack)}
        ${myMons && foe && foe.mons ? stageHTML(myMons, foe.mons, res.roundsPlayed + ' 回合') : ''}
        <div class="po-actions">
          <button type="button" class="po-btn" id="poAgain">再来一局</button>
          <button type="button" class="po-btn ghost" id="poBackEntry">返回</button>
        </div>`;
      if (res.result === 'lose') body.querySelectorAll('.mt-unit.me').forEach(u => u.classList.add('down'));
      if (res.result === 'win') body.querySelectorAll('.mt-unit.foe').forEach(u => u.classList.add('down'));
      if (special) pokeToast(`获得特殊卡包：${packNameOf(special)} ×1`, {duration: 2200});
      body.querySelector('#poAgain').addEventListener('click', startMatch);
      body.querySelector('#poBackEntry').addEventListener('click', () => popTo(1));
    }, {replace: true});
  }

  /* ---------------- 入口 ---------------- */
  function pokeToast(msg, {duration = 1700, animate = true} = {}){
    try {
      let t = document.getElementById('pokeToast2');
      if (!t){
        t = document.createElement('div');
        t.id = 'pokeToast2';
        t.className = 'notr';
        t.style.cssText = 'position:fixed;left:50%;bottom:96px;transform:translate(-50%,8px);z-index:90;padding:9px 16px;border-radius:12px;background:#221b25f2;border:1px solid #ffffff22;color:#fff;font:600 12px/1.4 "PingFang SC",system-ui;opacity:0;transition:.2s;pointer-events:none;white-space:nowrap';
        document.body.appendChild(t);
      }
      t.textContent = msg;
      t.style.transition = animate ? '.2s' : 'none';
      requestAnimationFrame(() => { t.style.opacity = '1'; t.style.transform = 'translate(-50%,0)'; });
      clearTimeout(t._t);
      t._t = setTimeout(() => { t.style.opacity = '0'; t.style.transform = 'translate(-50%,8px)'; }, duration);
    } catch (e){}
  }
  const rankUnlocked = () => lvOf() >= 2;
  function guard(check, hint, fn){
    return () => {
      if (!check()){ pokeToast(hint); return; }
      fn();
    };
  }
  const openBattle = guard(hasBattleTeam, TEAM_UNLOCK_HINT, () => go('对战', buildEntry));
  const openLineup = guard(hasBattleTeam, TEAM_UNLOCK_HINT, () => go('阵型', buildLineup));
  const openRank = guard(rankUnlocked, '2 级解锁排行榜', () => go('排行榜', buildRank));

  function installEntries(){
    if (!document.getElementById('pokeHomeIcons')){
      const host = document.querySelector('#homeView .level-row');
      if (host){
        const wrap = document.createElement('div');
        wrap.id = 'pokeHomeIcons';
        wrap.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;width:min(78%,300px);margin:8px auto 0';
        const mk = (id, title, svg, handler) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'po-icon-btn'; b.id = id; b.title = title; b.setAttribute('aria-label', title);
          b.innerHTML = svg;
          b.addEventListener('click', handler);
          wrap.appendChild(b);
        };
        mk('poRankBtn', '排行榜', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 20h10"/><path d="M12 16v4"/><path d="M8 4h8v5a4 4 0 0 1-8 0V4Z"/><path d="M16 5h2.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8 5H5.5a2.5 2.5 0 0 0 0 5H8"/></svg>', openRank);
        mk('poLineupBtn', '阵型', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6l-7-3Z"/><circle cx="12" cy="11" r="2.4"/></svg>', openLineup);
        host.insertAdjacentElement('afterend', wrap);
      }
    }
    const trophy = document.getElementById('trophyButton');
    if (trophy){ trophy.style.display = 'none'; trophy.setAttribute('aria-hidden', 'true'); }
    const dock = document.querySelector('.home-entries');
    if (dock && !document.getElementById('battleButton')){
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'entry'; b.id = 'battleButton';
      b.innerHTML = '<span class="entry-icon" style="display:grid;place-items:center"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20 10 14"/><path d="M14 10l6-6"/><path d="M4 4l6 6"/><path d="M14 14l6 6"/></svg></span><span>对战</span>';
      b.addEventListener('click', openBattle);
      dock.appendChild(b);
    }
    refreshLocks();
  }
  function refreshLocks(){
    const locked = !hasBattleTeam();
    ['poLineupBtn', 'battleButton'].forEach(id => {
      document.getElementById(id)?.classList.toggle('locked', locked);
    });
    document.getElementById('poRankBtn')?.classList.toggle('locked', !rankUnlocked());
  }
  setInterval(refreshLocks, 1500);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installEntries);
  else setTimeout(installEntries, 60);
  setTimeout(installEntries, 700);

  window.__pokeBattle = {
    open: openBattle,
    openRank,
    openLineup,
    startMatch, simulate, ensureLineup, hpFor, effectiveness, validateName,
    pvp: () => pvp,
    setLineup(keys){ const n = emptyLineup(); (keys || []).slice(0, TEAM_SIZE).forEach((k, i) => n[i] = k || ''); pvp.lineup = n; savePvp(); paint(); },
    setName(name){ const r = validateName(name); if (r.ok){ pvp.name = r.name; savePvp(); } return r; },
    card: cardOf,
    back
  };
})();
