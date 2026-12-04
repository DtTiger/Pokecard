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
  const TEAM_BST_LIMIT = 1800;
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
  const T_LUNGE = 350, T_GAP = 290;
  const PROTECTION_LEVEL_CUTOFF = 50;
  const LEVEL_GAP_LIMIT = 50;
  const PROTECTION_SCALE = 1000;
  const PROTECTION_PER_LEVEL = 4;
  function levelProtection(attackerLevel, defenderLevel){
    if (defenderLevel >= PROTECTION_LEVEL_CUTOFF) return 0;
    const gap = Math.max(0, Math.min(LEVEL_GAP_LIMIT, attackerLevel - defenderLevel));
    return gap * PROTECTION_PER_LEVEL;
  }
  const DEFENSE_PIVOT = 200;
  const defenseMultiplier = defense => DEFENSE_PIVOT / (DEFENSE_PIVOT + Math.max(0, defense));
  const percent = ratio => `${Math.round(ratio * 1000) / 10}%`;
  const defensePercent = defense => percent(1 - defenseMultiplier(defense));
  const protectionPercent = protection => percent(protection / PROTECTION_SCALE);
  const REDUCE = (() => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e){ return false; } })();
  const BOT_NAMES = ['小林', '阿彻', '红莲', '青岚', '沙罗', '白露', '苍真', '小满', '游星', '千夜', '疾风', '月见', '铁心', '远野', '霜见', '长风'];

  /* ---------------- 属性克制（原作相克表） ---------------- */
  const TYPE_CN = {normal:'一般',fire:'火',water:'水',electric:'电',grass:'草',ice:'冰',fighting:'格斗',
    poison:'毒',ground:'地面',flying:'飞行',psychic:'超能力',bug:'虫',rock:'岩石',ghost:'幽灵',
    dragon:'龙',dark:'恶',steel:'钢',fairy:'妖精', ...S.TYPE_CN};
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
  const typeMultiplier = (type, defenders) => defenders.reduce((m, d) => m * chartOf(type, d), 1);
  const effectiveness = (atkTypes, defTypes) => atkTypes.length
    ? Math.max(...atkTypes.map(type => typeMultiplier(type, defTypes))) : 1;
  const effLabel = m => m === 0 ? '无效' : m >= 2 ? '效果绝佳' : m <= .5 ? '效果不好' : '';
  const effClass = m => m === 0 ? 'x0' : m >= 2 ? 'x2' : m <= .5 ? 'x05' : '';

  /* ---------------- 存档 ---------------- */
  const emptyLineup = () => Array(TEAM_SIZE).fill('');
  const slotKeys = list => emptyLineup().map((_, i) => Array.isArray(list) && typeof list[i] === 'string' ? list[i] : '');
  const LINEUP_PRESETS = 3;
  const normalizeLineup = (raw, index) => ({
    lineup: slotKeys(raw?.lineup), skills: slotKeys(raw?.skills), items: slotKeys(raw?.items),
    lineupInitialized: index !== 0 || raw?.lineupInitialized === true
  });
  const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  function loadPvp(){
    let raw = {};
    try { raw = JSON.parse(localStorage.getItem(PVP_KEY) || '{}') || {}; } catch (e){ raw = {}; }
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
      name: typeof raw.name === 'string' ? raw.name : '',
      nicknamePending: raw.nicknamePending === true,
      points: Number(raw.points) || 0,
      wins: Number(raw.wins) || 0,
      draws: Number(raw.draws) || 0,
      losses: Number(raw.losses) || 0,
      activePreset: Number.isInteger(raw.activePreset) && raw.activePreset >= 0 && raw.activePreset < LINEUP_PRESETS
        ? raw.activePreset : 0,
      presets: Array.from({length: LINEUP_PRESETS}, (_, index) =>
        normalizeLineup(raw.presets?.[index] || (index === 0 ? raw : null), index)),
      board: Array.isArray(raw.board) ? raw.board.slice(0, 50) : [],
      history: Array.isArray(raw.history) ? raw.history.slice(-20) : [],
      daily: raw.daily && typeof raw.daily === 'object'
        ? {day: String(raw.daily.day || ''), battles: Number(raw.daily.battles) || 0, masters: Number(raw.daily.masters) || 0}
        : {day: '', battles: 0, masters: 0}
    };
  }
  const pvp = loadPvp();
  const activeLineup = () => pvp.presets[pvp.activePreset];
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

  /*__NICKNAME_POLICY__*/
  function displayName(raw){
    if (isResetName(raw)) return raw;
    const result = validateName(raw);
    return result.ok ? result.name : '训练家';
  }
  const nameOf = () => displayName(pvp.name);
  function acceptServerName(message, submitted){
    if (message.id !== pvp.id || pvp.name !== submitted) return;
    const reset = message.nameReset === true && isResetName(message.name);
    if (!reset && !validateName(message.name).ok) return;
    const changed = message.name !== pvp.name;
    const pending = pvp.nicknamePending;
    if (!changed && !pending) return;
    pvp.name = message.name;
    pvp.nicknamePending = false;
    savePvp();
    const label = body?.querySelector('#poTrainerName');
    if (label) label.textContent = nameOf();
    if (stack.at(-1)?.build === buildRank) paint();
    if (changed && reset) pokeToast('昵称已重置，请设置合规昵称');
    else if (changed && message.nameAllocated) pokeToast(`服务端已分配昵称 ${pvp.name}`);
    else if (pending) pokeToast('名称已保存');
  }

  /* ---------------- 卡 → 战斗数据 ---------------- */
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  }[ch]));
  const versions = () => S.CARD_VERS || S.VERS || window.__POKE_PATCH__?.vers || [];
  const keyId = key => typeof key === 'string' && /^\d{1,6}:\d{1,6}$/.test(key) ? Number(key.split(':')[0]) : 0;
  const isSpecialKey = key => keyId(key) >= 10001 && keyId(key) <= 29999
    && (typeof S.isSpecialKey !== 'function' || S.isSpecialKey(key));
  const isMonKey = key => isSpecialKey(key) || (keyId(key) >= 1 && keyId(key) <= 1025
    && (typeof S.isMonKey !== 'function' || S.isMonKey(key)));
  const isMoveKey = key => keyId(key) >= 30000 && keyId(key) <= 39999
    && (typeof S.isMoveKey !== 'function' || S.isMoveKey(key));
  const isItemKey = key => keyId(key) >= 40000 && keyId(key) <= 49999
    && (typeof S.isItemKey !== 'function' || S.isItemKey(key));
  const moveInfo = key => isMoveKey(key) && typeof S.moveInfo === 'function' ? S.moveInfo(key) || null : null;
  const itemInfo = key => isItemKey(key) && typeof S.itemInfo === 'function' ? S.itemInfo(key) || null : null;
  const isDiamond = c => c.isDiamond === true;
  const defaultArt = c => `art/default/${Number(c.baseId || c.id)}.webp`;
  const specialArt = c => `art/special/${Number(c.id)}.webp`;
  function artOf(c){
    const path = typeof S.artPath === 'function' ? S.artPath(c) : '';
    return esc(path || (c.formType ? specialArt(c) : defaultArt(c)));
  }
  function fb(c){
    return `this.onerror=null;this.src='${defaultArt(c)}'`;
  }
  function cardOf(key, level, skillKey = '', itemKey = '', evolutionKey){
    if (!isMonKey(key) || typeof S.info !== 'function') return null;
    const m = S.info(key, level);
    if (!m || Number(m.id) !== keyId(key) || !Array.isArray(m.stats) || !Array.isArray(m.types)) return null;
    const skill = moveInfo(skillKey), item = itemInfo(itemKey);
    let evolution = null;
    if (item?.effectType === 'battleEvolution' && !m.isDiamond){
      const eligible = form => form?.isDiamond && form.baseId === m.id && ['mega','gmax'].includes(form.formType);
      const candidates = evolutionKey === undefined
        ? save.keys.filter(k => {
          const form = S.SPECIAL_BY_ID.get(keyId(k));
          return form?.baseId === m.id && ['mega','gmax'].includes(form.formType);
        }).sort((a,b) => S.SPECIAL_BY_ID.get(keyId(b)).bst - S.SPECIAL_BY_ID.get(keyId(a)).bst || keyId(a)-keyId(b) || a.localeCompare(b))
        : [evolutionKey];
      const formKey = candidates[0];
      if (formKey && isMonKey(formKey)){
        const form = S.info(formKey, m.enhancement);
        if (eligible(form)) evolution = {...form, key:formKey};
      }
    }
    return {...m, key, skillKey: isMoveKey(skillKey) ? skillKey : '', itemKey: isItemKey(itemKey) ? itemKey : '', skill, item, evolution};
  }

  const lvOf = () => (levelShown.lv || save.level.lv || 1);
  const teamHpBonus = mons => mons.reduce((sum, card) => sum + card.stats[0] - card.base[0], 0);
  /* 血量 = 上阵三只实际 HP 之和 × 等级倍率。150–300 级保持 3 倍，其后线性升到 4 倍。 */
  const HP_EARLY_LEVEL = 150, HP_LATE_LEVEL = 300;
  const teamHpStat = mons => mons.reduce((sum, card) => sum + (card.stats ? card.stats[0] : 0), 0);
  const hpScale = lv => {
    const level = Math.min(LV_MAX, Math.max(1, lv));
    if (level <= HP_EARLY_LEVEL) return 1 + 2 * level / HP_EARLY_LEVEL;
    return 3 + Math.max(0, level - HP_LATE_LEVEL) / (LV_MAX - HP_LATE_LEVEL);
  };
  const hpFor = (lv, mons = []) => Math.max(1, Math.round(teamHpStat(mons) * hpScale(lv)));
  const nameplate = (c, name = c.name) => `<span class="poke-nameplate"><span class="poke-name">${esc(name)}</span>${enhancementBadge(c.enhancement)}</span>`;
  const natNote = c => c.up < 0 ? '无修正' : `${STAT_CN[c.up]} +10%　${STAT_CN[c.down]} -10%`;
  const atkOf = c => Math.max(c.stats[1], c.stats[3]);
  const isPhysical = c => c.stats[1] >= c.stats[3];
  const typeName = type => TYPE_CN[type] || type || '';
  const typeCN = c => c.types.map(typeName).join('/');
  /* 注意：不要把 typeTag 直接丢给 Array.map —— map 会把下标当第二个参数传进来，
     属性标签就会变成 0 / 1。一律用 (t => typeTag(t))。 */
  function typeTag(type, label = typeName(type)){
    const color = S.TYPE_COLOR?.[type];
    const style = /^#[\da-f]{3,8}$/i.test(color) ? ` style="--po-type-color:${color}"` : '';
    return `<span class="po-tag po-type"${style}>${esc(label)}</span>`;
  }

  /* ---------------- 样式 ---------------- */
  try {
    const st = document.createElement('style');
    st.textContent = `
    #pokeOverlay{--pp:#fffdf8;--pink:var(--ink);--pmut:#67596e;--pline:var(--faint);--pgold:var(--bronze);
      position:fixed;inset:0;z-index:80;display:flex;flex-direction:column;background:var(--desk-surface);background-attachment:fixed;color:var(--pink);
      font-family:var(--sans);overflow:auto;overscroll-behavior:contain}
    #pokeOverlay[hidden]{display:none!important}
    .po-bar{position:sticky;top:0;z-index:9;min-height:56px;flex:none;display:flex;align-items:center;gap:10px;padding:0 16px;
      width:100%;max-width:520px;margin:0 auto;background:#faf8f2;border-bottom:1px solid var(--pline)}
    .po-bar h2{margin:0;font-size:22px;font-weight:800;letter-spacing:.06em;flex:1;min-width:0}
    .po-bar button{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:34px;min-width:34px;padding:0 8px;
      border-radius:17px;border:1px solid var(--pline);background:#fff;font-size:12px;font-weight:750;color:inherit}
    .po-bar button svg{width:16px;height:16px}
    .po-body{flex:1;padding:12px 16px max(20px,env(safe-area-inset-bottom));max-width:520px;width:100%;margin:0 auto}
    .po-card{background:var(--pp);border:1px solid var(--pline);border-radius:14px;padding:12px}
    .po-row{display:flex;align-items:center;gap:8px}
    .po-muted{color:var(--pmut);font-size:11.5px;letter-spacing:.03em}
    .po-tag{font-size:10px;font-weight:800;letter-spacing:.06em;padding:2px 7px;border-radius:8px;background:#221b2510;color:#5c5566}
    .po-btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;height:50px;border-radius:25px;font-size:14px;
      font-weight:800;letter-spacing:.12em;color:#241a06;background:linear-gradient(120deg,#d8a95a,#f6e6bd 46%,#dcbd84 72%,#b8873f);
      box-shadow:0 12px 24px -16px #b8873f}
    .po-btn.ghost{color:#221b25;background:#ffffffb8;border:1px solid var(--pline);box-shadow:none}
    .po-btn[disabled]{opacity:.45;filter:saturate(.5)}
    .po-lineup-presets{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:0 0 8px}
    .po-lineup-presets button{min-height:36px;padding:5px 3px;font-size:12px}
    .po-lineup-presets button[aria-pressed="true"]{background:linear-gradient(180deg,#292039,#4c3b5f);border-color:#715c43;color:#fff2c9}
    .po-lineup-presets button:focus-visible{outline:2px solid #77508e;outline-offset:2px}
    .po-team-summary{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:13px;padding:11px 13px}
    .po-team-summary b{font-size:13.5px;color:#221b25}
    .po-bst-pill{display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:10px;background:#221b250e;font-size:11.5px;font-weight:800;font-variant-numeric:tabular-nums;color:#5c4525}
    .po-bst-pill.over{background:#fde8e6;color:#c0392b}
    .po-bst-bar{height:5px;border-radius:3px;background:#221b2514;overflow:hidden;margin-top:7px}
    .po-bst-bar i{display:block;height:100%;border-radius:3px;background:linear-gradient(90deg,#c5923d,#ebd088);transition:width .25s ease}
    .po-bst-bar.over i{background:linear-gradient(90deg,#c0392b,#eb7b6c)}
    .po-lineup-card{position:relative;display:grid;grid-template-columns:minmax(0,1fr) minmax(98px,31%);gap:10px;padding:12px 11px}
    .po-lineup-card.is-dia{border-color:#78c8f599;background:linear-gradient(150deg,#fbfeff,#f1f7ff 48%,#f6f0ff);
      box-shadow:0 12px 24px -18px #3f8fe099,inset 0 1px 0 #fff}
    .po-slot-badge{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:6px;
      background:#221b25;color:#f6e6bd;font-size:10px;font-weight:900;flex:none;font-variant-numeric:tabular-nums}
    .po-slot-empty{min-height:82px;justify-content:center;border:1.5px dashed #b8873f66;background:#fffdf8a0;font-weight:800;color:#7a5b28;cursor:pointer}
    .po-slot-empty:hover{background:#fff8e6;border-color:#b8873faa}
    .po-lineup-main{min-width:0}
    .po-lineup-head{display:flex;align-items:center;gap:9px}
    .po-lineup-main img{width:60px;height:60px;object-fit:contain;flex:none;border-radius:11px;padding:3px;box-sizing:border-box;
      background:radial-gradient(circle at 50% 42%,#fff,#efe6d5 85%);border:1px solid #221b2512}
    .po-lineup-card.is-dia .po-lineup-main img{background:radial-gradient(circle at 50% 40%,#fff,#dff2ff 82%);border-color:#6ec3f580}
    .po-lineup-main .po-row{flex-wrap:wrap;gap:4px}
    .po-lineup-name{font-size:14px;font-weight:900;letter-spacing:.02em;color:#1d1522}
    .po-tag.dia{background:linear-gradient(120deg,#dff4ff,#efe4ff);color:#205b99;border:1px solid #80c9f588}
    .po-unit-actions{display:flex;gap:6px;margin-top:8px}
    .po-equip-slots{display:grid;grid-template-rows:1fr 1fr;gap:7px}
    .po-equip-slot,.po-mini-btn{border:1px solid var(--pline);border-radius:10px;background:#fffdf8;color:inherit;cursor:pointer;transition:transform .14s ease,border-color .14s ease,background .14s ease}
    .po-equip-slot{display:flex;flex-direction:column;justify-content:center;align-items:flex-start;gap:3px;padding:7px 8px;text-align:left;min-width:0}
    .po-equip-slot.empty{border-style:dashed;border-color:#221b2530;background:#ffffff78;align-items:center;color:#7d7282}
    .po-equip-slot.skill.filled{border-color:#5b84d955;background:linear-gradient(155deg,#f8fbff,#eef4ff)}
    .po-equip-slot.item.filled{border-color:#c8933b66;background:linear-gradient(155deg,#fffdf6,#fbf1dc)}
    .po-equip-slot:active,.po-mini-btn:active{transform:scale(.97)}
    .po-equip-slot img,.po-item-icon{width:22px;height:22px;object-fit:contain;flex:none}
    .po-equip-slot strong{font-size:11.5px;line-height:1.25;overflow-wrap:anywhere}
    .po-equip-slot small{overflow-wrap:anywhere;color:var(--pmut);font-size:10px;line-height:1.3}
    .po-equip-label{font-size:9px;font-weight:900;letter-spacing:.08em;padding:1px 5px;border-radius:5px;background:#221b250e;color:#5c5566}
    .po-equip-slot.skill.filled .po-equip-label{background:#4874d11a;color:#2c54a8}
    .po-equip-slot.item.filled .po-equip-label{background:#b8873f1f;color:#8a5a12}
    .po-equip-effect{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
    .po-mini-btn{min-height:28px;padding:3px 9px;font-size:11px;font-weight:700}
    .po-type{box-shadow:inset 0 -2px var(--po-type-color,transparent)}
    .po-pick-filters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 8px}
    .po-line:disabled{opacity:.48}
    .po-lineup-card .po-combat{margin-top:7px}
    #poNameEditor[hidden]{display:none}
    .po-name-rule{margin:6px 0 0;font-size:11px;line-height:1.6;color:#7d7282}
    .po-name-rule b{color:#b3541e;font-weight:800}
    @media(max-width:390px){.po-lineup-card .po-stats{grid-template-columns:minmax(0,1fr)}}

    /* ---------- 对战首页 ---------- */
    .po-trainer-card{margin-bottom:10px;background:var(--paper-tex,none),var(--pp)}
    .po-team-sheet{margin-top:10px}
    .po-team-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:7px}
    .po-team-head h3{margin:0;font-size:14px;font-weight:850}
    .po-entry-actions{margin-top:12px}
    .po-entry-actions .po-btn:not(.ghost){color:#fff2d0;background:linear-gradient(180deg,#3c304e,#231a31);
      box-shadow:inset 0 0 0 1px #d9b97a82,0 8px 14px -10px #271c388c}
    .po-trainer-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
    .po-trainer-id{display:flex;align-items:center;gap:6px;min-width:0}
    .po-trainer-name{font-size:17px;font-weight:900;letter-spacing:.02em;color:#1d1424}
    .po-lv-badge{display:inline-flex;align-items:center;padding:2px 8px;border-radius:9px;
      background:linear-gradient(120deg,#2e2336,#483754);color:#f9e4ab;font-size:11.5px;font-weight:900;font-variant-numeric:tabular-nums}
    .po-edit-btn{width:28px;height:28px;padding:0;display:grid;place-items:center;border-radius:8px;font-size:13px;
      background:#ffffffd0;border-color:#c0934866;color:#7a5314}
    .po-kpi-strip{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px}
    .po-kpi{display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:9px;font-size:11px;font-weight:700;
      background:#ffffffcc;border:1px solid #221b2514;color:#5c5566;font-variant-numeric:tabular-nums}
    .po-kpi b{color:#1d1424;font-weight:900}
    .po-kpi.gold{background:linear-gradient(120deg,#fff6df,#fce9bc);border-color:#d8a34970;color:#7c4d0e}
    .po-kpi.gold b{color:#8a4300}
    .po-hp-summary{display:flex;align-items:baseline;justify-content:space-between;gap:4px 8px;flex-wrap:wrap;margin-top:9px;
      padding-top:8px;border-top:1px solid var(--pline)}
    .po-hp-big{font-size:15px;font-weight:900;color:#1d6e41;font-variant-numeric:tabular-nums;letter-spacing:.02em}
    .po-hp-big small{font-size:11px;font-weight:700;color:#5c5566;margin-right:4px}
    .po-hp-meta{font-size:10.5px;color:#706578;font-variant-numeric:tabular-nums}
    .po-combat{display:flex;flex-wrap:wrap;gap:2px 8px;color:#5c5566;font-size:11px;line-height:1.45}
    .po-combat span{white-space:nowrap}
    .po-combat strong{color:var(--pink);font-weight:800;font-variant-numeric:tabular-nums}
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
    .po-mons{display:flex;flex-direction:column}
    .po-mon{display:grid;grid-template-columns:46px 1fr;gap:3px 10px;align-items:center;padding:7px 9px;border-radius:11px;
      padding-inline:0;background:transparent}
    .po-mon + .po-mon{border-top:1px solid var(--pline);border-radius:0}
    .po-mon.is-dia .po-nm b{color:#3b346b}
    .po-mon img{width:46px;height:46px;object-fit:contain;grid-row:span 2;border-radius:9px;padding:2px;box-sizing:border-box;
      background:radial-gradient(circle at 50% 42%,#fff,#efe7d7 86%)}
    .po-mon .po-nm{display:flex;align-items:center;gap:5px;min-width:0;flex-wrap:wrap}
    .po-mon .po-nm b{font-size:13px;font-weight:900;color:#1d1522;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .po-mon .po-nm .nat{flex:none;font-size:9.5px;font-weight:800;padding:1px 6px;border-radius:6px;background:#221b2510;color:#5c5566}
    .po-mon .po-num{grid-column:2;display:flex;flex-wrap:wrap;align-items:center;gap:4px 7px;font-size:11px;color:#52485c;font-variant-numeric:tabular-nums}
    .po-mon .po-num u{text-decoration:none;color:#c0392b;font-weight:800}
    .po-mon .po-num s{text-decoration:none;color:#2f6fa8;font-weight:700}
    .po-mon .po-eq-mini{display:inline-flex;align-items:center;gap:3px;font-size:9.5px;font-weight:800;padding:1px 6px;border-radius:6px;
      background:#4874d115;color:#2c54a8}
    .po-mon .po-eq-mini.item{background:#b8873f1c;color:#8a5a12}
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
      border-radius:14px;background:var(--pp);border:1px solid var(--pline)}
    .mt-who{display:flex;align-items:baseline;gap:5px;font-size:12px;font-weight:900;margin-bottom:5px;color:#1d1522}
    .mt-who small{font-size:9.5px;color:#7a5b28;font-weight:800;padding:0 5px;border-radius:6px;background:#221b250c}
    .mt-who.r{justify-content:flex-end}
    .mt-hp{height:10px;border-radius:5px;background:#221b2518;overflow:hidden;position:relative;box-shadow:inset 0 1px 2px #00000018}
    .mt-hp .mt-hp-lag{position:absolute;inset:0;width:100%;border-radius:5px;transform-origin:left center;
      background:linear-gradient(90deg,#f5d68e,#fff1c9);transition:transform .62s cubic-bezier(.2,.8,.2,1) .14s;will-change:transform}
    .mt-hp i{position:relative;z-index:1;display:block;height:100%;width:100%;border-radius:5px;transform-origin:left center;
      transition:transform .26s cubic-bezier(.25,.9,.3,1);will-change:transform;
      background:linear-gradient(90deg,#2fa05f,#7ad89f)}
    .mt-hp.foe i{background:linear-gradient(90deg,#c0392b,#ef8474)}
    .mt-hp.foe .mt-hp-lag{background:linear-gradient(90deg,#f8c2a8,#ffe5d8)}
    .mt-hp.shake{animation:mt-hpshake .3s ease}
    @keyframes mt-hpshake{0%,100%{transform:translateX(0)}25%{transform:translateX(-4px)}60%{transform:translateX(4px)}85%{transform:translateX(-2px)}}
    .mt-num{font-size:10px;font-weight:800;color:#4f4558;margin-top:3px;font-variant-numeric:tabular-nums;display:flex;gap:4px;
      white-space:nowrap;overflow:hidden}
    .mt-num.r{justify-content:flex-end}
    .mt-vsbadge{font-size:11px;font-weight:900;color:#8a5a12;letter-spacing:.1em;padding:3px 7px;border-radius:9px;
      background:linear-gradient(145deg,#fff6df,#f3dca6);border:1px solid #d5a64e66}

    .mt-stage{position:relative;margin-top:10px;padding:28px 10px 14px;border-radius:16px;overflow:hidden;
      border:1px solid #b9934c48;display:flex;flex-direction:column;gap:8px;justify-content:center;
      background:var(--paper-tex,none),linear-gradient(180deg,#eee6ef 0%,#f5f0e6 48%,#ebe7dc 100%)}
    .mt-stage.quake{animation:mt-quake .26s ease}
    @keyframes mt-quake{0%,100%{transform:translate3d(0,0,0)}25%{transform:translate3d(-3px,2px,0)}60%{transform:translate3d(3px,-2px,0)}}
    .mt-row{position:relative;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
    .mt-unit{position:relative;display:flex;flex-direction:column;align-items:center;gap:2px;padding:7px 4px 6px;
      border-radius:12px;background:#fffdf8e8;border:1px solid #221b251a;box-shadow:0 8px 16px -14px #000;
      transition:box-shadow .18s,opacity .32s,filter .32s;will-change:transform;min-width:0}
    .mt-unit.is-dia{border-color:#6bc0f2aa;background:linear-gradient(155deg,#fbfeff,#eef6ff 60%,#f5efff)}
    .mt-unit .mt-art{position:relative;width:48px;height:48px;display:grid;place-items:center;border-radius:10px;
      background:radial-gradient(circle at 50% 38%,#ffffff,#efe7d6 80%)}
    .mt-unit.is-dia .mt-art{background:radial-gradient(circle at 50% 38%,#fff,#dcf1ff 84%)}
    .mt-unit img{width:44px;height:44px;object-fit:contain}
    .mt-unit b{max-width:100%;font-size:10.5px;font-weight:900;line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .mt-unit .mt-sub{max-width:100%;display:flex;gap:3px;align-items:center;justify-content:center;
      font-size:8.5px;color:var(--pmut);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden}
    .mt-unit .mt-eq-dots{display:flex;gap:3px;margin-top:1px}
    .mt-unit .mt-eq-dot{font-size:7.5px;font-weight:900;padding:0 4px;border-radius:4px;line-height:13px;background:#4874d118;color:#2c54a8}
    .mt-unit .mt-eq-dot.it{background:#b8873f20;color:#8a5a12}
    .mt-unit .nat{flex:none;font-size:7.6px;font-weight:800;padding:0 3px;border-radius:4px;background:#221b250f;color:#5c5566}
    .mt-unit .ord{position:absolute;left:3px;top:3px;width:16px;height:16px;border-radius:8px;background:#221b25;color:#f6e6bd;
      font-size:9px;font-weight:900;line-height:16px;text-align:center;opacity:0;transform:scale(.4);
      transition:transform .16s,opacity .16s;z-index:2}
    .mt-unit .ord.on{opacity:1;transform:scale(1)}
    .mt-unit.turn{box-shadow:0 0 0 2px var(--fx-color,#dcbd84),0 10px 20px -12px var(--fx-color,#b8873f);z-index:4}
    .mt-unit[data-shield-type]{box-shadow:0 0 0 2px #6688b8}
    .mt-unit[data-shield-type="item"]{box-shadow:0 0 0 2px #d89b38}
    .mt-unit[data-shield-type="immune"]{box-shadow:0 0 0 2px #8b76a8}
    .mt-unit.hit{animation:mt-hit .32s ease}
    .mt-unit.hit-heavy{animation:mt-hit-heavy .38s ease}
    .mt-unit.dodge{animation:mt-dodge .36s cubic-bezier(.25,.9,.3,1)}
    .mt-unit.lunge-u{animation:mt-lunge-u .44s cubic-bezier(.25,.92,.3,1)}
    .mt-unit.lunge-d{animation:mt-lunge-d .44s cubic-bezier(.25,.92,.3,1)}
    .mt-unit.down{filter:grayscale(1) brightness(.95);opacity:.4}
    @keyframes mt-lunge-u{0%{transform:translate3d(0,0,0)}18%{transform:translate3d(0,5px,0) scale(.96)}42%{transform:translate3d(0,-20px,0) scale(1.07)}100%{transform:translate3d(0,0,0)}}
    @keyframes mt-lunge-d{0%{transform:translate3d(0,0,0)}18%{transform:translate3d(0,-5px,0) scale(.96)}42%{transform:translate3d(0,20px,0) scale(1.07)}100%{transform:translate3d(0,0,0)}}
    @keyframes mt-hit{0%,100%{transform:translate3d(0,0,0)}22%{transform:translate3d(6px,0,0)}52%{transform:translate3d(-5px,0,0)}78%{transform:translate3d(3px,0,0)}}
    @keyframes mt-hit-heavy{0%,100%{transform:translate3d(0,0,0)}18%{transform:translate3d(-8px,2px,0) scale(.95)}44%{transform:translate3d(7px,-2px,0) scale(1.03)}72%{transform:translate3d(-4px,1px,0)}}
    @keyframes mt-dodge{0%,100%{transform:translate3d(0,0,0);opacity:1}35%{transform:translate3d(14px,-3px,0);opacity:.72}70%{transform:translate3d(6px,0,0);opacity:.9}}
    .mt-mid{display:flex;align-items:center;gap:8px;color:#9b6c22;font-size:9.5px;font-weight:900;letter-spacing:.22em;padding:0 2px}
    .mt-mid:before,.mt-mid:after{content:"";height:1px;flex:1;background:linear-gradient(90deg,transparent,#a7772f44,transparent)}
    .mt-banner{position:absolute;left:50%;top:6px;transform:translate(-50%,-16px);padding:3px 14px;border-radius:12px;
      background:#221b25f0;color:#f6e6bd;font-size:10px;font-weight:800;letter-spacing:.16em;opacity:0;
      transition:transform .22s,opacity .22s;z-index:8;white-space:nowrap}
    .mt-banner.show{opacity:1;transform:translate(-50%,0)}
    .mt-dmg{position:absolute;z-index:9;font-weight:900;font-size:15px;letter-spacing:.02em;white-space:nowrap;
      text-shadow:0 1px 0 #ffffffdd,0 3px 8px #00000033;animation:mt-float .92s ease forwards;pointer-events:none;will-change:transform,opacity}
    .mt-dmg.super{font-size:18px;letter-spacing:.03em;text-shadow:0 1px 0 #fff,0 0 10px #f6b93b99}
    .mt-dmg.resist{font-size:13px;opacity:.92}
    .mt-dmg.heal{font-size:14px;text-shadow:0 1px 0 #fff,0 0 8px #2f9e6355}
    .mt-dmg.pill{font-size:10.5px;font-weight:800;padding:2px 7px;border-radius:8px;background:#221b25e6;color:#f9e6ba;
      text-shadow:none;box-shadow:0 4px 10px -4px #00000066;animation:mt-pill .92s ease forwards}
    .mt-dmg.pill.shield{background:#29466ee8;color:#dcecff}
    .mt-dmg.pill.item{background:#7d4e10eb;color:#fff2cc}
    .mt-dmg.pill.immune{background:#4f3d6be8;color:#efe5ff}
    @keyframes mt-float{0%{opacity:0;transform:translate3d(-50%,8px,0) scale(.78)}
      20%{opacity:1;transform:translate3d(-50%,-4px,0) scale(1.14)}
      70%{opacity:1;transform:translate3d(-50%,-17px,0) scale(1)}
      100%{opacity:0;transform:translate3d(-50%,-32px,0) scale(.96)}}
    @keyframes mt-pill{0%{opacity:0;transform:translate3d(-50%,6px,0) scale(.88)}
      18%{opacity:1;transform:translate3d(-50%,-2px,0) scale(1)}
      76%{opacity:1;transform:translate3d(-50%,-10px,0) scale(1)}
      100%{opacity:0;transform:translate3d(-50%,-20px,0) scale(.96)}}
    .mt-flash{position:absolute;inset:0;border-radius:12px;pointer-events:none;opacity:0;will-change:opacity;
      background:radial-gradient(circle at 50% 48%,#fff 0%,var(--fx-color,#fff) 44%,transparent 76%)}
    .mt-flash.on{animation:mt-flash .3s ease forwards}
    .mt-flash.heavy.on{animation:mt-flash-heavy .38s ease forwards}
    @keyframes mt-flash{0%{opacity:.88}100%{opacity:0}}
    @keyframes mt-flash-heavy{0%{opacity:1}35%{opacity:.45}60%{opacity:.85}100%{opacity:0}}
    .mt-slash{position:absolute;left:50%;top:44%;width:72%;height:4px;border-radius:4px;pointer-events:none;z-index:5;
      background:linear-gradient(90deg,transparent,#fff 30%,var(--fx-color,#f0932b) 70%,transparent);
      opacity:0;transform:translate3d(-50%,-50%,0) rotate(-32deg) scaleX(.2);will-change:transform,opacity;
      animation:mt-slash .32s cubic-bezier(.2,.9,.3,1) forwards}
    .mt-ring{position:absolute;left:50%;top:44%;width:52px;height:52px;border-radius:50%;pointer-events:none;z-index:5;
      border:2.5px solid var(--fx-color,#f0932b);opacity:0;transform:translate3d(-50%,-50%,0) scale(.35);
      will-change:transform,opacity;animation:mt-ring .36s ease-out forwards}
    @keyframes mt-slash{0%{opacity:0;transform:translate3d(-50%,-50%,0) rotate(-32deg) scaleX(.2)}
      28%{opacity:.95;transform:translate3d(-50%,-50%,0) rotate(-32deg) scaleX(1.18)}
      100%{opacity:0;transform:translate3d(-50%,-50%,0) rotate(-32deg) scaleX(1.35)}}
    @keyframes mt-ring{0%{opacity:.9;transform:translate3d(-50%,-50%,0) scale(.35)}
      100%{opacity:0;transform:translate3d(-50%,-50%,0) scale(1.42)}}
    .mt-shield-fx{position:absolute;inset:-2px;border-radius:13px;pointer-events:none;z-index:6;opacity:0;
      border:2px solid #5a8ec9;background:radial-gradient(circle at 50% 42%,#a8d4ff55,transparent 72%);
      will-change:transform,opacity;animation:mt-shield .42s ease-out forwards}
    .mt-shield-fx.item{border-color:#d89b38;background:radial-gradient(circle at 50% 42%,#ffe59d66,transparent 72%)}
    .mt-shield-fx.immune{border-color:#8b76a8;background:radial-gradient(circle at 50% 42%,#d7c6f766,transparent 72%)}
    .mt-shield-fx.resist{border-color:#4b7db5;background:radial-gradient(circle at 50% 42%,#9bc8f755,transparent 72%)}
    @keyframes mt-shield{0%{opacity:0;transform:scale(.88)}30%{opacity:1;transform:scale(1.03)}100%{opacity:0;transform:scale(1.06)}}
    .mt-unit.hit-static{box-shadow:0 0 0 2px #c0392b70,0 6px 14px -12px #000}
    .mt-dmg.static{animation:none!important;opacity:1!important;transform:translate3d(-50%,0,0)!important}
    .mt-skip{margin-top:10px}
    @media(prefers-reduced-motion:reduce){
      .mt-hp i,.mt-hp .mt-hp-lag{transition:none}
      .mt-slash,.mt-ring,.mt-shield-fx,.mt-stage.quake,.mt-unit.lunge-u,.mt-unit.lunge-d,.mt-unit.hit,.mt-unit.hit-heavy,.mt-unit.dodge{animation:none!important}
    }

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

    /* ---------- 顶部「?」按钮与规则页 ---------- */
    .po-help{width:30px!important;height:30px;min-width:30px!important;padding:0!important;border-radius:50%!important;
      font-weight:900;font-size:13px;line-height:1;color:#5c5566!important}
    .po-help:active{transform:scale(.94)}
    .po-rules-card{padding:10px 4px 4px}
    .po-rules-table{display:grid;gap:6px;padding:0 8px 8px;border-bottom:1px solid #221b2514}
    .po-rules-table div{display:flex;align-items:baseline;justify-content:space-between;gap:10px;font-size:12px}
    .po-rules-table span{color:#7d7282;font-weight:700;letter-spacing:.08em;flex:none}
    .po-rules-table b{color:#221b25;font-weight:800;text-align:right}
    .po-rule-page{margin:10px 8px 0;padding:0;border:0;background:none}
    .po-rule-page p{margin:0 0 8px;font-size:12px;line-height:1.85;color:#4a4050}
    .po-rule-page p:last-child{margin-bottom:0}
    .po-rule-page b{color:#8a5a12;font-weight:800}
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
    overlay.innerHTML = `<div class="po-bar"><button type="button" data-close>${icon('back')}返回</button><h2></h2>
      <button type="button" class="po-help" id="poHelp" aria-label="规则说明" title="规则说明">${icon('help')}</button></div>`
      + '<div class="po-body"></div>';
    document.body.appendChild(overlay);
    body = overlay.querySelector('.po-body');
    titleEl = overlay.querySelector('.po-bar h2');
    overlay.querySelector('[data-close]').addEventListener('click', back);
    overlay.querySelector('#poHelp').addEventListener('click', () => {
      const top = stack[stack.length - 1];
      if (top && top.title === '规则说明'){ back(); return; }
      go('规则说明', buildRulesPage);
    });
    return overlay;
  }
  function paint(){
    const top = stack[stack.length - 1];
    if (top?.build !== buildRank) stopRankBoard();
    if (!top){                                     // 栈空 → 关闭，回到打开前的页面位置
      if (overlay) overlay.hidden = true;
      document.documentElement.style.overflow = '';
      cancelMatch(); clearTimeout(stepTimer);
      return;
    }
    ensureOverlay();
    overlay.hidden = false;
    document.documentElement.style.overflow = 'hidden';
    titleEl.textContent = top.title === '选择道具' ? tr(top.title) : top.title;
    body.innerHTML = '';
    top.build();
    overlay.scrollTop = top.scroll || 0;
  }
  document.addEventListener('langchange', () => {
    const top = stack.at(-1);
    if (top && (top.build === buildLineup || top.title === '选择道具')) paint();
  });
  function go(title, build, opts){
    const cur = stack[stack.length - 1];
    if (cur) cur.scroll = overlay?.scrollTop || 0;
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
  const lineupBst = (keys = activeLineup().lineup) => keys.reduce((n, key) => n + bstOfKey(key), 0);
  const lineupBstExcept = (exceptSlot) => activeLineup().lineup.reduce((n, key, i) => (i === exceptSlot ? n : n + bstOfKey(key)), 0);

  function ensureLineup(){
    const team = activeLineup();
    const owned = new Set(save.keys);
    const used = new Set();
    const next = team.lineup.map(k => {
      if (!owned.has(k) || used.has(k) || !cardOf(k)) return '';
      used.add(k);
      return k;
    });
    let initialized = team.lineupInitialized;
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
    const validated = (list, isKey, info) => slotKeys(list).map((key, i) =>
      next[i] && next[i] === team.lineup[i] && owned.has(key) && isKey(key)
        && (typeof info !== 'function' || info.call(S, key)) ? key : '');
    const skills = validated(team.skills, isMoveKey, S.moveInfo), items = validated(team.items, isItemKey, S.itemInfo);
    const changed = (list, before) => list.some((key, i) => key !== before?.[i]);
    if (initialized !== team.lineupInitialized || changed(next, team.lineup)
        || changed(skills, team.skills) || changed(items, team.items)){
      Object.assign(team, {lineup: next, lineupInitialized: initialized, skills, items});
      savePvp();
    }
    return next;
  }
  const slotCard = (key, i) => {
    const {skills, items} = activeLineup();
    return cardOf(key, undefined, skills[i], items[i]);
  };
  const lineupCards = () => ensureLineup().map(slotCard).filter(Boolean);
  const equipment = {
    skills: {label: '技能', info: moveInfo, owned: () => typeof S.ownedMoves === 'function' ? S.ownedMoves() : []},
    items: {label: '道具', info: itemInfo, owned: () => typeof S.ownedItems === 'function' ? S.ownedItems() : []}
  };

  function changeEquipment(kind, slot, key){
    if (!Number.isInteger(slot) || slot < 0 || slot >= TEAM_SIZE || !ensureLineup()[slot]) return false;
    const list = activeLineup()[kind];
    if (key !== '' && (!save.keys.includes(key) || !equipment[kind].info(key)
      || (list[slot] !== key && list.includes(key)))) return false;
    list[slot] = key;
    savePvp();
    return true;
  }

  const itemEffect = item => tr(item.description || '战斗中无效果。');
  const skillClass = skill => skill.damageClass === 'physical' ? '物理' : '特殊';
  function itemIcon(item){
    const path = item.iconPath || (/^[\w-]+$/.test(item.itemKey || item.key || '') && `art/items/${item.itemKey || item.key}.webp`);
    return path ? `<img class="po-item-icon" src="${esc(path)}" alt="" onerror="this.hidden=true">` : '';
  }

  function monRow(c){
    const mark = i => c.up === i ? `<u>${c.stats[i]}</u>` : c.down === i ? `<s>${c.stats[i]}</s>` : `${c.stats[i]}`;
    const eq = [
      c.skill ? `<span class="po-eq-mini">技·${esc(c.skill.name)}</span>` : '',
      c.item ? `<span class="po-eq-mini item">具·${esc(c.item.name)}</span>` : ''
    ].filter(Boolean).join('');
    return `<div class="po-mon${isDiamond(c) ? ' is-dia' : ''}">
      <img src="${artOf(c)}" alt="" onerror="${fb(c)}">
      <span class="po-nm"><b>${nameplate(c)}</b><span class="nat">${c.nature}</span>${c.types.map(t => typeTag(t)).join('')}</span>
      <span class="po-num"><span>HP <b>${c.stats[0]}</b> · 攻 ${mark(1)} · 特 ${mark(3)} · 速 ${mark(5)}</span>${eq}</span>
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
  const FORM_NAMES = {mega: 'Mega', gmax: '极巨化', ultra: '究极', variant: '其他特殊形态'};
  const versionName = c => c.ver?.name || versions()[c.vi]?.name || (typeof c.ver === 'string' ? c.ver : '');

  function monTile(c, i){
    if (!c) return `<button type="button" class="po-line po-slot-empty" data-slot="${i}">＋ 添加第 ${i + 1} 位出战宝可梦</button>`;
    const skill = c.skill, item = c.item, dia = isDiamond(c);
    const itemName = item ? tr(item.name) : '';
    const physical = skill ? skill.damageClass === 'physical' : isPhysical(c);
    return `<article class="po-card po-lineup-card${dia ? ' is-dia' : ''}" data-lineup-slot="${i}">
      <div class="po-lineup-main">
        <div class="po-lineup-head">
          <img src="${artOf(c)}" alt="" onerror="${fb(c)}">
          <div style="min-width:0;flex:1">
            <div class="po-row"><span class="po-slot-badge">${i + 1}</span><b class="po-lineup-name">${nameplate(c)}</b></div>
            <div class="po-row" style="margin-top:3px">
              ${dia ? `<span class="po-tag dia" title="钻石稀有度">DR${c.formType ? ` · ${esc(FORM_NAMES[c.formType] || c.formType)}` : ''}</span>` : ''}
              ${versionName(c) ? `<span class="po-tag">${esc(versionName(c))}</span>` : ''}${c.types.map(t => typeTag(t)).join('')}
            </div>
          </div>
        </div>
        <div class="po-muted" style="margin-top:6px">性格 <b>${esc(c.nature)}</b>　${natNote(c)} · 种族值 <b>${c.bst}</b></div>
        <div class="po-stats">${statBars(c)}</div>
        <div class="po-combat"><span>${physical ? '攻击' : '特攻'} <strong>${c.stats[physical ? 1 : 3]}</strong></span>
          <span>物理减伤 <strong>${defensePercent(c.stats[2])}</strong></span><span>特殊减伤 <strong>${defensePercent(c.stats[4])}</strong></span></div>
        <div class="po-unit-actions">
          <button type="button" class="po-mini-btn" data-slot="${i}">替换</button>
          <button type="button" class="po-mini-btn" data-remove="${i}" aria-label="移除第 ${i + 1} 位宝可梦">移除</button>
        </div>
      </div>
      <div class="po-equip-slots">
        <button type="button" class="po-equip-slot skill ${skill ? 'filled' : 'empty'}" data-skill-slot="${i}" aria-label="第 ${i + 1} 位技能槽${skill ? ` · ${esc(skill.name)}` : ''}">
          ${skill ? `<span class="po-equip-label">技能槽</span><strong>${esc(skill.name)}</strong><small>${typeTag(skill.type)} · 威力 ${esc(skill.power)}</small>` : '<strong>＋ 技能槽</strong><small>点击装备</small>'}
        </button>
        <button type="button" class="po-equip-slot item ${item ? 'filled' : 'empty'}" data-item-slot="${i}" aria-label="${esc(tr('道具槽'))} ${i + 1}${item ? ` · ${esc(itemName)}` : ''}">
          ${item ? `<span class="po-equip-label">${esc(tr('道具槽'))}</span><span class="po-row">${itemIcon(item)}<strong>${esc(itemName)}</strong></span>
            <small class="po-equip-effect" title="${esc(itemEffect(item))}">${esc(itemEffect(item))}</small>` : `<strong>${esc(tr('＋ 道具槽'))}</strong><small>${esc(tr('点击装备'))}</small>`}
        </button>
      </div>
    </article>`;
  }

  function lineupControls(){
    return `<div class="po-lineup-presets" role="group" aria-label="出战阵容">${pvp.presets.map((_, index) =>
      `<button type="button" class="po-mini-btn" data-lineup-preset="${index}" aria-pressed="${index === pvp.activePreset}">阵容 ${index + 1}</button>`
    ).join('')}</div>`;
  }
  function bindLineupControls(){
    body.querySelectorAll('[data-lineup-preset]').forEach(button => {
      button.addEventListener('click', () => {
        const index = Number(button.dataset.lineupPreset);
        if (index === pvp.activePreset) return;
        pvp.activePreset = index;
        savePvp();
        paint();
        body.querySelector('[data-lineup-preset][aria-pressed="true"]')?.focus({preventScroll:true});
      });
    });
  }

  function buildLineup(){
    const slots = ensureLineup().map(slotCard);
    const bst = lineupBst(), over = bst > TEAM_BST_LIMIT;
    const pct = Math.min(100, bst / TEAM_BST_LIMIT * 100);
    body.innerHTML = `${lineupControls()}<div class="po-card">
        <div class="po-team-summary" style="padding:0">
          <b>出战阵容 · 3 槽位配置</b>
          <span class="po-bst-pill${over ? ' over' : ''}">种族值 ${bst} / ${TEAM_BST_LIMIT}</span>
        </div>
        <div class="po-bst-bar${over ? ' over' : ''}"><i style="width:${pct}%"></i></div>
      </div>
      <div class="po-list">${slots.map(monTile).join('')}</div>`;
    bindLineupControls();
    body.querySelectorAll('[data-slot]').forEach(btn => btn.addEventListener('click', () => {
      go('选择宝可梦', () => buildPicker(Number(btn.dataset.slot)));
    }));
    body.querySelectorAll('[data-remove]').forEach(btn => btn.addEventListener('click', () => {
      const slot = Number(btn.dataset.remove);
      const team = activeLineup();
      team.lineup[slot] = team.skills[slot] = team.items[slot] = '';
      savePvp();
      paint();
    }));
    body.querySelectorAll('[data-skill-slot]').forEach(btn => btn.addEventListener('click', () => {
      go('选择技能', () => buildSkillPicker(Number(btn.dataset.skillSlot)));
    }));
    body.querySelectorAll('[data-item-slot]').forEach(btn => btn.addEventListener('click', () => {
      go('选择道具', () => buildItemPicker(Number(btn.dataset.itemSlot)));
    }));
  }

  /* 选卡列表排序：种族值 / 攻击·特攻 / 编号，各两向 */
  const PICKER_SORTS = [
    ['default', '默认（开包顺序）'],
    ['bst-desc', '种族值 高→低'], ['bst-asc', '种族值 低→高'],
    ['atk-desc', '攻击/特攻 高→低'], ['atk-asc', '攻击/特攻 低→高'],
    ['attack-desc', '攻击 高→低'], ['attack-asc', '攻击 低→高'],
    ['spa-desc', '特攻 高→低'], ['spa-asc', '特攻 低→高'],
    ['hp-desc', 'HP 高→低'], ['hp-asc', 'HP 低→高'],
    ['def-desc', '防御 高→低'], ['def-asc', '防御 低→高'],
    ['spd-desc', '特防 高→低'], ['spd-asc', '特防 低→高'],
    ['spe-desc', '速度 高→低'], ['spe-asc', '速度 低→高'],
    ['enhance-desc', '强化等级 高→低'], ['enhance-asc', '强化等级 低→高'],
    ['id-desc', '编号 大→小'], ['id-asc', '编号 小→大']
  ];
  let pickerSort = 'default';
  try {
    const saved = localStorage.getItem('poke-picker-sort');
    if (PICKER_SORTS.some(([id]) => id === saved)) pickerSort = saved;
  } catch (e){}
  const TYPE_OPTIONS = Object.keys(CHART).map(type => [type, typeName(type)]);
  const FORM_OPTIONS = [['regular', '常规宝可梦'], ['diamond', '钻石宝可梦'], ...Object.entries(FORM_NAMES)];
  const PAGE_SIZE = 100;

  function pickerSearch(id, label){
    return `<div class="po-search-line">
      <input id="${id}" data-picker-name type="search" aria-label="${label}" placeholder="${label}" autocomplete="off">
      <button type="button" id="${id === 'poPickName' ? 'poPickClear' : `${id}Clear`}" data-picker-clear>清除</button>
    </div>`;
  }
  function pickerSelect(id, label, options, all = true, selected = ''){
    const choices = all ? [['', '全部'], ...options] : options;
    return `<label class="po-sort-line notr"><span>${label}</span><select id="${id}">${choices.map(([value, text]) =>
      `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
  }
  const searchText = value => String(value ?? '').normalize('NFKC').trim().toLowerCase();
  const matchesName = (card, term) => searchText(card.name).includes(term) ||
    (/^\d+$/.test(term) && [card.id, card.baseId, card.cardId, keyId(card.key)].some(id => Number(id) === Number(term)));

  function wirePicker(results, row, pick){
    const list = body.querySelector('[data-picker-list]');
    const input = body.querySelector('[data-picker-name]');
    const more = body.querySelector('[data-picker-more]');
    const count = body.querySelector('[data-picker-count]');
    let shown = [], limit = 0;
    function append(){
      list.insertAdjacentHTML('beforeend', shown.slice(limit, limit + PAGE_SIZE).map(row).join(''));
      limit += PAGE_SIZE;
      more.hidden = limit >= shown.length;
    }
    function render(){
      shown = results(searchText(input.value));
      limit = 0;
      count.textContent = `共 ${shown.length} 张`;
      list.innerHTML = shown.length ? '' : '<p class="po-muted">没有匹配的卡。</p>';
      append();
    }
    input.addEventListener('input', ev => { if (!ev.isComposing) render(); });
    input.addEventListener('compositionend', render);
    body.querySelector('[data-picker-clear]').addEventListener('click', () => {
      input.value = '';
      input.focus();
      render();
    });
    body.querySelectorAll('.po-sort-line select').forEach(select => select.addEventListener('change', render));
    more.addEventListener('click', append);
    list.addEventListener('click', ev => {
      const btn = ev.target.closest('[data-pick]');
      if (btn && !btn.disabled) pick(btn.dataset.pick);
    });
    render();
  }
  const pickerResults = `<p class="po-muted" data-picker-count aria-live="polite"></p>
    <div class="po-list" data-picker-list></div>
    <button type="button" class="po-mini-btn" style="margin-top:8px" data-picker-more hidden>显示更多</button>`;

  function buildPicker(slot){
    const {lineup} = activeLineup();
    const cur = lineup[slot], othersBst = lineupBstExcept(slot);
    body.innerHTML = `${pickerSearch('poPickName', '按名称或编号查找')}
      <div class="po-pick-filters">
        ${pickerSelect('poPickKind', '类型', FORM_OPTIONS)}
        ${pickerSelect('poPickGen', '世代', Array.from({length: 9}, (_, i) => [String(i + 1), `第${i + 1}世代`]))}
        ${pickerSelect('poPickVer', '版本', versions().map((ver, i) => [String(i), ver.name || ver]))}
        ${pickerSelect('poPickType', '属性', TYPE_OPTIONS)}
      </div>
      ${pickerSelect('poPickSort', '排序', PICKER_SORTS, false, pickerSort)}
      <p class="po-muted">第 ${slot + 1} 位 · 本槽种族值上限 ${Math.max(0, TEAM_BST_LIMIT - othersBst)}</p>
      ${pickerResults}`;
    const kind = body.querySelector('#poPickKind'), gen = body.querySelector('#poPickGen');
    const ver = body.querySelector('#poPickVer'), type = body.querySelector('#poPickType');
    const sort = body.querySelector('#poPickSort');
    sort.addEventListener('change', () => {
      pickerSort = sort.value;
      try { localStorage.setItem('poke-picker-sort', pickerSort); } catch (e){}
    });
    const dex = c => c.baseId ?? c.id;
    const cards = ownedKeys().reverse().map(key => cardOf(key));
    const sortFields = {bst: c => c.bst, atk: atkOf, id: dex, enhance: c => c.enhancement,
      hp: c => c.stats[0], attack: c => c.stats[1], def: c => c.stats[2], spa: c => c.stats[3],
      spd: c => c.stats[4], spe: c => c.stats[5]};
    wirePicker(term => {
      const shown = cards.filter(c => matchesName(c, term)
        && (!kind.value || kind.value === c.formType || (kind.value === 'diamond' && isDiamond(c))
          || (kind.value === 'regular' && !c.formType))
        && (!gen.value || Number(gen.value) === c.gen)
        && (!ver.value || (c.vi == null ? versionName(c) === versions()[ver.value]?.name : Number(ver.value) === c.vi))
        && (!type.value || c.types.includes(type.value)));
      const [field, direction] = sort.value.split('-');
      const val = sortFields[field];
      if (val) shown.sort((a, b) => (val(a) - val(b)) * (direction === 'asc' ? 1 : -1)
        || dex(a) - dex(b) || a.id - b.id || Number(a.key.split(':')[1]) - Number(b.key.split(':')[1]));
      return shown;
    }, c => {
      const used = lineup.includes(c.key) && c.key !== cur;
      const total = othersBst + c.bst, over = total > TEAM_BST_LIMIT;
      const status = used ? '已在阵容中' : over ? `总和 ${total} 超限` : c.nature;
      return `<button type="button" class="po-line" data-pick="${esc(c.key)}"${used || over ? ' disabled' : ''}>
        <img src="${artOf(c)}" alt="" onerror="${fb(c)}" style="width:28px;height:28px;object-fit:contain;flex:none">
        <span class="po-picker-card">
          <span class="po-row"><span class="name">${nameplate(c, `No.${String(dex(c)).padStart(4, '0')} ${c.name}`)}${c.key === cur ? '（当前）' : ''}</span><span class="po-muted">${esc(status)}</span></span>
          <span class="po-row">${combatStats(c)}${isDiamond(c) ? '<span class="po-tag dia" title="钻石稀有度">DR</span>' : ''}
            ${c.types.map(t => typeTag(t)).join('')}</span>
        </span><span class="pts po-picker-score">${c.bst}<small>种族值</small></span></button>`;
    }, key => {
      lineup[slot] = key;
      savePvp();
      back();
    });
  }

  function ownedEquipment(kind){
    const {info, owned} = equipment[kind];
    const keys = new Set(save.keys), listed = owned();
    const preferred = Array.isArray(listed) ? listed.map(value => {
      if (typeof value === 'string') return value;
      if (value && keyId(value.key)) return value.key;
      return value?.cardId ? `${value.cardId}:0` : '';
    }) : [];
    return [...new Set([...preferred, ...keys])].filter(key => keys.has(key)).flatMap(key => {
      const card = info(key);
      return card ? [{...card, key}] : [];
    });
  }

  function buildSkillPicker(slot){ buildEquipmentPicker('skills', slot); }
  function buildItemPicker(slot){ buildEquipmentPicker('items', slot); }
  function buildEquipmentPicker(kind, slot){
    const isSkill = kind === 'skills', {label} = equipment[kind];
    const cards = ownedEquipment(kind);
    const equipped = activeLineup()[kind], cur = equipped[slot];
    const prefix = isSkill ? 'poSkill' : 'poItem';
    body.innerHTML = `${pickerSearch(`${prefix}Name`, `按${label}名称查找`)}
      <div class="po-pick-filters">
        ${isSkill ? pickerSelect('poSkillClass', '伤害', [['physical', '物理'], ['special', '特殊']])
          : pickerSelect('poItemCategory', '分类', [...new Set(cards.map(c => c.category).filter(Boolean))].map(c => [c, c]))}
        ${pickerSelect(`${prefix}Type`, '属性', TYPE_OPTIONS)}
      </div>
      ${isSkill ? pickerSelect('poSkillSort', '排序', [
        ['default', '默认'], ['power-desc', '威力 高→低'], ['power-asc', '威力 低→高'], ['id', '编号 小→大']
      ], false, 'default') : ''}
      <div class="po-row" style="margin-top:8px"><span class="po-muted">第 ${slot + 1} 位${label}槽</span>
        <button type="button" class="po-mini-btn" data-unequip${cur ? '' : ' disabled'}>${isSkill ? '卸下技能' : esc(tr('卸下道具'))}</button></div>
      ${pickerResults}`;
    const type = body.querySelector(`#${prefix}Type`);
    const group = body.querySelector(isSkill ? '#poSkillClass' : '#poItemCategory');
    const sort = body.querySelector('#poSkillSort');
    const equip = key => {
      if (changeEquipment(kind, slot, key)) back();
      else pokeToast(`无法装备此${label}，请选择背包中可用的卡`);
    };
    body.querySelector('[data-unequip]').addEventListener('click', () => equip(''));
    wirePicker(term => {
      const shown = cards.filter(c => matchesName(c, term)
        && (!type.value || type.value === (isSkill ? c.type : c.effectTypeFilter))
        && (!group.value || group.value === (isSkill ? c.damageClass : c.category)));
      if (sort?.value === 'id') shown.sort((a, b) => keyId(a.key) - keyId(b.key));
      if (sort?.value.startsWith('power')) shown.sort((a, b) =>
        (a.power - b.power) * (sort.value === 'power-asc' ? 1 : -1) || keyId(a.key) - keyId(b.key));
      return shown;
    }, c => {
      const used = c.key !== cur && equipped.includes(c.key);
      return `<button type="button" class="po-line" data-pick="${esc(c.key)}"${used ? ' disabled' : ''}>
        ${isSkill ? '' : itemIcon(c)}<span class="po-picker-card"><span class="po-row">
          <span class="name">${esc(isSkill ? c.name : tr(c.name))}</span>${c.key === cur ? `<small>${esc(tr('（当前）'))}</small>` : ''}
          ${used ? `<span class="po-muted">${esc(tr('已在其它槽位装备'))}</span>` : ''}
        </span><span class="po-row po-muted">${isSkill
          ? `${typeTag(c.type)} · ${skillClass(c)} · 威力 ${esc(c.power)}`
          : `<span>${esc(tr(c.category))}</span> ${c.effectTypeFilter ? typeTag(c.effectTypeFilter, tr(typeName(c.effectTypeFilter))) : ''} <span>${esc(itemEffect(c))}</span>`}</span></span></button>`;
    }, equip);
  }

  /* ---------------- 排行榜（只有真人） ---------------- */
  function replaceBoard(list){
    const map = new Map();
    for (const e of list){
      if (!e || !e.id) continue;
      map.set(e.id, {id: String(e.id), name: displayName(e.name),
                     points: Math.max(0, Number(e.points) || 0), level: Number(e.level) || 1});
    }
    pvp.board = [...map.values()].sort((a, b) => b.points - a.points).slice(0, 50);
    savePvp();
  }
  let rankBoardSocket = null, rankBoardTimer = 0, rankBoardState = 'loading';
  function stopRankBoard(){
    const socket = rankBoardSocket;
    rankBoardSocket = null;
    clearTimeout(rankBoardTimer);
    rankBoardState = 'loading';
    socket?.close();
  }
  function startRankBoard(){
    if (!MATCH_URL || rankBoardSocket) return;
    function unavailable(){
      stopRankBoard();
      rankBoardState = 'unavailable';
      renderRankBoard();
    }
    let socket;
    try { socket = new WebSocket(MATCH_URL); } catch { unavailable(); return; }
    rankBoardSocket = socket;
    rankBoardTimer = setTimeout(unavailable, 7000);
    socket.onopen = () => socket.send(JSON.stringify({t:'board'}));
    socket.onmessage = event => {
      if (rankBoardSocket !== socket) return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (message.t !== 'board' || !Array.isArray(message.list)) return;
      clearTimeout(rankBoardTimer);
      rankBoardState = 'ready';
      replaceBoard(message.list);
      renderRankBoard();
    };
    socket.onerror = socket.onclose = () => { if (rankBoardSocket === socket) unavailable(); };
  }
  function boardRows(){
    if (MATCH_URL) return rankBoardState === 'ready' ? pvp.board : [];
    const map = new Map((pvp.board || []).map(e => [e.id, e]));
    map.set(pvp.id, {id: pvp.id, name: nameOf(), points: pvp.points, level: lvOf()});
    return [...map.values()].sort((a, b) => b.points - a.points || (a.id === pvp.id ? -1 : 1)).slice(0, 50);
  }

  function renderRankBoard(){
    const rowsHost = body.querySelector('#poRankRows');
    if (!rowsHost) return;
    const list = boardRows();
    const myRank = list.findIndex(p => p.id === pvp.id) + 1;
    rowsHost.innerHTML = list.map((p, i) => `<div class="po-line ${p.id === pvp.id ? 'me' : ''}">
      <span class="rank">${i + 1}</span><span class="name">${esc(displayName(p.name))}${p.id === pvp.id ? '（你）' : ''}</span>
      <span class="po-muted" style="flex:none">Lv.${p.level}</span>
      <span class="pts">${p.points}</span></div>`).join('');
    body.querySelector('#poRankPosition').textContent = myRank || '—';
    body.querySelector('#poRankStatus').textContent = !MATCH_URL ? '本地练习只记录本机积分。'
      : rankBoardState === 'loading' ? '正在同步全服榜单…'
      : rankBoardState === 'unavailable' ? '暂时无法同步榜单，请重新打开排行榜。'
      : list.length ? '已同步全服榜单。' : '暂时没有上榜玩家。';
  }
  function buildRank(){
    body.innerHTML = `<div class="po-card">
        <div class="po-row" style="justify-content:space-between"><b style="font-size:13px">赛季积分</b>
          <span class="po-muted">胜 3 / 平 1 / 负 0</span></div>
        <div class="po-row" style="margin-top:10px;gap:14px;flex-wrap:wrap">
          <span class="po-muted">名次 <b id="poRankPosition" style="color:#a7772f;font-size:15px">—</b></span>
          <span class="po-muted">积分 <b style="color:#a7772f;font-size:15px">${pvp.points}</b></span>
          <span class="po-muted">战绩 <b style="color:#2f9e63">${pvp.wins}胜</b> / <b style="color:#a7772f">${pvp.draws}平</b> / <b style="color:#c0392b">${pvp.losses}负</b></span>
        </div></div>
      <div class="po-list" id="poRankRows"></div>
      <p class="po-muted" id="poRankStatus" role="status" style="margin-top:12px"></p>
      <div class="po-actions"><button type="button" class="po-btn ghost" id="poRankName">修改名称</button></div>`;
    renderRankBoard();
    startRankBoard();
    body.querySelector('#poRankName').addEventListener('click', () => {
      if (stack.at(-2)?.build === buildEntry) back();
      else go('对战', buildEntry);
      beginNameEdit();
    });
  }

  /* ---------------- 对战 ---------------- */
  let matchTimer = 0, stepTimer = 0;

  function exchangeNickname(report){
    if (!MATCH_URL) return;
    const submitted = pvp.name;
    const request = report
      ? {t:'report', build:APP_BUILD, id:pvp.id, name:submitted || undefined, nicknamePending:pvp.nicknamePending, level:lvOf(), points:pvp.points}
      : {t:'nickname', build:APP_BUILD, id:pvp.id};
    const reply = report ? 'reported' : 'nickname';
    try {
      const socket = new WebSocket(MATCH_URL);
      const timeout = setTimeout(() => socket.close(), 7000);
      socket.onclose = () => clearTimeout(timeout);
      socket.onopen = () => {
        if (pvp.name !== submitted) { socket.close(); return; }
        try { socket.send(JSON.stringify(request)); } catch (e){}
      };
      socket.onmessage = event => {
        try {
          const message = JSON.parse(event.data);
          if (message.t === reply && (report || !pvp.nicknamePending)) acceptServerName(message, submitted);
          if (message.t === reply || message.t === 'error') socket.close();
        } catch (e){}
      };
      socket.onerror = () => { try { socket.close(); } catch (e){} };
    } catch (e){}
  }
  const reportScore = () => exchangeNickname(true);
  const syncNickname = () => exchangeNickname(pvp.nicknamePending);

  function randomBot(level, fallbackMons){
    const pool = (typeof MON !== 'undefined' ? MON : window.__POKE_PATCH__?.mon || []).filter(m => m[4] >= 300 && m[4] <= 500);
    const versionCount = S.VERS?.length || window.__POKE_PATCH__?.vers?.length || 1;
    const natureCount = S.NATURES?.length || 25;
    const picks = [];
    while (picks.length < TEAM_SIZE && pool.length){
      const [mon] = pool.splice(Math.floor(Math.random() * pool.length), 1);
      const code = Math.floor(Math.random() * versionCount * natureCount);
      const card = cardOf(`${mon[0]}:${code}`, 0);
      if (card) picks.push(card);
    }
    const skills = level >= 50 ? ownedEquipment('skills') : [];
    const items = level >= 50 ? ownedEquipment('items') : [];
    const equip = pool => pool.length && Math.random() < 0.2
      ? pool.splice(Math.floor(Math.random() * pool.length), 1)[0].key : '';
    const bots = picks.length === TEAM_SIZE ? picks : fallbackMons;
    const mons = bots.map(c => cardOf(c.key, 0, equip(skills), equip(items), '') || c);
    const seed = Math.floor(Math.random() * 4294967296);
    return {id: '', name: BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)], level, mons, points: 0, bot: true, seed};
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

    const submitted = pvp.name;
    socket.onopen = () => {
      send({t: 'hello', id: pvp.id, name: submitted || undefined, nicknamePending: pvp.nicknamePending, level: payload.level, points: pvp.points});
      const {lineup, enhancements, skills, items, evolutions} = payload;
      send({t: 'join', build: APP_BUILD, lineup, enhancements, skills, items, evolutions});
      cb.onStatus('已连接服务器，正在排队…');
    };
    socket.onmessage = ev => {
      let m = null;
      try { m = JSON.parse(ev.data); } catch (e){ return; }
      if (!m || !m.t) return;
      if (m.t === 'ok'){
        acceptServerName(m, submitted);
      } else if (m.t === 'waiting'){
        cb.onStatus(m.count ? `队列 ${m.count} 人，等待对手…` : '已进入队列，等待对手…');
      } else if (m.t === 'matched'){
        const foe = m.foe || {};
        if (!Array.isArray(foe.evolutions) || foe.evolutions.length !== TEAM_SIZE){
          return finish(cb.fail, Object.assign(new Error('对战服务需要更新'), {code:'relay-outdated'}));
        }
        const relaysEnhancements = !!foe.enhancements && typeof foe.enhancements === 'object' && !Array.isArray(foe.enhancements);
        const lineup = slotKeys(foe.lineup), skills = slotKeys(foe.skills), items = slotKeys(foe.items), evolutions = slotKeys(foe.evolutions);
        const mons = lineup.map((key, i) =>
          cardOf(key, enhancementLevel(foe.enhancements?.[key]), skills[i], items[i], evolutions[i])).filter(Boolean);
        if (!mons.length) return finish(cb.fail, new Error('bad-foe'));
        const id = String(foe.id || '');
        const firstSide = m.firstSide === 'me' || m.firstSide === 'foe' ? m.firstSide : id < pvp.id ? 'foe' : 'me';
        finish(cb.ok, {id, name: displayName(foe.name),
                       level: Number(foe.level) || payload.level, mons, skills, items, points: Number(foe.points) || 0,
                       bot: false, relaysEnhancements, firstSide, seed: m.seed});
      } else if (m.t === 'board' && Array.isArray(m.list)){
        replaceBoard(m.list);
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
  function seededRandom(seed){
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let roll = Math.imul(state ^ (state >>> 15), state | 1);
      roll ^= roll + Math.imul(roll ^ (roll >>> 7), roll | 61);
      return ((roll ^ (roll >>> 14)) >>> 0) / 4294967296;
    };
  }
  const fractionOf = (hp, fraction) => Math.max(1, Math.floor(hp * fraction));
  const effectOf = unit => unit.item?.effectType;
  const itemValue = (item, fallback) => {
    const value = Number(item?.effectValue);
    return item?.effectValue != null && Number.isFinite(value) ? value : fallback;
  };
  const trigger = (unit, item, text, kind) => ({side: unit.side, who: unit.c.name, name: item.name, text, kind});
  const health = teams => ({meHp: teams.me.hp, foeHp: teams.foe.hp});
  const damageTeam = (team, amount) => {
    const dealt = Math.min(team.hp, amount);
    team.hp -= dealt;
    return dealt;
  };
  const healTeam = (team, amount) => {
    if (!team.hp) return 0;
    const healed = Math.min(team.max - team.hp, amount);
    team.hp += healed;
    return healed;
  };

  const evolvedCard = c => c.evolution ? {...c, ...c.evolution} : c;
  function combatTeam(mons, level, side){
    const max = hpFor(level, mons.map(evolvedCard));
    const units = mons.map((c, i) => {
      const item = c.item || itemInfo(c.itemKey);
      const card = evolvedCard(c), skill = c.skill || moveInfo(c.skillKey);
      const physical = skill ? skill.damageClass === 'physical' : isPhysical(card);
      const unit = {c: card, i, side, item, skill, physical, weakness: false,
                    boost: null, repeat: 0, lastMove: '', guardedOnce: false};
      if (effectOf(unit) === 'paradoxAbilityBoost'){
        let index = 1;
        for (let j = 2; j <= 5; j++) if (c.stats[j] > c.stats[index]) index = j;
        unit.boost = {index, item, value: index === 5 ? 1.5 : itemValue(item, 1.3)};
        unit.item = null;
      }
      return unit;
    });
    const screen = units.find(unit => ['lightClay', 'screenDuration'].includes(effectOf(unit)));
    return {max, hp: max, units, screen};
  }

  function combatStat(unit, index, items, round){
    let value = unit.c.stats[index];
    const add = (item, factor, text, kind) => {
      value *= factor;
      items.push(trigger(unit, item, text, kind));
    };
    if (unit.boost?.index === index){
      add(unit.boost.item, unit.boost.value, `${STAT_CN[index]} ×${unit.boost.value}`, index === 5 ? 'order' : index % 2 ? 'boost' : 'guard');
    }
    if (unit.weakness && (index === 1 || index === 3)) value *= 1.5;
    const effect = effectOf(unit);
    const openingStat = {firstAttack:1,firstSpecial:3,firstDefense:2,firstSpecialDefense:4,firstSpeed:5};
    if (round === 1 && openingStat[effect] === index) add(unit.item,itemValue(unit.item,1),`${STAT_CN[index]} 首轮提高`,index === 5 ? 'order' : index % 2 ? 'boost' : 'guard');
    if ((index === 1 && (effect === 'attackMultiplier' || effect === 'lifeOrb'))
        || (index === 3 && (effect === 'specialAttackMultiplier' || effect === 'lifeOrb'))
        || ((index === 1 || index === 3) && effect === 'lastAttackBoost')){
      add(unit.item,itemValue(unit.item,1),`${STAT_CN[index]} 提高`,'boost');
    }
    if (effect === 'roundAttackGrowth' && round>1 && (index===1 || index===3)){
      add(unit.item,1+(round-1)*itemValue(unit.item,.05),`${STAT_CN[index]} 累计提高 ${(round-1)*5}%`,'boost');
    }
    if (effect === 'slowDefenseBoost'){
      if (index===2 || index===4) add(unit.item,itemValue(unit.item,1.4),`${STAT_CN[index]} 提高40%`,'guard');
      if (index===5) add(unit.item,.8,'速度降低20%','order');
    }
    if ((index === 1 && effect === 'choiceAttackMultiplier') || (index === 3 && effect === 'choiceSpAttackMultiplier')){
      const factor = itemValue(unit.item, 1.5);
      add(unit.item, factor, `${STAT_CN[index]} ×${factor}`, 'boost');
    }
    if ((index === 4 && effect === 'assaultVest') || ((index === 2 || index === 4) && effect === 'eviolite')){
      const factor = itemValue(unit.item, 1.5);
      add(unit.item, factor, `${STAT_CN[index]} ×${factor}`, 'guard');
    }
    if (index === 5 && (effect === 'choiceSpeedMultiplier' || effect === 'ironBall')){
      const factor = itemValue(unit.item, effect === 'ironBall' ? 0.5 : 1.5);
      add(unit.item, factor, `速度 ×${factor}`, 'order');
    }
    return value;
  }

  function actionOrder(units, firstSide, random, round){
    return units.map(unit => {
      // Resolve all stat-changing effects together before anyone takes an action.
      unit.statTriggers = unit.c.stats.map(() => []);
      unit.roundStats = unit.c.stats.map((base, index) => index === 0
        ? base : combatStat(unit, index, unit.statTriggers[index], round));
      const speed = unit.roundStats[5], items = unit.statTriggers[5];
      const effect = effectOf(unit);
      let precedence = 0;
      if (effect === 'actFirstChance' && random() < itemValue(unit.item, 0.2)){
        precedence = 1;
        items.push(trigger(unit, unit.item, '同先制度内优先行动', 'order'));
      } else if (effect === 'actLast'){
        precedence = -1;
        items.push(trigger(unit, unit.item, '同先制度内最后行动', 'order'));
      }
      unit.acted = unit.flinched = false;
      const last = effect === 'lastAttackBoost';
      if (last) items.push(trigger(unit,unit.item,'最后行动','order'));
      return {unit, items, speed, precedence, last, priority: Number(unit.skill?.priority) || 0, tie: hashStr(String(unit.c.key ?? unit.c.id ?? ''))};
    }).sort((a, b) => Number(a.last)-Number(b.last) || b.priority - a.priority || b.precedence - a.precedence || b.speed - a.speed
      || a.tie - b.tie || Number(b.unit.side === firstSide) - Number(a.unit.side === firstSide) || a.unit.i - b.unit.i);
  }

  function chosenAttack(a, d){
    const types = a.skill ? [a.skill.type] : a.c.types;
    const groundArmed = effectOf(d) === 'ironBall';
    const airborne = effectOf(d) === 'groundImmunityUntilHit';
    const choices = types.map(type => ({
      type,
      mult: type === 'ground' && airborne ? 0 : typeMultiplier(type,
        type === 'ground' && groundArmed ? d.c.types.filter(t => t !== 'flying') : d.c.types)
    }));
    return choices.reduce((best, pick) => !best || pick.mult > best.mult ? pick : best, null) || {type: '', mult: 1};
  }

  function halfHpBerry(unit, team, items){
    const effect=effectOf(unit);
    const threshold=effect==='healAtFortyHp' ? .4 : effect==='healAtHalfHp' ? .5 : 0;
    if (!team.hp || team.hp > team.max*threshold) return 0;
    const item = unit.item;
    unit.item = null;
    const amount = healTeam(team, fractionOf(team.max, itemValue(item, 0.25)));
    items.push(trigger(unit, item, `回复 ${amount} HP`, 'heal'));
    return amount;
  }

  function halfHpBerries(team, items){
    return team.units.reduce((total, unit) => total + halfHpBerry(unit, team, items), 0);
  }

  const FIRST_HIT_GUARDS = {
    clearNegativeStages: '香草护佑',
    opponentStatDropImmunity: '稳住能力',
    entryHazardImmunity: '防护入场',
    powderAndWeatherImmunity: '防尘护佑'
  };

  function attackEvent(round, act, d, attacker, defender, protection, random){
    const a = act.unit;
    const itemTriggers = act.items.slice();
    const physical = a.physical;
    const attackIndex = physical ? 1 : 3, defenseIndex = physical ? 2 : 4;
    const {type: atkType, mult} = chosenAttack(a, d);
    const stab = !!a.skill && a.c.types.includes(atkType);
    const moveName = a.skill?.name || '基础攻击';
    const ev = {
      round, side: a.side, i: a.i, di: d.i, atkName: a.c.name, defName: d.c.name, atkType, moveName,
      physical, atk: a.roundStats[attackIndex], def: d.roundStats[defenseIndex], mult, stab, crit: false,
      miss: false, flinched: a.flinched, evolving: round===1 && !!a.c.evolution,
      theoreticalDamage: 0, itemReduction: 0, defReduction: 0, protection, guarded: false, shieldType: '',
      itemTriggers, recoilDmg: 0, healDmg: 0, reflectDmg: 0, targetHealDmg: 0, dmg: 0
    };
    const record = (unit, text, kind, item = unit.item) => itemTriggers.push(trigger(unit, item, text, kind));
    const result = () => ({...ev, ...health(a.side === 'me' ? {me: attacker, foe: defender} : {me: defender, foe: attacker})});
    if (ev.evolving){record(a,'完成进化，首轮不攻击','boost');return result();}
    if (a.flinched) return result();

    const attackEffect = effectOf(a), defendEffect = effectOf(d);
    const move = a.skill ? `skill:${a.c.skillKey || a.skill.key || moveName}` : `basic:${atkType}`;
    a.repeat = a.lastMove === move ? a.repeat + 1 : 0;
    a.lastMove = move;

    if (mult === 0){
      ev.shieldType = 'immune';
      ev.guarded = true;
      if (atkType === 'ground' && defendEffect === 'groundImmunityUntilHit') record(d, '免疫地面属性攻击', 'guard');
      return result();
    }
    if (defendEffect === 'incomingAccuracyMultiplier' && random() >= itemValue(d.item, 0.9)){
      ev.miss = true;
      record(d, '闪避攻击', 'miss');
      return result();
    }

    itemTriggers.push(...a.statTriggers[attackIndex], ...d.statTriggers[defenseIndex]);
    const powerFactor = a.skill ? 0.5 + (Number(a.skill.power) || 80) / 160 : 1;
    let damage = ev.atk * mult * powerFactor * (stab ? 1.15 : 1);
    const amplify = factor => {
      damage *= factor;
      record(a, `伤害 ×${factor}`, 'boost');
    };
    switch (attackEffect){
      case 'physicalDamageMultiplier': if (physical) amplify(itemValue(a.item, 1.1)); break;
      case 'specialDamageMultiplier': if (!physical) amplify(itemValue(a.item, 1.1)); break;
      case 'typeDamageMultiplier': if (a.item.effectTypeFilter === atkType) amplify(itemValue(a.item, 1.2)); break;
      case 'superEffectiveDamageMultiplier': if (mult > 1) amplify(itemValue(a.item, 1.2)); break;
      case 'repeatMoveDamageStep':
        if (a.repeat) amplify(Math.min(2, Number((1 + a.repeat * itemValue(a.item, 0.2)).toFixed(4))));
        break;
      case 'multiHitMinimum': amplify(1.15); break;
      case 'criticalStage': {
        const stage = Math.max(0, Math.min(3, Math.floor(itemValue(a.item, 1))));
        if (random() < [1 / 24, 1 / 8, 1 / 2, 1][stage]){
          ev.crit = true;
          damage *= 1.5;
          record(a, '击中要害 · 伤害 ×1.5', 'crit');
        }
        break;
      }
    }

    ev.theoreticalDamage = damage;
    let itemDefense = 1;
    let itemGuard = itemTriggers.some(t => t.side === d.side && t.kind === 'guard');
    const mitigate = (unit, factor, text) => {
      itemDefense *= factor;
      itemGuard = true;
      record(unit, text, 'guard');
    };
    if (defender.screen && round <= 5) mitigate(defender.screen, 0.88, '全队减伤 12%');
    if (defendEffect==='firstSuperEffectiveGuard' && mult>1 && !d.guardedOnce){
      mitigate(d,itemValue(d.item,.5),'首次效果绝佳伤害减半');
      d.guardedOnce=true;
    }
    if (defendEffect === 'typeResistMultiplier' && d.item.effectTypeFilter === atkType && (mult > 1 || atkType === 'normal')){
      mitigate(d, itemValue(d.item, 0.5), '减半该属性伤害');
      d.item = null;
    }
    if (FIRST_HIT_GUARDS[defendEffect] && !d.guardedOnce){
      mitigate(d, 0.9, `${FIRST_HIT_GUARDS[defendEffect]} · 首次受击减伤 10%`);
      d.guardedOnce = true;
      if (defendEffect === 'clearNegativeStages') d.item = null;
    }

    ev.itemReduction = 1 - itemDefense;
    const defenseFactor = defenseMultiplier(ev.def);
    ev.defReduction = 1 - defenseFactor;
    const afterItem = damage * itemDefense;
    const afterDefense = afterItem * defenseFactor;
    const finalDamage = afterDefense * (1 - protection / PROTECTION_SCALE);
    // Keep floating-point noise from turning a mathematically integral hit into one point less.
    let hit = finalDamage > 0 ? Math.max(1, Math.floor(finalDamage + 1e-9)) : 0;
    if (hit >= defender.hp){
      const sash = defendEffect === 'surviveAtFullHp' && defender.hp === defender.max;
      const band = defendEffect === 'surviveLethalHitChance' && random() < itemValue(d.item, 0.1);
      if (sash || band){
        hit = defender.hp - 1;
        record(d, '承受致命一击，保留 1 HP', 'guard');
        itemGuard = true;
        if (sash) d.item = null;
      }
    }
    ev.guarded = itemGuard || 1 - defenseFactor * itemDefense >= 0.30 || mult <= 0.5;
    ev.shieldType = itemGuard ? 'item' : mult <= 0.5 ? 'resist' : ev.guarded ? 'guard' : '';
    ev.dmg = damageTeam(defender, hit);

    if (defendEffect === 'groundImmunityUntilHit'){
      record(d, '气球破裂', 'break');
      d.item = null;
    }
    if (defendEffect === 'weaknessPolicy' && mult > 1 && defender.hp){
      record(d, '攻击和特攻 ×1.5', 'boost');
      d.weakness = true;
      d.item = null;
    }
    ev.targetHealDmg = halfHpBerries(defender, itemTriggers);

    if (ev.dmg > 0){
      const recoil = Number(a.skill?.recoil) || 0;
      if (recoil > 0) ev.recoilDmg = damageTeam(attacker, fractionOf(ev.dmg, recoil / 100));
      if (attackEffect === 'lifeOrb'){
        const lost = damageTeam(attacker, fractionOf(attacker.max, 0.05));
        ev.recoilDmg += lost;
        if (lost) record(a, `损失 ${lost} HP`, 'recoil');
      }
      if (attackEffect === 'healDamageFraction' || attackEffect === 'drainHealMultiplier'){
        const fraction = attackEffect === 'healDamageFraction' ? itemValue(a.item, 0.125) : 0.1;
        ev.healDmg = healTeam(attacker, fractionOf(ev.dmg, fraction));
        if (ev.healDmg) record(a, `回复 ${ev.healDmg} HP`, 'heal');
      }
      if (physical && defendEffect === 'contactDamageFraction'){
        ev.reflectDmg = damageTeam(attacker, fractionOf(attacker.max, itemValue(d.item, 1 / 6)));
        if (ev.reflectDmg) record(d, `反伤 ${ev.reflectDmg} HP`, 'reflect');
      }
      if (defendEffect === 'reflectDamage'){
        ev.reflectDmg = damageTeam(attacker,fractionOf(ev.dmg,itemValue(d.item,.2)));
        if (ev.reflectDmg) record(d,`反伤 ${ev.reflectDmg} HP`,'reflect');
      }
      if (physical && defendEffect === 'stickyBarb' && !a.item && attacker.hp){
        record(d, `转移给 ${a.c.name}`, 'transfer');
        a.item = d.item;
        d.item = null;
      }
      if (attackEffect === 'flinchChance' && !d.acted && defender.hp && random() < itemValue(a.item, 0.1)){
        d.flinched = true;
        record(a, `${d.c.name} 畏缩，跳过本回合出手`, 'flinch');
      }
    }
    ev.healDmg += halfHpBerries(attacker, itemTriggers);
    return result();
  }

  function endRound(round, units, teams){
    const events = [];
    for (const unit of units){
      const team = teams[unit.side];
      if (!team.hp) continue;
      const item = unit.item, effect = effectOf(unit);
      const itemTriggers = [];
      let dmg = 0, healDmg = 0;
      if (effect === 'healMaxHpFraction' || (effect === 'blackSludge' && unit.c.types.includes('poison'))){
        healDmg = healTeam(team, fractionOf(team.max, itemValue(item, 1 / 16)));
        if (healDmg) itemTriggers.push(trigger(unit, item, `回合结束回复 ${healDmg} HP`, 'heal'));
      } else if (effect === 'blackSludge' || effect === 'stickyBarb'){
        dmg = damageTeam(team, fractionOf(team.max, effect === 'blackSludge' ? 1 / 8 : itemValue(item, 1 / 8)));
        itemTriggers.push(trigger(unit, item, `回合结束损失 ${dmg} HP`, 'recoil'));
        healDmg = halfHpBerries(team, itemTriggers);
      }
      if (itemTriggers.length) events.push({round, side: unit.side, i: unit.i, dmg, healDmg, itemTriggers, ...health(teams)});
    }
    return events;
  }

  function simulate(myMons, foeMons, myLevel, foeLevel, firstSide = 'me', seed){
    const teams = {me: combatTeam(myMons, myLevel, 'me'), foe: combatTeam(foeMons, foeLevel, 'foe')};
    const secondSide = firstSide === 'foe' ? 'me' : 'foe';
    firstSide = secondSide === 'foe' ? 'me' : 'foe';
    const units = [...teams[firstSide].units, ...teams[secondSide].units];
    const signature = side => teams[side].units.map(({c, skill, item, boost}) =>
      [c.key || c.id || c.name, c.skillKey || skill?.key || skill?.id, c.itemKey || item?.key || item?.id || boost?.item?.key, c.enhancement]);
    const random = seededRandom(hashStr(JSON.stringify([seed ?? 0, signature(firstSide), signature(secondSide)])));
    const protection = {me: levelProtection(foeLevel, myLevel), foe: levelProtection(myLevel, foeLevel)};
    const start = {me: teams.me.max, foe: teams.foe.max};
    const rounds = [], turnEndEvents = [];
    const alive = () => teams.me.hp > 0 && teams.foe.hp > 0;

    for (let round = 1; round <= MAX_ROUND && alive(); round++){
      const order = actionOrder(units, firstSide, random, round);
      const events = [];
      for (const act of order){
        const a = act.unit;
        const targetSide = a.side === 'me' ? 'foe' : 'me';
        const defender = teams[targetSide];
        const d = defender.units[a.i % defender.units.length];
        if (!d) continue;
        a.acted = true;
        events.push(attackEvent(round, act, d, teams[a.side], defender, protection[targetSide], random));
        if (!alive()) break;
      }
      const endEvents = alive() ? endRound(round, units, teams) : [];
      turnEndEvents.push(...endEvents);
      rounds.push({n: round, events, turnEndEvents: endEvents, order: order.map(({unit}) => ({side: unit.side, i: unit.i})),
                   last: round === MAX_ROUND});
    }
    const {meHp, foeHp} = health(teams);
    const result = meHp > 0 && foeHp === 0 ? 'win' : foeHp > 0 && meHp === 0 ? 'lose' : 'draw';
    return {rounds, turnEndEvents, meHp, foeHp, start, result, roundsPlayed: rounds.length};
  }

  function unitCard(c, side, i){
    const eq = [
      c.skill ? `<span class="mt-eq-dot" title="${esc(c.skill.name)}">技</span>` : '',
      c.item ? `<span class="mt-eq-dot it" title="${esc(c.item.name)}">具</span>` : ''
    ].filter(Boolean).join('');
    return `<div class="mt-unit ${side}${isDiamond(c) ? ' is-dia' : ''}" data-side="${side}" data-i="${i}">
      <span class="ord"></span>
      <div class="mt-art"><img src="${artOf(c)}" alt="" onerror="${fb(c)}"></div>
      <b>${nameplate(c)}</b>
      <div class="mt-sub"><span class="nat">${c.nature}</span>速${c.stats[5]}</div>
      ${eq ? `<div class="mt-eq-dots">${eq}</div>` : ''}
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
  function topBars(myMons, foe, myLv){
    const myHp = hpFor(myLv, myMons), foeHp = hpFor(foe.level, foe.mons);
    return `<div class="mt-top">
      <div>
        <div class="mt-who">${nameOf()}<small>Lv.${myLv}</small></div>
        <div class="mt-hp" data-hp="me"><span class="mt-hp-lag"></span><i style="transform:scaleX(1)"></i></div>
        <div class="mt-num" data-num="me">HP ${myHp} / ${myHp}</div>
      </div>
      <div class="mt-vsbadge">VS</div>
      <div>
        <div class="mt-who r"><small>Lv.${foe.level}</small><span data-foe-name>对手</span></div>
        <div class="mt-hp foe" data-hp="foe"><span class="mt-hp-lag"></span><i style="transform:scaleX(1)"></i></div>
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

  function setName(name){
    const result = validateName(name);
    if (result.ok){
      pvp.name = result.name;
      pvp.nicknamePending = !!MATCH_URL;
      savePvp();
    }
    return result;
  }

  function beginNameEdit(){
    const editor = body.querySelector('#poNameEditor');
    editor.hidden = false;
    body.querySelector('#poEditNameBtn').setAttribute('aria-expanded', 'true');
    const input = editor.querySelector('#poNameInput');
    input.focus();
    input.select();
  }

  function bindNameEditor(){
    const btn = body.querySelector('#poEditNameBtn');
    const editor = body.querySelector('#poNameEditor');
    const input = editor.querySelector('#poNameInput');
    const msg = editor.querySelector('#poNameMsg');
    const close = () => {
      editor.hidden = true;
      input.value = pvp.name;
      msg.textContent = '';
      btn.setAttribute('aria-expanded', 'false');
      btn.focus();
    };
    btn.addEventListener('click', () => editor.hidden ? beginNameEdit() : close());
    editor.querySelector('[data-cancel-name]').addEventListener('click', close);
    input.addEventListener('input', () => { msg.textContent = ''; });
    editor.addEventListener('keydown', ev => { if (ev.key === 'Escape') close(); });
    editor.addEventListener('submit', ev => {
      ev.preventDefault();
      const result = setName(input.value);
      if (!result.ok){
        msg.textContent = result.msg;
        input.focus();
        return;
      }
      body.querySelector('#poTrainerName').textContent = result.name;
      close();
      if (MATCH_URL) reportScore();
      else pokeToast('名称已保存');
    });
  }

  /* 规则文本：从入口页折叠块搬到顶部的「?」按钮里 */
  function rulesHTML(){
    const daily = `每天前 ${DAILY_BATTLES} 场对战每场额外送 1 包（高级球 90% / 究极球 9% / 大师球 1%），大师球每天最多 1 张。`;
    return `<p>每回合最多出手一次，攻击正对面的宝可梦。先比较招式先制，再由速度和相关道具决定顺序。装备技能时按招式使用攻击或特攻，本系招式伤害 ×1.15。基础攻击取「攻击 / 特攻」较高项。</p>
      <p>回合开始时确定道具加成后的攻防与速度。命中时先结算理论伤害、再用道具特效减伤，接着计算防御或特防和等级减伤，最后取整。</p>
      <p>防御降低物理伤害，特防降低特殊伤害。${DEFENSE_PIVOT} 点减伤 ${defensePercent(DEFENSE_PIVOT)}，超过 ${DEFENSE_PIVOT} 点后仍有收益。</p>
      <p>受击方低于 ${PROTECTION_LEVEL_CUTOFF} 级时，每比对手低 1 级额外免伤 ${protectionPercent(PROTECTION_PER_LEVEL)}，<b>相差 ${LEVEL_GAP_LIMIT} 级达到 ${protectionPercent(LEVEL_GAP_LIMIT * PROTECTION_PER_LEVEL)}</b>。</p>
      <p>属性免疫时无效，其余命中至少造成 1 点伤害。</p>
      <p><b>${MAX_ROUND} 回合</b>未分胜负判平。胜 ${WIN_PTS} 分、平 ${DRAW_PTS} 分、负 0 分。</p>
      <p>${daily}</p>
      ${MATCH_URL ? '' : '<p>本地练习会安排同等级对手，奖励照常结算。</p>'}`;
  }
  function buildRulesPage(){
    const rows = [
      ['出战', `每边 ${TEAM_SIZE} 只，按速度顺序出手`],
      ['回合上限', `${MAX_ROUND} 回合，未分胜负判平`],
      ['积分', `胜 +${WIN_PTS}　平 +${DRAW_PTS}　负 0`],
      ['每日奖励', `前 ${DAILY_BATTLES} 场每场额外 1 包`]
    ];
    body.innerHTML = `<div class="po-card po-rules-card">
      <div class="po-rules-table">${rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>
      <div class="po-rule po-rule-page">${rulesHTML()}</div>
    </div>`;
  }

  function buildEntry(){
    const mons = lineupCards();
    const lv = lvOf(), hpBonus = teamHpBonus(mons), bst = lineupBst();
    const remainDaily = Math.max(0, DAILY_BATTLES - dailyState().battles);
    const trainer = `<div class="po-trainer-head">
      <div class="po-trainer-id">
        <span class="po-trainer-name" id="poTrainerName">${esc(nameOf())}</span>
        <span class="po-lv-badge">Lv.${lv}</span>
        <button type="button" class="po-mini-btn po-edit-btn" id="poEditNameBtn" title="修改训练家名称" aria-label="修改训练家名称" aria-controls="poNameEditor" aria-expanded="false">${icon('pencil')}</button>
      </div>
      <span class="po-kpi gold">积分 <b>${pvp.points}</b></span>
    </div>
    <div class="po-kpi-strip">
      <span class="po-kpi">战绩 <b>${pvp.wins}胜 ${pvp.draws}平 ${pvp.losses}负</b></span>
      <span class="po-kpi${remainDaily ? ' gold' : ''}">今日奖励 <b>${remainDaily}/${DAILY_BATTLES}</b></span>
    </div>
    <form id="poNameEditor" hidden>
      <div class="po-name">
        <input id="poNameInput" aria-label="训练家名称" value="${esc(pvp.name)}" placeholder="最多 8 个字" maxlength="8" autocomplete="off" spellcheck="false">
        <button type="submit" id="poNameSave">保存</button>
        <button type="button" data-cancel-name>取消</button>
      </div>
      <p class="po-name-rule">昵称不得包含<b>涉政敏感</b>、<b>色情低俗</b>、<b>血腥暴力</b>及其它不健康内容，违反将无法保存。</p>
      <p class="po-muted" id="poNameMsg" role="status"></p>
    </form>`;
    if (mons.length < TEAM_SIZE){
      body.innerHTML = `<div class="po-card po-trainer-card">${trainer}</div>${lineupControls()}
        <div class="po-card"><p class="po-muted">${TEAM_READY_HINT}</p></div>
        <div class="po-actions po-entry-actions"><button type="button" class="po-btn" id="poToLineup2">去阵型</button></div>`;
      bindNameEditor();
      bindLineupControls();
      body.querySelector('#poToLineup2').addEventListener('click', openLineup);
      return;
    }
    body.innerHTML = `<div class="po-card po-trainer-card">${trainer}</div>${lineupControls()}
      <section class="po-card po-team-sheet" aria-labelledby="poTeamTitle">
        <div class="po-team-head">
          <h3 id="poTeamTitle">出战阵容</h3>
          <span class="po-bst-pill${bst > TEAM_BST_LIMIT ? ' over' : ''}">种族值 ${bst} / ${TEAM_BST_LIMIT}</span>
        </div>
        <div class="po-mons">${mons.map(monRow).join('')}</div>
        <div class="po-hp-summary">
          <span class="po-hp-big"><small>队伍总生命</small>${hpFor(lv, mons)}</span>
          <span class="po-hp-meta">HP ${teamHpStat(mons)} × ${hpScale(lv).toFixed(2)}（Lv.${lv}）${hpBonus ? ` · 强化+${hpBonus}` : ''}</span>
        </div>
      </section>
      <div class="po-entry-actions"><button type="button" class="po-btn" id="poMatch">开始匹配</button></div>
      ${entryRewardLine()}
      <div class="po-actions">
        <button type="button" class="po-btn ghost" id="poToLineup">调整阵型</button>
        <button type="button" class="po-btn ghost" id="poToRank">排行榜</button>
      </div>`;
    bindNameEditor();
    bindLineupControls();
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
    const level = Math.max(1, Math.min(LV_MAX, lvOf()));
    const enhancements = Object.fromEntries(mons.filter(c => c.enhancement).map(c => [c.key, c.enhancement]));
    const payload = {level, lineup: mons.map(c => c.key), enhancements,
                     skills: mons.map(c => c.skillKey), items: mons.map(c => c.itemKey), evolutions: mons.map(c => c.evolution?.key || '')};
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
      const myMons = usesEnhancements ? mons : mons.map(c => cardOf(c.key, 0, c.skillKey, c.itemKey));
      if (!usesEnhancements && teamHpBonus(mons)) note = '本局使用未强化能力值';
      go('匹配成功', () => buildMatchSuccess(myMons, foe, note, level), {replace: true});
      pokeToast('匹配成功', {duration: 1000, animate: false});
      const confirmation = stack.at(-1);
      matchTimer = setTimeout(() => {
        if (stack.at(-1) === confirmation) go('对战中', () => buildBattle(myMons, foe, level), {replace: true});
      }, MATCH_START_DELAY);
    };
    const fallback = err => {
      if (err?.code === 'match-banned'){
        setStatus('当前账号的匹配资格已被封禁。');
        return;
      }
      if (err?.code === 'update-required'){
        setStatus('游戏版本已更新，正在检查并下载新版…');
        navigator.serviceWorker?.getRegistration().then(registration => registration?.update()).catch(() => {});
        return;
      }
      if (err?.code === 'version-unavailable'){
        setStatus('暂时无法确认游戏版本，请取消后重试。');
        return;
      }
      if (err?.code === 'relay-outdated'){
        setStatus('对战服务尚未更新，请稍后重试。');
        return;
      }
      const note = err?.message === 'timeout' ? '暂未匹配到玩家，已安排练习对手' : '暂时连不上对战服务，已安排练习对手';
      onMatched(randomBot(level, mons), note);
    };

    if (!MATCH_URL){
      matchTimer = setTimeout(() => onMatched(randomBot(level, mons)), 1200);
      return;
    }
    wsMatch(payload, {onStatus: setStatus, ok: onMatched, fail: fallback});
  }

  function buildMatchSuccess(myMons, foe, note, myLevel){
    const protection = levelProtection(Math.max(myLevel, foe.level), Math.min(myLevel, foe.level));
    const levelNote = protection ? `${myLevel < foe.level ? '我方' : '对手'}获得 ${protectionPercent(protection)} 等级免伤。` : '';
    body.innerHTML = `${topBars(myMons, foe, myLevel)}${stageHTML(myMons, foe.mons, '')}
      <p class="po-rule" role="status">${note ? `${note}。` : ''}${levelNote}2 秒后自动开始对战。</p>`;
    body.querySelector('[data-foe-name]').textContent = foe.name;
  }

  function buildBattle(myMons, foe, myLv){
    const res = simulate(myMons, foe.mons, myLv, foe.level, foe.firstSide, foe.seed);
    const myMax = res.start.me, foeMax = res.start.foe;
    const myForms = myMons.map(evolvedCard), foeForms = foe.mons.map(evolvedCard);
    body.innerHTML = `${topBars(myForms, {...foe, mons:foeForms}, myLv)}${stageHTML(myForms, foeForms, '')}
      <div class="po-log" id="poLog"></div>
      <button type="button" class="po-btn ghost mt-skip" id="poSkip">跳过动画</button>`;

    body.querySelector('[data-foe-name]').textContent = foe.name;
    const bars = {me: body.querySelector('[data-hp="me"] i'), foe: body.querySelector('[data-hp="foe"] i')};
    const lags = {me: body.querySelector('[data-hp="me"] .mt-hp-lag'), foe: body.querySelector('[data-hp="foe"] .mt-hp-lag')};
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
      const meRatio = Math.max(0, Math.min(1, meHp / myMax));
      const foeRatio = Math.max(0, Math.min(1, foeHp / foeMax));
      bars.me.style.transform = `scaleX(${meRatio})`;
      bars.foe.style.transform = `scaleX(${foeRatio})`;
      if (lags.me) lags.me.style.transform = `scaleX(${meRatio})`;
      if (lags.foe) lags.foe.style.transform = `scaleX(${foeRatio})`;
      nums.me.textContent = `HP ${meHp} / ${myMax}`;
      nums.foe.textContent = `HP ${foeHp} / ${foeMax}`;
    };
    const showBanner = (text, ms) => {
      banner.textContent = text;
      banner.classList.add('show');
      clearTimeout(banner._t);
      banner._t = setTimeout(() => banner.classList.remove('show'), ms || 1100);
    };
    const fxColor = type => {
      const c = S.TYPE_COLOR?.[type];
      return /^#[\da-f]{3,8}$/i.test(c) ? c : '#d89b38';
    };
    function floatText(el, text, color, extraCls = '', yOffset = 10){
      if (!el) return;
      const box = stage.getBoundingClientRect(), r = el.getBoundingClientRect();
      const span = document.createElement('span');
      span.className = (REDUCE ? 'mt-dmg static' : 'mt-dmg') + (extraCls ? ' ' + extraCls : '');
      span.textContent = text;
      if (color) span.style.color = color;
      span.style.left = (r.left - box.left + r.width / 2) + 'px';
      span.style.top = (r.top - box.top + yOffset) + 'px';
      stage.appendChild(span);
      setTimeout(() => span.remove(), 960);
    }
    function splash(el, color, heavy){
      if (!el) return;
      const f = document.createElement('span');
      f.className = 'mt-flash' + (heavy ? ' heavy' : '');
      if (color) f.style.setProperty('--fx-color', color);
      el.appendChild(f);
      requestAnimationFrame(() => f.classList.add('on'));
      setTimeout(() => f.remove(), heavy ? 400 : 320);
    }
    function strikeFx(el, color, physical, heavy){
      if (!el || REDUCE) return;
      if (physical || heavy){
        const s = document.createElement('span');
        s.className = 'mt-slash';
        s.style.setProperty('--fx-color', color);
        el.appendChild(s);
        setTimeout(() => s.remove(), 350);
      }
      if (!physical || heavy){
        const r = document.createElement('span');
        r.className = 'mt-ring';
        r.style.setProperty('--fx-color', color);
        el.appendChild(r);
        setTimeout(() => r.remove(), 380);
      }
    }
    function shieldFx(el, kind){
      if (!el) return;
      el.dataset.shieldType = kind || 'guard';
      setTimeout(() => { delete el.dataset.shieldType; }, 420);
      if (REDUCE) return;
      const s = document.createElement('span');
      s.className = 'mt-shield-fx ' + (kind || 'guard');
      el.appendChild(s);
      setTimeout(() => s.remove(), 440);
    }
    function logLine(ev, turnEnd){
      const mine = ev.side === 'me';
      const line = document.createElement('div');
      line.className = mine ? 'me' : 'foe';
      const eff = effLabel(ev.mult);
      const flags = [
        ev.stab && '本系 ×1.15', ev.crit && '会心 ×1.5',
        ev.theoreticalDamage > 0 && `理论伤害 ${Number(ev.theoreticalDamage.toFixed(2))}`,
        ev.itemReduction > 0 && `道具特效减伤 ${percent(ev.itemReduction)}`,
        ev.defReduction > 0 && `防御减伤 ${percent(ev.defReduction)}`,
        ev.mult > 0 && ev.protection && `等级免伤 ${protectionPercent(ev.protection)}`
      ].filter(Boolean);
      let attack = '';
      if (ev.evolving) attack = '';
      else if (ev.flinched) attack = `<b>${esc(ev.atkName)}</b> 畏缩，无法出手`;
      else if (!turnEnd){
        attack = `<b>${esc(ev.atkName)}</b> 使用 <b>${esc(ev.moveName)}</b>${ev.atkType ? ` · ${esc(typeName(ev.atkType))}` : ''}
          攻击 <b>${esc(ev.defName)}</b>` +
          (ev.miss ? ' · 未命中' : ` · ${ev.physical ? '物理' : '特殊'} ${ev.atk} / ${ev.def}` +
            (flags.length ? ` <span class="po-muted"> · ${flags.join(' · ')}</span>` : '') +
            (eff ? ` <span class="eff ${effClass(ev.mult)}">${eff} ×${ev.mult}</span>` : '') +
            (ev.dmg ? ` <strong>−${ev.dmg} HP</strong>` : ' · 无伤害') +
            (ev.recoilDmg ? ` · 反作用 −${ev.recoilDmg} HP` : ''));
      }
      const items = ev.itemTriggers.map(({side, who, name, text, kind}) =>
        `<span class="po-muted" data-item-kind="${esc(kind)}" data-item-side="${side}">${esc(who)} · ${esc(name)} · ${esc(text)}</span>`);
      line.innerHTML = `<span class="rd">R${ev.round}${turnEnd ? ' 结束' : ''}</span>${[attack, ...items].filter(Boolean).join('<br>')}`;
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
      r.turnEndEvents.forEach(ev => script.push({type: 'turnEnd', ev}));
    });

    let idx = 0;
    function next(){
      if (!isPlaying()) return;
      if (idx >= script.length){
        if (meHp <= 0) units.me.forEach(u => u.classList.add('down'));
        if (foeHp <= 0) units.foe.forEach(u => u.classList.add('down'));
        stepTimer = setTimeout(settle, meHp <= 0 || foeHp <= 0 ? 700 : 420);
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
      logLine(ev, step.type === 'turnEnd');
      if (step.type === 'turnEnd' || ev.flinched || ev.evolving){
        meHp = ev.meHp; foeHp = ev.foeHp;
        paintHP();
        if (ev.flinched) floatText(src, '畏缩', '', 'pill', 8);
        else {
          const trigger = ev.itemTriggers?.[0];
          if (trigger) floatText(src, trigger.name, '', 'pill item', -4);
          if (ev.dmg) floatText(src, '−' + ev.dmg, '#c0392b', '', 14);
          const heals = ev.itemTriggers.filter(t => t.kind === 'heal');
          if (heals.length && ev.healDmg) floatText(src, '+' + ev.healDmg, '#2f9e63', 'heal', 14);
        }
        stepTimer = setTimeout(next, T_GAP);
        return;
      }
      const color = fxColor(ev.atkType);
      if (src){
        src.style.setProperty('--fx-color', color);
        src.classList.add('turn');
        if (!REDUCE) src.classList.add(mine ? 'lunge-u' : 'lunge-d');
        if (ev.moveName && ev.moveName !== '普通攻击') floatText(src, ev.moveName, '', 'pill', -6);
      }
      setTimeout(() => {
        if (!isPlaying()) return;
        if (src) src.classList.remove('lunge-u', 'lunge-d');
        meHp = ev.meHp; foeHp = ev.foeHp;
        paintHP();
        if (dst){
          const heavy = !!(ev.crit || ev.mult >= 2);
          if (ev.miss){
            if (!REDUCE){
              dst.classList.add('dodge');
              setTimeout(() => dst.classList.remove('dodge'), 380);
            }
            floatText(dst, '闪避', '', 'pill', 10);
          } else if (ev.mult === 0){
            shieldFx(dst, 'immune');
            floatText(dst, '属性免疫', '', 'pill immune', 8);
          } else {
            if (ev.guarded){
              const sType = ev.shieldType || 'guard';
              shieldFx(dst, sType);
              const sLabel = sType === 'item' ? '道具守护' : sType === 'resist' ? '属性抵抗' : `减伤 ${percent(ev.defReduction)}`;
              floatText(dst, sLabel, '', 'pill ' + (sType === 'item' ? 'item' : 'shield'), -6);
            }
            if (ev.dmg > 0){
              splash(dst, color, heavy);
              strikeFx(dst, color, ev.physical, heavy);
              const hitCls = REDUCE ? 'hit-static' : (heavy ? 'hit-heavy' : 'hit');
              dst.classList.add(hitCls);
              setTimeout(() => dst.classList.remove(hitCls), REDUCE ? 420 : (heavy ? 400 : 340));
              const prefix = ev.crit ? '会心 ' : (ev.mult >= 2 ? '绝佳 ' : '');
              const dmgCls = heavy ? 'super' : (ev.mult > 0 && ev.mult <= 0.5 ? 'resist' : '');
              const dmgColor = heavy ? '#c0392b' : (mine ? '#c0392b' : '#2f9e63');
              floatText(dst, prefix + '−' + ev.dmg, dmgColor, dmgCls, 14);
              hpBox[mine ? 'foe' : 'me'].classList.add('shake');
              setTimeout(() => hpBox[mine ? 'foe' : 'me'].classList.remove('shake'), 320);
              if (heavy && !REDUCE){
                stage.classList.add('quake');
                setTimeout(() => stage.classList.remove('quake'), 280);
              }
            } else {
              floatText(dst, '无伤害', '#7d7282', '', 10);
            }
          }
          if (ev.targetHealDmg) floatText(dst, '+' + ev.targetHealDmg, '#2f9e63', 'heal', 28);
        }
        const firstTrigger = (ev.itemTriggers || []).find(t => t.kind !== 'guard');
        if (firstTrigger){
          const ownerEl = firstTrigger.side === ev.side ? src : dst;
          if (ownerEl) floatText(ownerEl, firstTrigger.name, '', 'pill item', 30);
        }
        if (ev.recoilDmg + ev.reflectDmg) floatText(src, '−' + (ev.recoilDmg + ev.reflectDmg), '#c0392b', '', 14);
        if (ev.healDmg) floatText(src, '+' + ev.healDmg, '#2f9e63', 'heal', 14);
        if (src) src.classList.remove('turn');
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
  const openBattle = guard(hasBattleTeam, TEAM_UNLOCK_HINT, () => {
    go('对战', buildEntry);
    syncNickname();
  });
  const openLineup = guard(hasBattleTeam, TEAM_UNLOCK_HINT, () => go('阵型', buildLineup));
  const openRank = guard(rankUnlocked, '2 级解锁排行榜', () => {
    go('排行榜', buildRank);
    syncNickname();
  });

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

  /* 仅 ?pokeDebug 下可用：按「宝可梦键|道具键」跑一场模拟，回传道具触发文本 */
  if (location.search.indexOf('pokeDebug') >= 0){
    window.__pokeDebugSim = (meSpecs, foeSpecs, lv) => {
      const mk = list => (list || []).map(spec => {
        const [k, it, sk] = String(spec).split('|');   // 宝可梦键|道具键|技能键
        return cardOf(k, 0, sk || '', it || '');
      }).filter(Boolean);
      const meCards = mk(meSpecs), foeCards = mk(foeSpecs);
      const res = simulate(meCards, foeCards, lv || 60, lv || 60);
      const texts = [];
      for (const e of res.turnEndEvents || []) for (const t of e.itemTriggers || []) texts.push(t.text);
      for (const r of res.rounds || []) for (const e of r.events || []) for (const t of e.itemTriggers || []) texts.push(t.text);
      return {rounds: (res.rounds || []).length, roundsPlayed: res.roundsPlayed, result: res.result, texts: [...new Set(texts)],
        meHp: res.meHp, foeHp: res.foeHp, maxRound: MAX_ROUND,
        probe: meCards.map(c => ({key: c.key, item: c.itemKey, effect: c.item && c.item.effectType}))};
    };
  }

  window.__pokeBattle = {
    open: openBattle,
    openRank,
    openLineup,
    startMatch, simulate, ensureLineup, hpFor, effectiveness, validateName,
    pvp: () => pvp,
    setLineup(keys){
      const team = activeLineup();
      team.lineup = slotKeys(keys);
      team.lineupInitialized = true;
      ensureLineup();
      savePvp();
      if (stack.length) paint();
    },
    setSkill(slot, key = ''){
      const changed = changeEquipment('skills', slot, key);
      if (changed && stack.at(-1)?.build === buildLineup) paint();
      return changed;
    },
    setItem(slot, key = ''){
      const changed = changeEquipment('items', slot, key);
      if (changed && stack.at(-1)?.build === buildLineup) paint();
      return changed;
    },
    setName,
    card: cardOf,
    back
  };
})();
