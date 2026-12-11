/* ================= 宝可梦扩展：阵型 / 排行榜 / 实时匹配对战 =================
   依赖外层作用域：save、levelShown、VERS、MON
   等级与能力值统一走 window.__pokeMon，卡面、阵型和对战使用同一数据
   战斗：竖版战场（我方在下、对手在上）+ 出手顺序标记 + 属性克制
*/
(function(){
  const PVP_KEY = 'poke-pvp-v1';
  /*__RANK_REWARDS__*/
  const MATCH_URL = window.__POKECARD_PVP_URL__ || 'wss://pvp.262522.xyz/pokemon-pvp';
  const S = window.__pokeMon || {};
  const STAT_CN = S.STAT_CN || ['HP', '攻击', '防御', '特攻', '特防', '速度'];
  const WIN_PTS = 3, DRAW_PTS = 1, MAX_ROUND = 10;
  const BATTLE_PACKS = {win: 4, draw: 2, lose: 1};
  const TEAM_BST_LIMIT = 1650;
  const BST_HINT = `阵容种族值总和不能超过 ${TEAM_BST_LIMIT}`;
  /* 每日前 5 场：每场结算额外送 1 包，高级球 90% / 究极球 9% / 大师球 1%，大师球每天最多 1 张 */
  const DAILY_BATTLES = 5;
  const TEAM_SIZE = 3;
  const MATCH_TIMEOUT = 8000;
  const MATCH_START_DELAY = 1000, SKIP_DELAY = 5000;
  const TEAM_UNLOCK_HINT = '收集至少 3 只宝可梦后解锁对战';
  const TEAM_READY_HINT = '请上阵 3 只宝可梦后再开始匹配';
  const T_LUNGE = 400, T_GAP = 340;
  const PROTECTION_LEVEL_CUTOFF = 120;
  const LEVEL_GAP_LIMIT = 60;
  const PROTECTION_SCALE = 1000;
  function levelProtection(attackerLevel, defenderLevel){
    if (defenderLevel >= PROTECTION_LEVEL_CUTOFF) return 0;
    const gap = Math.max(0, Math.min(LEVEL_GAP_LIMIT, attackerLevel - defenderLevel));
    return Math.round(gap * 4.5 * (1 - defenderLevel / PROTECTION_LEVEL_CUTOFF));
  }
  function defenseReduction(defense){
    return Math.min(400, Math.max(0, defense)) / 500;
  }
  const defenseMultiplier = defense => 1 - defenseReduction(defense);
  const percent = ratio => `${Math.round(ratio * 100)}%`;
  const defensePercent = defense => percent(defenseReduction(defense));
  const protectionPercent = protection => percent(protection / PROTECTION_SCALE);
  const REDUCE = (() => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e){ return false; } })();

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
  const slotNatures = list => emptyLineup().map((_, i) => normalizeBattleNature(Array.isArray(list) ? list[i] : undefined));
  const LINEUP_PRESETS = 3;
  const normalizeLineup = (raw, index) => ({
    lineup:slotKeys(raw?.lineup).map(S.canonicalLineupKey), skills:emptyLineup().map((_, i) => raw?.skills?.[i] || ''), items:slotKeys(raw?.items),
    natures:slotNatures(raw?.natures), megaChoices:slotKeys(raw?.megaChoices),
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
      formPreview: raw.formPreview === true,
      points: Number(raw.points) || 0,
      rankSeason: Number.isSafeInteger(raw.rankSeason) ? raw.rankSeason : 0,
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
  if (legacyPokemonEditionKeys) savePvp();

  /* ---------------- 每日对战奖励 ---------------- */
  const dailyKey = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  function dailyState(){
    const today = dailyKey();
    if (!pvp.daily || pvp.daily.day !== today){
      pvp.daily = {day: today, battles: 0, masters: 0};
    }
    return pvp.daily;
  }
  /*__NICKNAME_POLICY__*/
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
    if (label) {
      label.classList.toggle('notr', Boolean(pvp.name));
      label.textContent = nameOf();
    }
    if (stack.at(-1)?.build === buildRank) paint();
    if (changed && reset) pokeToast('昵称已重置，请设置合规昵称');
    else if (changed && message.nameAllocated) pokeToast(`服务端已分配昵称 ${pvp.name}`);
    else if (pending) pokeToast('名称已保存');
  }

  /* ---------------- 卡 → 战斗数据 ---------------- */
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  }[ch]));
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
  function cardOf(key, level, selection = '', itemKey = '', natureIndex = DEFAULT_BATTLE_NATURE, megaChoice = ''){
    if (!isMonKey(key) || typeof S.info !== 'function') return null;
    const canonical = canonicalPokemonKey(key);
    const m = canonical && S.info(canonical,level);
    if (!m || m.dexOnly || Number(m.id) !== keyId(key)) return null;
    natureIndex = normalizeBattleNature(natureIndex);
    const skillKey = S.firstMatchingSkill(selection,key => S.canLearn(m,moveInfo(key)));
    const skill = moveInfo(skillKey), item = itemInfo(itemKey);
    const {mega,gmax} = battleFormOptions(m,item,skill);
    const card = {...m,key:canonical,stats:battleNatureStats(m.stats,natureIndex),natureIndex,
      skillKey,skill,itemKey:isItemKey(itemKey) ? itemKey : '',item};
    const loadForm = form => {
      const key = canonicalMonKey(form.id);
      return battleFormStats(card,{...S.info(key,m.level),key,formKey:form.key});
    };
    const megaForms = mega.map(loadForm);
    return {...card,evolution:gmax ? loadForm(gmax) : null,megaForms,megaChoice:preferredMegaForm(megaForms,megaChoice)?.key ?? ''};
  }

  const lvOf = () => (levelShown.lv || save.level.lv || 1);
  const HP_EARLY_LEVEL = 150;
  const battleHpStat = card => card.stats?.[0] || 0;
  const teamHpStat = mons => mons.reduce((sum, card) => sum + battleHpStat(card), 0);
  const hpScale = lv => 1.45 + 0.80 * Math.min(HP_EARLY_LEVEL, lv) / HP_EARLY_LEVEL;
  const scaledTeamHp = (lv, hp) => Math.max(1, Math.round(hp * hpScale(lv)));
  const hpFor = (lv, mons = []) => scaledTeamHp(lv, teamHpStat(mons));
  const nameplate = (c, name = c.name) => `<span class="poke-nameplate"><span class="poke-name">${esc(name)}</span></span>`;
  const atkOf = c => Math.max(c.stats[1], c.stats[3]);
  const isPhysical = c => c.stats[1] >= c.stats[3];
  const typeName = type => TYPE_CN[type] || type || '';
  function typeColorStyle(type){
    const color = S.TYPE_COLOR?.[type];
    return /^#[\da-f]{3,8}$/i.test(color) ? ` style="--po-type-color:${color}"` : '';
  }
  /* 属性标签通过 (t => typeTag(t)) 遍历，避免把下标当成标签文字。 */
  function typeTag(type, label = typeName(type)){
    return `<span class="po-tag po-type"${typeColorStyle(type)}>${esc(label)}</span>`;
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
    .po-bar .po-evolution-btn{min-height:38px;padding:0 10px;border-color:#dbc8df;background:#f5edf6;color:#50375d;white-space:nowrap}
    .po-bar .po-evolution-btn:hover{background:#ebdfef}
    .po-bar .po-evolution-btn:focus-visible{outline:2px solid #78468c;outline-offset:2px}
    .po-bar .po-evolution-btn[hidden],.po-form-preview-toggle[hidden]{display:none}
    .po-form-preview-toggle{display:flex;align-items:center;gap:5px;flex:none;max-width:144px;
      font-size:11px;font-weight:750;line-height:1.25;color:#50375d;cursor:pointer;white-space:nowrap}
    .po-form-preview-toggle input{margin:0;accent-color:#78468c;flex:none}
    .po-form-preview-toggle input:focus-visible{outline:2px solid #78468c;outline-offset:2px}
    .po-form-preview-toggle.is-battle-home{min-height:34px;padding:4px 8px;
      border:1px solid #dbc8df;border-radius:9px;background:#fff}
    .po-form-preview-toggle.is-battle-home:has(input:checked){background:#f0e5f5;border-color:#b393bf}
    @media(max-width:370px){.po-bar{padding-inline:8px;gap:5px}.po-bar h2{font-size:17px}
      .po-bar .po-evolution-btn{padding-inline:5px}.po-form-preview-toggle{max-width:96px}}
    .po-form-stats{display:grid;gap:3px;min-width:0;width:100%}
    .po-form-title{display:block;color:#65367b;font-size:11px;font-weight:800;line-height:1.2}
    .po-form-stats + .po-form-stats{margin-top:5px;padding-top:5px;border-top:1px solid var(--pline)}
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
    .po-lineup-card{position:relative;display:grid;grid-template-columns:minmax(0,1fr) minmax(98px,31%);gap:2px 10px;padding:12px 11px}
    .po-lineup-card.is-dia{border-color:#78c8f599;background:linear-gradient(150deg,#fbfeff,#f1f7ff 48%,#f6f0ff);
      box-shadow:0 12px 24px -18px #3f8fe099,inset 0 1px 0 #fff}
    .po-slot-badge{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:6px;
      background:#221b25;color:#f6e6bd;font-size:10px;font-weight:900;flex:none;font-variant-numeric:tabular-nums}
    .po-slot-empty{min-height:82px;justify-content:center;border:1.5px dashed #b8873f66;background:#fffdf8a0;font-weight:800;color:#7a5b28;cursor:pointer}
    .po-slot-empty:hover{background:#fff8e6;border-color:#b8873faa}
    .po-lineup-main{display:flex;flex-direction:column;min-width:0}
    .po-lineup-stats{margin-top:auto;padding-top:7px}
    .po-lineup-head{display:flex;align-items:center;gap:9px}
    .po-lineup-portrait{position:relative;flex:none}
    .po-lineup-main img{width:60px;height:60px;object-fit:contain;flex:none;border-radius:11px;padding:3px;box-sizing:border-box;
      background:radial-gradient(circle at 50% 42%,#fff,#efe6d5 85%);border:1px solid #221b2512}
    .po-lineup-card.is-dia .po-lineup-main img{background:radial-gradient(circle at 50% 40%,#fff,#dff2ff 82%);border-color:#6ec3f580}
    .po-lineup-portrait img{display:block}
    .po-lineup-portrait .po-tag{position:absolute;right:2px;bottom:2px;padding:1px 3px;font-size:8px}
    .po-lineup-identity{display:grid;gap:3px;flex:1;min-width:0}
    .po-lineup-info-row{display:flex;align-items:center;gap:4px;min-width:0;white-space:nowrap}
    .po-lineup-info-row .po-type{flex:none;padding-inline:4px}
    .po-lineup-name{font-size:14px;font-weight:900;letter-spacing:.02em;color:#1d1522}
    .po-lineup-name,.po-lineup-details .po-lineup-info-row>span{min-width:0;overflow:hidden;text-overflow:ellipsis}
    .po-lineup-details{display:grid;gap:3px;margin-top:6px;color:#514855;font-size:11px}
    .po-lineup-bst{color:var(--pmut);font-size:9px;font-weight:700;white-space:nowrap}
    .po-unit-meta{display:flex;align-items:center;flex-wrap:wrap;gap:2px 4px;min-width:0;max-width:100%;color:#514855;font-size:11px}
    .po-meta-divider{flex:none;color:#8b808b}
    .po-unit-level{flex:none;font-weight:850}
    .po-unit-generation,.po-unit-nature{min-width:0;overflow-wrap:anywhere}
    .po-unit-meta .poke-ability-tag{min-width:0;flex:0 1 auto}
    .po-tag.dia{background:linear-gradient(120deg,#dff4ff,#efe4ff);color:#205b99;border:1px solid #80c9f588}
    .po-unit-actions{grid-column:1/-1;display:flex;align-items:stretch;flex-wrap:nowrap;gap:5px}
    .po-unit-actions .po-mini-btn{min-width:0;padding-inline:clamp(5px,1.8vw,9px);white-space:nowrap}
    .po-equip-slots{display:grid;align-content:start;grid-template-rows:auto auto auto;gap:5px}
    .po-equip-slot,.po-mini-btn{border:1px solid var(--pline);border-radius:10px;background:#fffdf8;color:inherit;cursor:pointer;transition:transform .14s ease,border-color .14s ease,background .14s ease}
    .po-equip-slot{position:relative;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;gap:3px;padding:23px 8px 7px;text-align:left;min-width:0;min-height:44px}
    .po-equip-slot.skill,.po-equip-slot.nature{min-height:40px;padding:4px 6px;gap:2px}
    .po-equip-slot.skill .po-equip-label,.po-equip-slot.nature .po-equip-label{position:static}
    .po-equip-slot.nature{border-color:#8c6eab66;background:#f2ebf8}
    .po-equip-slot.empty{border-style:dashed;border-color:#221b2530;background:#ffffff78;align-items:center;color:#7d7282}
    .po-equip-slot.item.filled{border-color:#c8933b66;background:linear-gradient(155deg,#fffdf6,#fbf1dc)}
    .po-equip-slot.item.filled .po-equip-name{background:#684432;color:#fff7ed}
    .po-equip-slot.unavailable,.po-match-name.unavailable,.mt-eq-dot.unavailable{filter:grayscale(1);opacity:.65}
    .po-equip-slot.skill.filled{--po-type-color:#a8a878;background:#f5efe2;
      background:color-mix(in srgb,var(--po-type-color) 13%,#fffaf4);border-color:color-mix(in srgb,var(--po-type-color) 44%,#ede4db)}
    .po-equip-slot.skill.filled .po-equip-name{background:#e5d9cb;background:color-mix(in srgb,var(--po-type-color) 56%,#fff9f0);color:#251c22}
    .po-equip-slot.skill .po-equip-name{display:inline-flex;align-items:center;gap:4px;box-sizing:border-box}
    .po-equip-slot.skill .po-skill-icon{width:14px;height:14px}
    .po-equip-slot:focus-visible,.po-skill-entry:focus-visible{outline:2px solid #77508e;outline-offset:2px}
    .po-equip-slot:active,.po-mini-btn:active{transform:scale(.97)}
    .po-equip-slot img,.po-item-icon,.po-skill-icon{width:22px;height:22px;object-fit:contain;flex:none}
    .po-equip-slot strong{min-width:0;font-size:11.5px;line-height:1.25;overflow-wrap:anywhere}
    .po-equip-slot small{overflow-wrap:anywhere;color:var(--pmut);font-size:10px;line-height:1.3}
    .po-equip-slot .po-row{gap:4px;width:100%;min-width:0}
    .po-equip-name{display:inline-block;max-width:100%;padding:3px 4px;border-radius:5px}
    .po-equip-label{position:absolute;top:7px;left:8px;font-size:9px;font-weight:900;line-height:1.2;letter-spacing:.08em;padding:1px 5px;border-radius:5px;background:#221b250e;color:#5c5566}
    .po-equip-slot.item.filled .po-equip-label{background:#b8873f1f;color:#8a5a12}
    .po-lineup-card .po-equip-slots{gap:4px}
    .po-lineup-card .po-equip-slot.item{padding:4px 6px;gap:2px}
    .po-lineup-card .po-equip-slot.item .po-equip-label{position:static}
    .po-lineup-card .po-equip-slot.item .po-row{gap:3px}
    .po-lineup-card .po-equip-slot.item .po-item-icon{width:17px;height:17px}
    .po-lineup-card .po-equip-slot.item .po-equip-name{padding:2px 3px}
    .po-equip-effect{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
    .po-nature-preview{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2px 6px;font-variant-numeric:tabular-nums}
    .po-nature-preview span{min-width:0;overflow-wrap:anywhere}
    .po-mini-btn{min-height:28px;padding:3px 9px;font-size:11px;font-weight:700}
    .po-slot-menus{display:flex;gap:6px}
    .po-slot-menu{position:relative}
    .po-slot-menu summary{display:flex;align-items:center;gap:6px;white-space:nowrap;list-style:none}
    .po-slot-menu summary::-webkit-details-marker{display:none}
    .po-slot-menu summary::after{content:"";width:5px;height:5px;border:solid currentColor;border-width:0 1px 1px 0;transform:translateY(-1px) rotate(45deg)}
    .po-slot-menu[open] summary{background:#f3e9f8;border-color:#aa80b7}
    .po-slot-menu-options{position:absolute;z-index:1;top:calc(100% + 4px);right:0;min-width:124px;width:max-content;max-width:160px;display:grid;gap:2px;padding:4px;border:1px solid #cbbacf;border-radius:10px;background:#fffdf8;box-shadow:0 6px 16px #3020372b}
    .po-slot-menu-options button{min-height:32px;padding:4px 7px;border:0;border-radius:6px;text-align:left;background:transparent;color:#322438;font:inherit;font-size:11px;cursor:pointer}
    .po-slot-menu-options button:hover{background:#f3e9f8}
    .po-slot-menu-options button[aria-pressed="true"]{background:#eeddf6;color:#512060;font-weight:800}
    .po-lineup-card:has(.po-slot-menu[open]){z-index:1}
    .po-type{box-shadow:inset 0 -2px var(--po-type-color,transparent)}
    .po-pick-filters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 8px}
    .po-line:disabled{opacity:.48}
    .po-lineup-card .po-lineup-combat{grid-column:1/-1;flex-wrap:nowrap;gap:clamp(5px,2vw,12px);
      padding:3px clamp(4px,1.5vw,8px);border-radius:7px;background:#ede4f3;color:#4d3659;
      font-size:clamp(10px,2.6vw,11px);overflow-x:auto}
    .po-lineup-combat + .po-unit-actions{margin-top:2px}
    #poNameEditor[hidden]{display:none}
    .po-name-rule{margin:6px 0 0;font-size:11px;line-height:1.6;color:#7d7282}
    .po-name-rule b{color:#b3541e;font-weight:800}
    @media(max-width:390px){.po-lineup-head{gap:6px}.po-lineup-portrait img{width:46px;height:46px}}

    /* ---------- 对战首页 ---------- */
    .po-trainer-card{margin-bottom:10px;background:var(--paper-tex,none),var(--pp)}
    .po-team-sheet{margin-top:10px}
    .po-team-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:7px}
    .po-team-head h3{margin:0;font-size:14px;font-weight:850}
    .po-entry-actions{margin-top:12px}
    .po-entry-actions .po-btn:not(.ghost){color:#fff2d0;background:linear-gradient(180deg,#3c304e,#231a31);
      box-shadow:inset 0 0 0 1px #d9b97a82,0 8px 14px -10px #271c388c}
    .po-trainer-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
    .po-trainer-id{display:flex;align-items:center;gap:6px;max-width:100%;white-space:nowrap}
    .po-trainer-name{font-size:17px;font-weight:900;letter-spacing:.02em;color:#1d1424}
    .po-lv-badge{display:inline-flex;align-items:center;padding:2px 8px;border-radius:9px;
      background:linear-gradient(120deg,#2e2336,#483754);color:#f9e4ab;font-size:11.5px;font-weight:900;font-variant-numeric:tabular-nums}
    .po-edit-btn{width:28px;height:28px;padding:0;display:grid;place-items:center;border-radius:8px;font-size:13px;
      background:#ffffffd0;border-color:#c0934866;color:#7a5314}
    .po-kpi-strip{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px}
    .po-kpi{display:inline-flex;align-items:center;gap:4px;max-width:100%;padding:3px 9px;border-radius:9px;font-size:11px;font-weight:700;white-space:nowrap;
      background:#ffffffcc;border:1px solid #221b2514;color:#5c5566;font-variant-numeric:tabular-nums}
    .po-record{flex-wrap:wrap}
    .po-record b{display:flex;flex-wrap:wrap;gap:2px 4px;min-width:0}
    .po-kpi b{color:#1d1424;font-weight:900}
    .po-kpi.gold{background:linear-gradient(120deg,#fff6df,#fce9bc);border-color:#d8a34970;color:#7c4d0e}
    .po-kpi.gold b{color:#8a4300}
    .po-hp-summary{display:flex;align-items:baseline;justify-content:space-between;gap:4px 8px;flex-wrap:wrap;margin-top:9px;
      padding-top:8px;border-top:1px solid var(--pline)}
    .po-hp-big{font-size:15px;font-weight:900;color:#1d6e41;font-variant-numeric:tabular-nums;letter-spacing:.02em}
    .po-hp-big small{font-size:11px;font-weight:700;color:#5c5566;margin-right:4px}
    .po-hp-meta{font-size:10.5px;color:#706578;font-variant-numeric:tabular-nums}
    .po-hp-summary>span,.po-team-head>*,.po-lineup-presets button{white-space:nowrap}
    @media(max-width:440px){
      .po-trainer-head,.po-trainer-id,.po-kpi-strip{gap:4px}
      .po-trainer-name{font-size:15px}
      .po-lv-badge,.po-kpi{padding-inline:5px}
    }
    .po-combat{display:flex;flex-wrap:wrap;gap:2px 8px;color:#5c5566;font-size:11px;line-height:1.45}
    .po-combat span{white-space:nowrap}
    .po-combat strong{color:var(--pink);font-weight:800;font-variant-numeric:tabular-nums}
    .po-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 8px}
    .po-stat{display:grid;grid-template-columns:23px minmax(0,1fr) 4ch;align-items:center;gap:2px;
      font-size:10px;color:#5c5566;white-space:nowrap;font-variant-numeric:tabular-nums}
    .po-stat b{font-weight:800;color:#221b25;text-align:right;font-variant-numeric:tabular-nums}
    .po-stat-track{position:relative;display:block;height:15px;border-radius:3px;background:#221b2514;
      overflow:hidden;container-type:inline-size}
    .po-stat-fill,.po-stat-delta{position:absolute;top:0;bottom:0}
    .po-stat-fill{left:0;width:var(--stat-common);background:linear-gradient(90deg,#b8873f,#e8c87a)}
    .po-stat-track.gain{--stat-color:#65a981;--stat-label:#17492d;--stat-bg:#edf8f0}
    .po-stat-track.loss{--stat-color:#cc6875;--stat-label:#762436;--stat-bg:#fceff0}
    .po-stat-delta{left:var(--stat-common);width:var(--stat-delta);background:var(--stat-color)}
    .po-stat-delta-value{position:absolute;top:1px;width:max-content;padding:0 1px;border-radius:2px;
      left:clamp(min(13px,50%),calc(var(--stat-common) + var(--stat-delta) / 2),max(calc(100% - 13px),50%));
      transform:translateX(-50%);
      background:var(--stat-bg);color:var(--stat-label);font-size:9px;font-size:min(9px,35cqi);
      font-weight:800;line-height:10px;font-variant-numeric:tabular-nums}
    .po-list{display:flex;flex-direction:column;gap:6px;margin-top:10px}
    .po-line{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:10px;background:#ffffffa8;
      border:1px solid var(--pline);font-size:12px;color:inherit;text-align:left;width:100%}
    .po-line.me{background:linear-gradient(90deg,#fff4d9,#fffaf0);border-color:#dcbd8499}
    .po-rank-head{justify-content:space-between;flex-wrap:wrap;gap:8px}
    .po-rank-head h3{margin:0;font-size:16px}
    .po-rank-head .po-btn{width:auto;height:36px;padding:0 12px;font-size:12px}
    .po-rank-clock{margin:8px 0 0;font-variant-numeric:tabular-nums}
    .po-rank-prizes{width:100%;border-collapse:collapse;color:inherit;text-align:left}
    .po-rank-prizes td,.po-rank-prizes th{padding:9px 6px;border-bottom:1px solid #78658066;font-size:13px}
    .po-rank-dialog-actions{display:flex;justify-content:flex-end;margin-top:16px}
    .po-rank-dialog-actions button{min-height:44px;padding:0 16px;border-radius:8px;border:1px solid #624967;
      color:#fffaf0;background:#49314f;font-weight:700;cursor:pointer}
    .po-rank-dialog-actions button:hover{background:#604069}
    .po-rank-dialog-actions button:focus-visible{outline:2px solid #78468c;outline-offset:2px}
    .po-rank-prizes td:last-child,.po-rank-prizes th:last-child{text-align:right}
    .po-line .rank{width:20px;font-weight:800;color:#a7772f;font-variant-numeric:tabular-nums;flex:none}
    .po-line .name{flex:1;font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .po-line .pts{font-weight:800;font-variant-numeric:tabular-nums;color:#a7772f;flex:none}
    .po-picker-card{flex:1;min-width:0;display:grid;gap:3px}
    .po-picker-card .po-row{gap:4px 8px;flex-wrap:wrap}
    .po-picker-card .po-nature-name{flex:0 1 auto}
    .po-picker-card .po-nature-name+small{margin-inline-start:auto}
    .po-skill-entry{display:grid;grid-template-columns:minmax(108px,2fr) minmax(0,3fr);grid-template-rows:auto 1fr;
      grid-template-areas:"identity grade" "identity description";align-items:start;gap:4px 10px;padding:9px 10px;cursor:pointer}
    .po-skill-entry:enabled:hover{border-color:#ab875e;background:#fffaf1}
    .po-skill-entry[aria-current="true"]{border-color:#a77b47;background:#fffaed}
    .po-skill-entry:disabled{cursor:default}
    .po-skill-identity{grid-area:identity;display:flex;align-items:flex-start;gap:8px;min-width:0}
    .po-skill-identity .po-skill-icon{margin-top:2px}
    .po-skill-name{min-width:0;font-size:12px;line-height:1.3;overflow-wrap:anywhere}
    .po-skill-meta{display:flex;align-items:flex-start;flex-wrap:wrap;gap:3px 5px}
    .po-skill-stats{display:grid;gap:2px}
    .po-skill-meta,.po-skill-state{font-size:11px;color:var(--pmut)}
    .po-skill-state:empty{display:none}
    .po-skill-badges{grid-area:grade;justify-self:end;display:flex;align-items:flex-start;gap:6px;margin:-9px -10px 0 0}
    .po-skill-quantity{padding:3px 6px;border-radius:0 9px 0 6px;background:#f0e6d9;color:#493e49;
      font-size:10px;font-weight:750;line-height:1.2;font-variant-numeric:tabular-nums;white-space:nowrap}
    .po-skill-entry .po-skill-grade{margin-top:9px;line-height:1;font-weight:850;letter-spacing:.05em;
      padding:4px 6px;border-radius:5px;background:#eae3dc;background:color-mix(in srgb,var(--gem,#75627a) 15%,#fffaf5);
      color:var(--gem-shadow,#4c3c53)}
    .po-skill-description{grid-area:description;min-width:0;border-inline-start:1px solid #dfd2c8;padding-inline-start:9px;
      color:#493e49;font-size:12px;line-height:1.45;overflow-wrap:anywhere}
    @media(max-width:360px){.po-skill-entry{grid-template-columns:minmax(92px,2fr) minmax(0,3fr);column-gap:7px}.po-skill-description{padding-inline-start:7px}}
    .po-picker-score{display:grid;justify-items:end;line-height:1.25;gap:1px}
    .po-picker-score small{font-size:10px;font-weight:600;color:#5c5566}
    .po-hp{height:8px;border-radius:4px;background:#221b2514;overflow:hidden;margin-top:6px}
    .po-hp i{display:block;height:100%;width:100%;background:linear-gradient(90deg,#3fae6a,#8fd8a8);transition:width .35s ease}
    .po-hp.foe i{background:linear-gradient(90deg,#c0392b,#f08a7a)}
    .po-mons{display:flex;flex-direction:column}
    .po-mon{display:grid;grid-template-columns:46px 1fr;gap:3px 10px;align-items:center;padding:7px 9px;border-radius:11px;
      padding-inline:0;background:transparent}
    .po-mon.has-gear{grid-template-columns:46px minmax(0,1fr) minmax(64px,25%)}
    .po-mon + .po-mon{border-top:1px solid var(--pline);border-radius:0}
    .po-mon.is-dia .po-nm b{color:#3b346b}
    .po-mon img{width:46px;height:46px;object-fit:contain;grid-row:span 2;border-radius:9px;padding:2px;box-sizing:border-box;
      background:radial-gradient(circle at 50% 42%,#fff,#efe7d7 86%)}
    .po-mon .po-nm{display:grid;gap:3px;min-width:0}
    .po-mon-heading{display:flex;flex-wrap:wrap;align-items:center;gap:3px 5px;min-width:0}
    .po-mon-heading b{min-width:0;font-size:13px;font-weight:900;color:#1d1522;overflow-wrap:anywhere}
    .po-mon-heading .poke-name{white-space:normal;overflow-wrap:anywhere}
    .po-mon .po-unit-meta>span,.po-mon .po-unit-meta>strong{white-space:nowrap}
    .po-mon .po-num{grid-column:2;min-width:0}
    .po-mon .po-match-gear{grid-column:3;grid-row:1 / span 2}
    .po-match-gear{display:grid;grid-template-rows:repeat(2,minmax(14px,auto));justify-items:end;align-content:center;gap:3px;min-width:0}
    .po-match-gear .po-match-name{max-width:100%;border-radius:5px;padding:2px 5px;font-size:10.5px;font-weight:800;
      line-height:1.2;text-align:right;overflow-wrap:anywhere}
    .po-match-gear .item{grid-row:1;color:#fff7ed;background:#684432}
    .po-match-gear .skill{grid-row:2;color:#251c22;background:#e5d9cb;background:color-mix(in srgb,var(--po-type-color,#a8a878) 42%,#fff9f0)}
    @media(max-width:440px){
      .po-mon.has-gear{grid-template-columns:46px minmax(0,1fr)}
      .po-mon .po-match-gear{grid-column:2;grid-row:auto;display:flex;flex-wrap:wrap;justify-content:flex-start}
    }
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
    .mt-unit>b{max-width:100%;font-size:10.5px;font-weight:900;line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .mt-unit .po-stats{width:100%;grid-template-columns:minmax(0,1fr);gap:2px}
    .mt-unit .mt-sub{max-width:100%;display:flex;gap:3px;align-items:center;justify-content:center;
      font-size:8.5px;color:var(--pmut);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden}
    .mt-unit-types{display:flex;align-items:center;justify-content:center;gap:2px;min-height:15px;max-width:100%}
    .mt-unit .po-unit-meta{justify-content:center;gap:2px;font-size:8px}
    .mt-unit .poke-ability-tag{min-height:15px;padding:1px 4px;font-size:9px;text-align:center}
    .mt-unit .po-unit-meta .poke-ability-tag{font-size:8px;padding-inline:3px}
    .mt-unit .mt-eq-dots{display:flex;gap:3px;margin-top:1px}
    .mt-unit .mt-eq-dot{font-size:7.5px;font-weight:900;padding:0 4px;border-radius:4px;line-height:13px;background:#4874d118;color:#2c54a8}
    .mt-unit .mt-eq-dot.it{background:#b8873f20;color:#8a5a12}
    .mt-match-summary{width:100%;display:grid;grid-template-columns:36px minmax(0,1fr);align-items:center;gap:3px;min-height:48px}
    .mt-match-summary .mt-art{width:36px;height:40px}
    .mt-match-summary img{width:34px;height:36px}
    .mt-match-summary .po-match-name{font-size:9.5px;padding:2px 3px}
    @media(max-width:360px){.mt-match-summary{grid-template-columns:30px minmax(0,1fr)}.mt-match-summary .mt-art{width:30px}.mt-match-summary img{width:28px}}
    .mt-unit .mon-level{flex:none;font-size:8px;font-weight:850;color:#5c5566}
    .mt-unit .ord{position:absolute;left:3px;top:3px;width:16px;height:16px;border-radius:8px;background:#221b25;color:#f6e6bd;
      font-size:9px;font-weight:900;line-height:16px;text-align:center;opacity:0;transform:scale(.4);
      transition:transform .16s,opacity .16s;z-index:2}
    .mt-unit .ord.on{opacity:1;transform:scale(1)}
    .mt-unit.is-dynamax{border-color:#d44280;background:linear-gradient(145deg,#fff5fa,#ffd9eb);box-shadow:inset 0 0 14px #d442802b}
    .mt-unit.is-dynamax .mt-art img{transform:scale(1.2);filter:drop-shadow(0 0 5px #e95299ab)}
    .mt-unit.is-mega{border-color:#a06d21;box-shadow:inset 0 0 14px #a06d213b}
    .mt-unit.form-shift .mt-art{animation:mt-form-shift .44s steps(5,end) both}
    @keyframes mt-form-shift{0%{transform:scale(.8);filter:brightness(1.7)}38%{transform:scale(1.22);filter:brightness(1.3)}100%{transform:scale(1);filter:none}}
    .mt-dynamax-timer{position:absolute;right:2px;top:2px;z-index:3;color:#fff;background:#942450;border-radius:4px;padding:2px 4px;font-size:8px;font-weight:800;font-variant-numeric:tabular-nums}
    .mt-status-list{position:absolute;left:3px;bottom:3px;z-index:3;display:flex;gap:1px;max-width:65%;overflow:hidden}
    .mt-status-list span,.mt-status-fx{display:grid;place-items:center;background:var(--status-color);color:#fff;font-weight:900}
    .mt-status-list span{border-radius:4px;font-size:8px;min-width:12px;height:12px}
    .mt-status-fx{position:absolute;pointer-events:none;z-index:5;inset:12%;border-radius:50%;font-size:19px;box-shadow:0 0 7px var(--status-color);animation:mt-status-frame .48s steps(5,end) both}
    .mt-status-fx[data-status="freeze"]{border-radius:15%;animation-name:mt-ice-frame}
    .mt-status-fx[data-status="sleep"],.mt-status-fx[data-status="yawn"]{animation-name:mt-sleep-frame}
    .mt-status-fx[data-status="burn"]{animation-name:mt-burn-frame}
    @keyframes mt-status-frame{0%{transform:scale(.45) rotate(-15deg);opacity:0}32%{transform:scale(1.06);opacity:1}100%{transform:scale(1.26) rotate(18deg);opacity:0}}
    @keyframes mt-ice-frame{0%{transform:scale(.35);opacity:0}42%{transform:scale(1.15);opacity:1}80%{transform:scale(1);opacity:.65}100%{transform:scale(1.22);opacity:0}}
    @keyframes mt-sleep-frame{0%{transform:translate(0,10px) scale(.65);opacity:0}38%{opacity:1}100%{transform:translate(9px,-14px) scale(1.1);opacity:0}}
    @keyframes mt-burn-frame{0%{transform:translateY(10px) scaleX(.8);opacity:0}34%{transform:scale(1.1);opacity:1}100%{transform:translateY(-12px) scale(.8,1.3);opacity:0}}
    .mt-skill-banner{position:absolute;top:35%;left:4%;right:4%;z-index:12;padding:8px;text-align:center;pointer-events:none;
      color:#fff9e7;font-size:15px;font-weight:900;text-shadow:0 1px 3px #17121f;background:linear-gradient(90deg,transparent,#201628 14%,var(--skill-color) 50%,#201628 86%,transparent);
      animation:mt-skill-banner .5s ease-out both}
    .mt-skill-banner[hidden],.mt-dynamax-timer[hidden]{display:none}
    @keyframes mt-skill-banner{0%{opacity:0;transform:translateX(-12px)}18%,77%{opacity:1;transform:translateX(0)}100%{opacity:0;transform:translateX(8px)}}
    .mt-attack-trail{position:absolute;z-index:7;pointer-events:none;height:7px;border-radius:50%;transform-origin:0 50%;
      background:linear-gradient(90deg,transparent,var(--fx-color) 68%,#fff);box-shadow:0 0 7px var(--fx-color);animation:mt-trail .36s ease-out both}
    .mt-attack-trail.special{height:12px;background:linear-gradient(90deg,transparent,var(--fx-color) 55%,#fff);box-shadow:0 0 11px var(--fx-color)}
    @keyframes mt-trail{0%{transform:rotate(var(--theta)) scaleX(.15);opacity:0}32%{opacity:.9}74%{transform:rotate(var(--theta)) scaleX(1);opacity:1}100%{transform:rotate(var(--theta)) scaleX(1);opacity:0}}
    .mt-unit.turn{box-shadow:0 0 0 2px var(--fx-color,#dcbd84),0 10px 20px -12px var(--fx-color,#b8873f);z-index:4}
    .mt-unit[data-shield-type]{box-shadow:0 0 0 2px #6688b8}
    .mt-unit[data-shield-type="item"]{box-shadow:0 0 0 2px #d89b38}
    .mt-unit[data-shield-type="immune"]{box-shadow:0 0 0 2px #8b76a8}
    .mt-unit.hit{animation:mt-hit .32s ease}
    .mt-unit.hit-heavy{animation:mt-hit-heavy .38s ease}
    .mt-unit.lunge-u{animation:mt-lunge-u .44s cubic-bezier(.25,.92,.3,1)}
    .mt-unit.lunge-d{animation:mt-lunge-d .44s cubic-bezier(.25,.92,.3,1)}
    .mt-unit.down{filter:grayscale(1) brightness(.95);opacity:.4}
    @keyframes mt-lunge-u{0%{transform:translate3d(0,0,0)}18%{transform:translate3d(0,5px,0) scale(.96)}42%{transform:translate3d(0,-20px,0) scale(1.07)}100%{transform:translate3d(0,0,0)}}
    @keyframes mt-lunge-d{0%{transform:translate3d(0,0,0)}18%{transform:translate3d(0,-5px,0) scale(.96)}42%{transform:translate3d(0,20px,0) scale(1.07)}100%{transform:translate3d(0,0,0)}}
    @keyframes mt-hit{0%,100%{transform:translate3d(0,0,0)}22%{transform:translate3d(6px,0,0)}52%{transform:translate3d(-5px,0,0)}78%{transform:translate3d(3px,0,0)}}
    @keyframes mt-hit-heavy{0%,100%{transform:translate3d(0,0,0)}18%{transform:translate3d(-8px,2px,0) scale(.95)}44%{transform:translate3d(7px,-2px,0) scale(1.03)}72%{transform:translate3d(-4px,1px,0)}}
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
      .mt-slash,.mt-ring,.mt-shield-fx,.mt-stage.quake,.mt-unit.lunge-u,.mt-unit.lunge-d,.mt-unit.hit,.mt-unit.hit-heavy{animation:none!important}
      .mt-status-fx,.mt-unit.form-shift .mt-art,.mt-skill-banner,.mt-attack-trail{animation:none!important}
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
    .po-reward .rw-line{position:relative;flex:1;min-width:0;display:flex;align-items:center;flex-wrap:nowrap;gap:3px;
      overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:thin;font-size:10px;font-weight:800;color:#5c4525}
    .po-entry-actions + .po-reward .rw-line{flex-wrap:wrap;overflow:visible}
    .po-reward .rw-cell{flex:none;padding:1px 4px;border-radius:7px;background:#ffffffb0;border:1px solid #e0b35e40;color:#6b5124;white-space:nowrap}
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
    .po-rule-page p{margin:0 0 8px;font-size:12px;line-height:1.85;color:#4a4050}
    .po-rule-page p:last-child{margin-bottom:0}
    .po-rule-page b{color:#8a5a12;font-weight:800}
    `;
    document.head.appendChild(st);
  } catch (e){}

  /* ---------------- 覆盖层 + 页面栈 ---------------- */
  let overlay = null, body = null, titleEl = null, evolutionButton = null, previewToggle = null;
  const stack = [];

  function ensureOverlay(){
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'pokeOverlay';
    overlay.hidden = true;
    overlay.innerHTML = `<div class="po-bar"><button type="button" data-close>${icon('back')}返回</button><h2></h2>
      <button type="button" class="po-evolution-btn" id="poEvolutionGuide" aria-haspopup="dialog" hidden></button>
      <label class="po-form-preview-toggle" hidden><input type="checkbox"><span></span></label>
      <button type="button" class="po-help" id="poHelp" aria-label="规则说明" title="规则说明">${icon('help')}</button></div>`
      + '<div class="po-body"></div>';
    document.body.appendChild(overlay);
    body = overlay.querySelector('.po-body');
    titleEl = overlay.querySelector('.po-bar h2');
    evolutionButton = overlay.querySelector('#poEvolutionGuide');
    previewToggle = overlay.querySelector('.po-form-preview-toggle');
    previewToggle.firstElementChild.addEventListener('change', event => {
      pvp.formPreview = event.target.checked;
      savePvp();
      stack.at(-1).scroll = overlay.scrollTop;
      paint();
      previewToggle.firstElementChild.focus({preventScroll:true});
    });
    evolutionButton.addEventListener('click',()=>openEvolutionGuide());
    overlay.querySelector('[data-close]').addEventListener('click', back);
    overlay.addEventListener('pointerdown', event => {
      const menu = body.querySelector('.po-slot-menu[open]');
      if (menu && !menu.contains(event.target)) menu.open = false;
    });
    window.addEventListener('resize', () => {
      const menu = body.querySelector('.po-unit-actions-up .po-slot-menu[open]');
      if (!overlay.hidden && menu) fitSlotMenu(menu);
    });
    overlay.querySelector('#poHelp').addEventListener('click', () => {
      const top = stack[stack.length - 1];
      if (top && top.title === '规则说明'){ back(); return; }
      go('规则说明', buildRulesPage);
    });
    return overlay;
  }
  function paint(){
    const top = stack[stack.length - 1];
    if (top?.build !== buildRank){
      stopRankBoard();
      clearInterval(rankCountdownTimer);
      rankCountdownTimer = 0;
    }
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
    evolutionButton.hidden = top.build !== buildEntry;
    previewToggle.hidden = !(top.build === buildEntry || top.build === buildLineup || top.formPreview);
    previewToggle.classList.toggle('is-battle-home', top.build === buildEntry);
    previewToggle.firstElementChild.checked = pvp.formPreview;
    previewToggle.lastElementChild.textContent = tr('进化预览');
    evolutionButton.textContent = LANG === 'en' ? 'How to evolve' : tr('进化方法');
    body.innerHTML = '';
    top.build();
    overlay.scrollTop = top.scroll || 0;
  }
  document.addEventListener('langchange', () => {
    const top = stack.at(-1);
    if (top && [buildEntry, buildLineup].includes(top.build)) paint();
  });
  function go(title, build, opts){
    const cur = stack[stack.length - 1];
    if (cur) cur.scroll = overlay?.scrollTop || 0;
    if (opts && opts.replace && cur) stack.pop();
    stack.push({title, build, scroll: 0, formPreview:opts?.formPreview});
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
    // 只调整自动生成的初始阵容，已保存的阵容在匹配时校验上限。
    let guard = 0;
    while (!team.lineupInitialized && lineupBst(next) > TEAM_BST_LIMIT && guard++ < 12){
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
    const assigned = [];
    const skills = next.map((_, i) => {
      const mon = next[i] && next[i] === team.lineup[i] && cardOf(next[i]);
      const key = S.firstMatchingSkill(team.skills[i],key => skillCanEquip(mon,key,assigned));
      assigned.push(key);
      return key;
    });
    const assignedItems = [];
    const items = validated(team.items,isItemKey,S.itemInfo).map(key=>{
      if (!key || assignedItems.filter(assigned=>assigned === key).length >= S.equipmentCount(key)) return '';
      assignedItems.push(key);
      return key;
    });
    const sameSlot = (key,i) => key && key === team.lineup[i];
    const natures = next.map((key,i)=>sameSlot(key,i) ? normalizeBattleNature(team.natures[i]) : DEFAULT_BATTLE_NATURE);
    const megaChoices = next.map((key,i)=>sameSlot(key,i) ? team.megaChoices[i] : '');
    const changed = (list, before) => list.some((key, i) => key !== before?.[i]);
    if (initialized !== team.lineupInitialized || changed(next, team.lineup)
        || changed(skills, team.skills) || changed(items, team.items) || changed(natures, team.natures)
        || changed(megaChoices, team.megaChoices)){
      Object.assign(team, {lineup: next, lineupInitialized: initialized, skills, items, natures, megaChoices});
      savePvp();
    }
    return next;
  }
  const slotCard = (key, i) => {
    const {skills, items, natures, megaChoices} = activeLineup();
    return cardOf(key, undefined, skills[i], items[i], natures[i], megaChoices[i]);
  };
  const lineupCards = () => ensureLineup().map(slotCard).filter(Boolean);
  const equipment = {
    skills: {label: '技能', info: moveInfo, owned: () => typeof S.ownedMoves === 'function' ? S.ownedMoves() : []},
    items: {label: '道具', info: itemInfo, owned: () => typeof S.ownedItems === 'function' ? S.ownedItems() : []}
  };

  function skillCanEquip(mon, key, otherSlots){
    const skill = moveInfo(key);
    return S.canLearn(mon,skill) && (skill.base || otherSlots.filter(entry => entry === key).length < S.equipmentCount(key));
  }

  function changeEquipment(kind, slot, key){
    if (!Number.isInteger(slot) || slot < 0 || slot >= TEAM_SIZE || !ensureLineup()[slot]) return false;
    const team = activeLineup(), list = team[kind];
    const others = list.filter((_, i) => i !== slot);
    if (key){
      if (kind === 'skills'){
        if (!skillCanEquip(cardOf(team.lineup[slot]),key,others)) return false;
      } else {
        const item = itemInfo(key);
        const candidate = item && cardOf(team.lineup[slot],undefined,team.skills[slot],key);
        if (!candidate || battleItemRestriction(candidate,item)
            || others.filter(entry => entry === key).length >= S.equipmentCount(key)) return false;
      }
    }
    list[slot] = key;
    savePvp();
    return true;
  }

  function itemEffect(item, card){
    const restriction = card && battleItemRestriction(card,item);
    if (restriction) return `${tr('无法使用')} · ${tr(restriction)}`;
    const z = item.effectType === 'zMove' && card && zMoveFor(card);
    const description = tr(item.description || '战斗中无效果。');
    return z ? `${tr(z.name)} · ${z.description ? tr(z.description) : tr(`威力 ${z.power}。`)} ${description}` : description;
  }
  const skillClass = skill => ({physical:'物理', special:'特殊', status:'变化'})[skill.damageClass];
  function itemIcon(item){
    const path = item.iconPath || (/^[\w-]+$/.test(item.itemKey || item.key || '') && `art/items/${item.itemKey || item.key}.webp`);
    return path ? `<img class="po-item-icon" src="${esc(path)}" alt="" onerror="this.hidden=true">` : '';
  }
  function skillIcon(skill){
    return skill.iconPath ? `<img class="po-skill-icon" src="${esc(skill.iconPath)}" alt="" onerror="this.hidden=true">` : '';
  }

  function matchGear(c){
    if (!c.item && !c.skill) return '';
    const restricted = c.item && battleItemRestriction(c,c.item);
    return `<div class="po-match-gear">
      ${c.item ? `<span class="po-match-name item${restricted ? ' unavailable' : ''}"${restricted ? ` title="${esc(itemEffect(c.item,c))}"` : ''}>${esc(tr(c.item.name))}${restricted ? ` · ${tr('无法使用')}` : ''}</span>` : ''}
      ${c.skill ? `<span class="po-match-name skill"${typeColorStyle(c.skill.type)}>${esc(c.skill.name)}</span>` : ''}
    </div>`;
  }

  function previewForms(cards, events, side){
    const used = {};
    return cards.map((card,i) => {
      if (!pvp.formPreview) return [];
      if (!events) return takeOpeningBattleForms(card,used);
      const entry = events.find(event => event.side === side && event.i === i && event.form.active);
      const form = entry && [card.evolution,...card.megaForms].find(option=>option?.key === entry.form.key);
      return form ? [form] : [];
    });
  }
  const previewCards = (cards,forms) => cards.map((card,i)=>forms[i]?.[0] ?? card);
  function previewStatBlocks(card, forms){
    if (!forms.length) return statBars(card);
    return forms.map(form=>`<div class="po-form-stats"><strong class="po-form-title">${esc(tr(form.name))}</strong>${statBars(card,form)}</div>`).join('');
  }

  function monRow(c, forms){
    const gear = matchGear(c);
    return `<div class="po-mon${isDiamond(c) ? ' is-dia' : ''}${gear ? ' has-gear' : ''}">
      <img src="${artOf(c)}" alt="" onerror="${fb(c)}">
      <div class="po-nm"><div class="po-mon-heading"><b>${nameplate(c)}</b>${unitTypes(c)}</div>${unitMeta(c)}</div>
      <div class="po-num">${previewStatBlocks(c,forms)}</div>
      ${gear}
    </div>`;
  }
  function statBars(card, form){
    const labels = LANG === 'en' ? ['HP','Atk','Def','SpA','SpD','Spe'] : STAT_CN;
    const scale = Math.max(180, ...card.stats, ...(card.evolution?.stats ?? []), ...card.megaForms.flatMap(option=>option.stats));
    const bars = labels.map((label,i) => {
      const before = card.stats[i], after = form?.stats[i] ?? before;
      const delta = after - before;
      const shared = Math.min(before, after) / scale * 100;
      const difference = Math.abs(delta) / scale * 100;
      const direction = delta > 0 ? ' gain' : delta < 0 ? ' loss' : '';
      const change = delta ? `<span class="po-stat-delta" aria-hidden="true"></span><span class="po-stat-delta-value">${delta > 0 ? '+' : '−'}${Math.abs(delta)}</span>` : '';
      const comparison = form ? ` title="${before} → ${after}"` : '';
      return `<span class="po-stat"><span title="${esc(tr(STAT_CN[i]))}">${esc(tr(label))}</span>` +
        `<span class="po-stat-track${direction}" style="--stat-common:${shared}%;--stat-delta:${difference}%"${comparison}><span class="po-stat-fill" aria-hidden="true"></span>${change}</span>` +
        `<b>${after}</b></span>`;
    }).join('');
    return `<div class="po-stats">${bars}</div>`;
  }
  function combatStats(c){
    const attackLabel = isPhysical(c) ? '攻击' : '特攻';
    return `<span class="po-combat"><span>${attackLabel} <strong>${atkOf(c)}</strong></span><span>速度 <strong>${c.stats[5]}</strong></span></span>`;
  }
  const FORM_NAMES = {ultra: '究极', regional: '地区形态', variant: '其他特殊形态'};
  const unitTypes = c => c.types.map(type => typeTag(type)).join('');
  const unitAbility = ability => ability?.name ? `<span class="poke-ability-tag">${esc(ability.name)}</span>` : '';
  const natureName = c => tr(BATTLE_NATURES[normalizeBattleNature(c.natureIndex)][0]);
  function unitMeta(c, showLevel = true){
    const parts = [showLevel ? `<strong class="po-unit-level">Lv.${c.level}</strong>` : '',
      `<span class="po-unit-generation">${esc(tr('第' + c.gen + '世代'))}</span>`,
      `<span class="po-unit-nature">${esc(natureName(c))}</span>`, unitAbility(c.ability)];
    return `<span class="po-unit-meta">${parts.filter(Boolean).join('<span class="po-meta-divider" aria-hidden="true">·</span>')}</span>`;
  }

  function slotMenu(slot, kind, label, options, selected){
    return `<details class="po-slot-menu" name="lineup-slot-options" data-slot-menu="${kind}" data-menu-slot="${slot}">
      <summary class="po-mini-btn">${esc(label)}</summary>
      <div class="po-slot-menu-options">${options.map(({value,label})=>
        `<button type="button" data-slot-choice="${esc(value)}" aria-pressed="${value === selected}">${esc(label)}</button>`
      ).join('')}</div>
    </details>`;
  }

  function monTile(c, i, forms, swapOptions){
    if (!c) return `<button type="button" class="po-line po-slot-empty" data-slot="${i}">＋ 添加第 ${i + 1} 位出战宝可梦</button>`;
    const skill = c.skill, item = c.item, dia = isDiamond(c);
    const itemName = item ? tr(item.name) : '';
    const unusable = item && battleItemRestriction(c,item);
    const shown = forms[0] ?? c;
    const physical = isPhysical(shown), english = LANG === 'en';
    const basicStat = english ? (physical ? 'Atk' : 'Sp. Atk') : (physical ? '攻击' : '特攻');
    const basicStatHint = english ? 'Basic attack stat against equal physical and special damage reduction'
      : tr('对手物理与特殊减伤相同时，普攻采用的能力值');
    const megaOptions = c.item?.effectType === 'megaEvolution' && c.megaForms.length > 1
      ? c.megaForms.map(form=>({value:form.key,label:tr(form.name)})) : [];
    const selectedMega = c.megaForms.find(form=>form.key === c.megaChoice);
    const megaVersion = selectedMega?.formKey?.match(/-mega-([xy])$/)?.[1].toUpperCase();
    const swapMenu = swapOptions.length > 1 ? slotMenu(i,'swap',tr('换位'),swapOptions,String(i)) : '';
    const megaMenu = megaOptions.length ? slotMenu(i,'mega',megaVersion ? 'Mega ' + megaVersion : 'Mega',megaOptions,c.megaChoice) : '';
    const liftMenus = i === TEAM_SIZE - 1 && swapMenu && megaMenu;
    const generation = tr('第' + c.gen + '世代'), nature = natureName(c);
    const rarity = dia && ['DR', c.formType && tr(FORM_NAMES[c.formType] || c.formType)].filter(Boolean).join(' · ');
    return `<article class="po-card po-lineup-card${dia ? ' is-dia' : ''}" data-lineup-slot="${i}">
      <div class="po-lineup-main">
        <div class="po-lineup-head">
          <div class="po-lineup-portrait">
            <img src="${artOf(c)}" alt="" onerror="${fb(c)}">
            ${rarity ? `<span class="po-tag dia" title="${esc(rarity)}" aria-label="${esc(rarity)}">DR</span>` : ''}
          </div>
          <div class="po-lineup-identity">
            <div class="po-lineup-info-row"><span class="po-slot-badge">${i + 1}</span><b class="po-lineup-name" title="${esc(tr(c.name))}">${nameplate(c)}</b></div>
            <div class="po-lineup-info-row"><strong class="po-unit-level">Lv.${c.level}</strong><span class="po-lineup-bst" title="${esc(tr('种族值'))}">${LANG === 'en' ? 'BST' : '种族值'} ${c.bst}</span></div>
            <div class="po-lineup-info-row">${unitTypes(c)}</div>
          </div>
        </div>
        <div class="po-lineup-details">
          <div class="po-lineup-info-row"><span class="po-unit-generation" title="${esc(generation)}">${esc(generation)}</span><span class="po-meta-divider" aria-hidden="true">·</span><span class="po-unit-nature" title="${esc(nature)}">${esc(nature)}</span></div>
          <div class="po-lineup-info-row" title="${esc(tr(c.ability?.name || '无特性'))}">${unitAbility(c.ability) || `<span class="po-muted">${tr('无特性')}</span>`}</div>
        </div>
        <div class="po-lineup-stats">
          ${previewStatBlocks(c,forms)}
        </div>
      </div>
      <div class="po-equip-slots">
        <button type="button" class="po-equip-slot item ${item ? 'filled' : 'empty'}${unusable ? ' unavailable' : ''}" data-item-slot="${i}" aria-label="第 ${i + 1} 位道具槽${item ? ` · ${esc(itemName)}` : ''}"${item ? ` title="${esc(itemEffect(item,c))}"` : ''}>
          <span class="po-equip-label">${esc(tr('道具槽'))}</span>
          ${item ? `<span class="po-row">${itemIcon(item)}<strong class="po-equip-name">${esc(itemName)}</strong></span>
            <small class="po-equip-effect">${esc(itemEffect(item,c))}</small>` : `<small>${esc(tr('点击装备'))}</small>`}
        </button>
        <button type="button" class="po-equip-slot skill ${skill ? 'filled' : 'empty'}" data-skill-slot="${i}" aria-label="第 ${i + 1} 位技能槽${skill ? ` · ${esc(typeName(skill.type))} · ${esc(skill.name)}` : ''}"${skill ? typeColorStyle(skill.type) : ''}>
          <span class="po-equip-label">技能槽</span>
          ${skill ? `<strong class="po-equip-name">${skillIcon(skill)}<span>${esc(skill.name)}</span></strong>` : `<small>${esc(tr('点击装备'))}</small>`}
        </button>
        <button type="button" class="po-equip-slot nature" data-nature-slot="${i}">
          <span class="po-equip-label">${tr('性格槽')}</span><strong class="po-equip-name">${esc(natureName(c))}</strong>
        </button>
      </div>
      ${forms.length > 1 ? '' : `<div class="po-combat po-lineup-combat">
        <span title="${esc(basicStatHint)}">${esc(tr(basicStat))} <strong>${shown.stats[physical ? 1 : 3]}</strong></span>
        <span title="${esc(tr('物理减伤'))}">${english ? 'Physical DR' : tr('物理减伤')} <strong>${defensePercent(shown.stats[2])}</strong></span>
        <span title="${esc(tr('特殊减伤'))}">${english ? 'Special DR' : tr('特殊减伤')} <strong>${defensePercent(shown.stats[4])}</strong></span>
      </div>`}
      <div class="po-unit-actions${liftMenus ? ' po-unit-actions-up' : ''}">
        <button type="button" class="po-mini-btn" data-slot="${i}">替换</button>
        <button type="button" class="po-mini-btn" data-remove="${i}" aria-label="移除第 ${i + 1} 位宝可梦">移除</button>
        ${swapMenu}${megaMenu}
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

  function fitSlotMenu(menu){
    const options = menu.lastElementChild;
    options.style.removeProperty('--po-menu-left');
    const bounds = options.getBoundingClientRect(), viewport = overlay.getBoundingClientRect();
    const rightEdge = viewport.left + overlay.clientWidth - 8;
    if (bounds.right > rightEdge) options.style.setProperty('--po-menu-left', `${rightEdge - bounds.right}px`);
    const topEdge = overlay.firstElementChild.getBoundingClientRect().bottom + 4;
    if (bounds.top < topEdge) overlay.scrollTop += bounds.top - topEdge;
  }

  function bindSlotMenus(){
    body.querySelectorAll('.po-slot-menu').forEach(menu => {
      const summary = menu.firstElementChild;
      if (menu.parentElement.classList.contains('po-unit-actions-up')){
        menu.addEventListener('toggle', () => { if (menu.open) fitSlotMenu(menu); });
      }
      const close = () => {
        menu.open = false;
        summary.focus({preventScroll:true});
      };
      menu.addEventListener('keydown', event => {
        if (event.key === 'Escape' && menu.open){
          event.stopPropagation();
          close();
        }
      });
      menu.querySelectorAll('[data-slot-choice]').forEach(button=>button.addEventListener('click',()=>{
        if (button.getAttribute('aria-pressed') === 'true'){
          close();
          return;
        }
        const {slotMenu:kind,menuSlot} = menu.dataset;
        const slot = Number(menuSlot), choice = button.dataset.slotChoice, team = activeLineup();
        let target = slot;
        if (kind === 'swap'){
          target = Number(choice);
          for (const list of [team.lineup,team.skills,team.items,team.natures,team.megaChoices]){
            [list[slot],list[target]] = [list[target],list[slot]];
          }
        } else {
          team.megaChoices[slot] = choice;
        }
        savePvp();
        stack.at(-1).scroll = overlay.scrollTop;
        paint();
        body.querySelector(`[data-slot-menu="${kind}"][data-menu-slot="${target}"] summary`)?.focus({preventScroll:true});
      }));
    });
  }

  function buildNaturePicker(slot){
    const team = activeLineup(), key = ensureLineup()[slot], mon = cardOf(key);
    if (!mon) return;
    const current = team.natures[slot];
    body.innerHTML = `<div class="po-list">${BATTLE_NATURES.map(([name,up,down],index)=>{
      const changes = up < 0 ? tr('无属性修正') : `${tr(STAT_CN[up])} +10% · ${tr(STAT_CN[down])} −10%`;
      const stats = battleNatureStats(mon.stats,index);
      return `<button type="button" class="po-line" data-pick-nature="${index}"${index === current ? ' aria-current="true"' : ''}>
        <span class="po-picker-card"><span class="po-row"><span class="name">${esc(tr(name))}</span>
          ${index === current ? `<small>${tr('（当前）')}</small>` : ''}</span>
          <span class="po-muted">${esc(changes)}</span><span class="po-nature-preview">${stats.map((value,i)=>
            `<span>${esc(tr(STAT_CN[i]))} <strong>${value}</strong></span>`).join('')}</span></span>
      </button>`;
    }).join('')}</div>`;
    body.querySelectorAll('[data-pick-nature]').forEach(button=>button.addEventListener('click',()=>{
      if (team !== activeLineup() || team.lineup[slot] !== key) return;
      team.natures[slot] = normalizeBattleNature(Number(button.dataset.pickNature));
      savePvp();
      back();
    }));
  }

  function buildLineup(){
    const slots = ensureLineup().map(slotCard);
    const swapOptions = slots.flatMap((card,i)=>card ? [{value:String(i),label:`${i + 1} · ${tr(card.name)}`}] : []);
    const forms = previewForms(slots);
    const bst = lineupBst(), over = bst > TEAM_BST_LIMIT;
    const pct = Math.min(100, bst / TEAM_BST_LIMIT * 100);
    body.innerHTML = `${lineupControls()}<div class="po-card">
        <div class="po-team-summary" style="padding:0">
          <b>出战阵容 · 3 槽位配置</b>
          <span class="po-bst-pill${over ? ' over' : ''}">种族值 ${bst} / ${TEAM_BST_LIMIT}</span>
        </div>
        <div class="po-bst-bar${over ? ' over' : ''}"><i style="width:${pct}%"></i></div>
      </div>
      <div class="po-list">${slots.map((card,i)=>monTile(card,i,forms[i],swapOptions)).join('')}</div>`;
    bindLineupControls();
    body.querySelectorAll('[data-slot]').forEach(btn => btn.addEventListener('click', () => {
      go('选择宝可梦', () => buildPicker(Number(btn.dataset.slot)));
    }));
    body.querySelectorAll('[data-remove]').forEach(btn => btn.addEventListener('click', () => {
      const slot = Number(btn.dataset.remove);
      const team = activeLineup();
      team.lineup[slot] = team.items[slot] = team.megaChoices[slot] = '';
      team.skills[slot] = '';
      team.natures[slot] = DEFAULT_BATTLE_NATURE;
      savePvp();
      paint();
    }));
    body.querySelectorAll('[data-skill-slot]').forEach(btn => btn.addEventListener('click', () => {
      go('选择技能', () => buildSkillPicker(Number(btn.dataset.skillSlot)));
    }));
    body.querySelectorAll('[data-item-slot]').forEach(btn => btn.addEventListener('click', () => {
      go('选择道具', () => buildItemPicker(Number(btn.dataset.itemSlot)));
    }));
    body.querySelectorAll('[data-nature-slot]').forEach(btn => btn.addEventListener('click', () => {
      go('选择性格', () => buildNaturePicker(Number(btn.dataset.natureSlot)));
    }));
    bindSlotMenus();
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
    ['enhance-desc', '等级 高→低'], ['enhance-asc', '等级 低→高'],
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
    return `<label class="po-sort-line"><span>${label}</span><select id="${id}"${label === '属性' ? ' data-type-picker' : ''}>${choices.map(([value, text]) =>
      `<option value="${esc(value)}"${value === selected ? ' selected' : ''}${label === '属性' ? S.typeOptionStyle?.(value) || '' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
  }
  const searchText = value => String(value ?? '').normalize('NFKC').trim().toLowerCase();
  const matchesName = (card, term) => [card.name, tr(card.name), tr(card.name, 'en')].some(name => searchText(name).includes(term)) ||
    (/^\d+$/.test(term) && [card.id, card.baseId, card.cardId, keyId(card.key)].some(id => Number(id) === Number(term)));

  function wirePicker(results, row, pick){
    body.querySelectorAll('[data-type-picker]').forEach(select=>S.wireTypeSelect?.(select));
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
    const {lineup,natures,megaChoices} = activeLineup();
    const cur = lineup[slot], othersBst = lineupBstExcept(slot);
    body.innerHTML = `${pickerSearch('poPickName', '按名称或编号查找')}
      <div class="po-pick-filters">
        ${pickerSelect('poPickKind', '类型', FORM_OPTIONS)}
        ${pickerSelect('poPickGen', '世代', Array.from({length: 9}, (_, i) => [String(i + 1), `第${i + 1}世代`]))}
        ${pickerSelect('poPickType', '属性', TYPE_OPTIONS)}
      </div>
      ${pickerSelect('poPickSort', '排序', PICKER_SORTS, false, pickerSort)}
      <p class="po-muted">第 ${slot + 1} 位 · 本槽种族值上限 ${Math.max(0, TEAM_BST_LIMIT - othersBst)}</p>
      ${pickerResults}`;
    const kind = body.querySelector('#poPickKind'), gen = body.querySelector('#poPickGen');
    const type = body.querySelector('#poPickType');
    const sort = body.querySelector('#poPickSort');
    sort.addEventListener('change', () => {
      pickerSort = sort.value;
      try { localStorage.setItem('poke-picker-sort', pickerSort); } catch (e){}
    });
    const dex = c => c.baseId ?? c.id;
    const cards = ownedKeys().reverse().map(key => cardOf(key));
    const sortFields = {bst: c => c.bst, atk: atkOf, id: dex, enhance: c => c.level,
      hp: c => c.stats[0], attack: c => c.stats[1], def: c => c.stats[2], spa: c => c.stats[3],
      spd: c => c.stats[4], spe: c => c.stats[5]};
    wirePicker(term => {
      const shown = cards.filter(c => othersBst + c.bst <= TEAM_BST_LIMIT && matchesName(c, term)
        && (!kind.value || kind.value === c.formType || (kind.value === 'diamond' && isDiamond(c))
          || (kind.value === 'regular' && !c.formType))
        && (!gen.value || Number(gen.value) === c.gen)
        && (!type.value || c.types.includes(type.value)));
      const [field, direction] = sort.value.split('-');
      const val = sortFields[field];
      if (val) shown.sort((a, b) => (val(a) - val(b)) * (direction === 'asc' ? 1 : -1)
        || dex(a) - dex(b) || a.id - b.id || Number(a.key.split(':')[1]) - Number(b.key.split(':')[1]));
      return shown;
    }, c => {
      const used = lineup.includes(c.key) && c.key !== cur;
      const status = used ? '<span class="po-muted">已在阵容中</span>' : '<strong class="po-unit-level">Lv.' + c.level + '</strong>';
      return `<button type="button" class="po-line" data-pick="${esc(c.key)}"${used ? ' disabled' : ''}>
        <img src="${artOf(c)}" alt="" onerror="${fb(c)}" style="width:28px;height:28px;object-fit:contain;flex:none">
        <span class="po-picker-card">
          <span class="po-row"><span class="name">${nameplate(c, `No.${String(dex(c)).padStart(4, '0')} ${c.name}`)}${c.key === cur ? '（当前）' : ''}</span>${status}</span>
          <span class="po-row">${combatStats(c)}${isDiamond(c) ? '<span class="po-tag dia" title="钻石稀有度">DR</span>' : ''}
            ${c.types.map(t => typeTag(t)).join('')}</span>
        </span><span class="pts po-picker-score">${c.bst}<small>种族值</small></span></button>`;
    }, key => {
      if (lineup[slot] !== key){
        natures[slot] = DEFAULT_BATTLE_NATURE;
        megaChoices[slot] = '';
      }
      lineup[slot] = key;
      savePvp();
      back();
    });
  }

  function ownedEquipment(kind){
    const {info, owned} = equipment[kind];
    return owned().flatMap(key => {
      const card = info(key);
      return card ? [{...card,key,quantity:card.base ? 0 : S.equipmentCount(key)}] : [];
    });
  }

  function buildSkillPicker(slot){ buildEquipmentPicker('skills', slot); }
  function buildItemPicker(slot){ buildEquipmentPicker('items', slot); }
  function skillOption(skill, selected, restriction, available){
    const grade = skill.base ? 'BASE' : RARITIES[skill.tier]?.key || 'R';
    const description = skill.description || (skill.recoil > 0 ? `造成伤害，施放者按实际伤害的 ${skill.recoil}% 扣减己方血池。` : '按招式属性和对应攻防结算伤害。');
    return `<button type="button" class="po-line po-skill-entry" data-pick="${esc(skill.key)}"${selected ? ' aria-current="true"' : ''}${restriction ? ' disabled' : ''}>
      <span class="po-skill-identity">${skillIcon(skill)}
        <span class="po-picker-card">
          <span class="po-skill-name"><strong>${esc(skill.name)}</strong></span>
          <span class="po-skill-meta">${typeTag(skill.type)}<span class="po-skill-stats">
            <span>${skillClass(skill)} · 威力 ${esc(skill.power)}</span>
            <span>${S.moveCooldownText(skill)}</span>
          </span></span>
          <span class="po-skill-state">${selected ? esc(tr('（当前）')) : ''}</span>
        </span>
      </span>
      <span class="po-skill-badges">
        <span class="equipment-gem po-skill-grade ${grade}" aria-label="稀有度 ${grade}">${grade}</span>
        <span class="po-skill-quantity">${skill.base ? '不限' : `可用 ${available}`}</span>
      </span>
      <span class="po-skill-description">${esc(restriction ? `${tr('无法使用')} · ${tr(restriction)}` : description)}</span>
    </button>`;
  }
  function buildEquipmentPicker(kind, slot){
    const isSkill = kind === 'skills', {label} = equipment[kind];
    const team = activeLineup(), mon = slotCard(team.lineup[slot],slot);
    if (!mon) return;
    const equipped = team[kind], cur = equipped[slot];
    const otherSlots = equipped.filter((_, i) => i !== slot);
    const cards = ownedEquipment(kind).map(card => {
      const available = Math.max(0, card.quantity - otherSlots.filter(key => key === card.key).length);
      let restriction = '', candidate = null;
      if (card.key !== cur && !card.base && !available) restriction = '已在其它槽位装备';
      else if (isSkill && !S.canLearn(mon,card)) restriction = '这只宝可梦无法学习此技能。';
      else if (!isSkill && battleMechanicItem(card)){
        candidate = card.key === cur ? mon : cardOf(mon.key,undefined,team.skills[slot],card.key);
        restriction = battleItemRestriction(candidate,card);
      }
      return {...card,available,restriction,detail:isSkill ? '' : itemEffect(card,candidate)};
    });
    const usableCount = cards.filter(card => !card.restriction).length;
    const prefix = isSkill ? 'poSkill' : 'poItem';
    body.innerHTML = `${pickerSearch(`${prefix}Name`, `按${label}名称查找`)}
      <div class="po-pick-filters">
        ${isSkill ? pickerSelect('poSkillClass', '分类', [['physical', '物理'], ['special', '特殊'], ['status', '变化']])
          : pickerSelect('poItemCategory', '分类', [...new Set(cards.map(c => c.category).filter(Boolean))].map(c => [c, c]))}
        ${pickerSelect(`${prefix}Type`, '属性', TYPE_OPTIONS)}
      </div>
      ${isSkill ? pickerSelect('poSkillSort', '排序', [
        ['default', '默认'], ['power-desc', '威力 高→低'], ['power-asc', '威力 低→高'], ['id', '编号 小→大']
      ], false, 'default') : ''}
      <div class="po-row" style="margin-top:8px"><span class="po-muted">${isSkill ? `可选 ${usableCount} 招 · 装备 ${cur ? 1 : 0}/1` : `第 ${slot + 1} 位道具槽`}</span>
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
      if (!sort || sort.value === 'default') shown.sort((a, b) => Number(Boolean(a.restriction)) - Number(Boolean(b.restriction)));
      const currentIndex = shown.findIndex(card => card.key === cur);
      if (currentIndex > 0) shown.unshift(...shown.splice(currentIndex, 1));
      return shown;
    }, c => {
      const selected = c.key === cur;
      if (isSkill) return skillOption(c,selected,c.restriction,c.available);
      const detail = c.restriction ? `${tr('无法使用')} · ${tr(c.restriction)}` : c.detail;
      return `<button type="button" class="po-line" data-pick="${esc(c.key)}"${selected ? ' aria-current="true"' : ''}${c.restriction ? ' disabled' : ''}>
        ${itemIcon(c)}<span class="po-picker-card"><span class="po-row">
          <span class="name">${esc(tr(c.name))}</span>${S.equipmentGem(c.tier)}${c.quantity > 1 ? `<small>x${c.quantity}</small>` : ''}${selected ? `<small>${esc(tr('（当前）'))}</small>` : ''}
        </span><span class="po-row po-muted"><span>${esc(tr(c.category))}</span> ${c.effectTypeFilter ? typeTag(c.effectTypeFilter,tr(typeName(c.effectTypeFilter))) : ''} <span>${esc(detail)}</span></span></span></button>`;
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
  let rankInfo = null, rankCountdownTimer = 0, rankRewardsTimer = 0, rankRewardsSocket = null;

  function acceptRankSeason({season, serverNow, points}){
    if (!Number.isSafeInteger(season?.number) || season.number < Math.max(1,pvp.rankSeason)
        || !Number.isFinite(season.endsAt) || !Number.isFinite(serverNow)) return false;
    rankInfo = {number:season.number, endsAt:season.endsAt, clockOffset:serverNow - Date.now()};
    const nextPoints = season.number > pvp.rankSeason
      ? points ?? 0 : Math.max(pvp.points, points ?? 0);
    if (season.number !== pvp.rankSeason || nextPoints !== pvp.points){
      pvp.rankSeason = season.number;
      pvp.points = nextPoints;
      savePvp();
    }
    return true;
  }

  const rankDialogClose = '<form method="dialog" class="po-rank-dialog-actions"><button>关闭</button></form>';

  function showRankRewardNotice(){
    if (document.hidden || dialog.open || !save.rankRewardNotices?.length) return;
    const rank = save.rankRewardNotices.shift();
    openDialog('排行奖励', `<p>你在上一期排行中获得第${rank}名，请查收你的排名奖励。</p>${rankDialogClose}`);
    storeSave();
  }

  function receiveRankRewards({season,rewards}){
    if (!Array.isArray(rewards) || !season) return;
    const previous = {packs:save.packs, rankRewardReceipts:save.rankRewardReceipts || [],
      rankRewardNotices:save.rankRewardNotices || []};
    const packs = {...previous.packs};
    const receipts = new Set(previous.rankRewardReceipts);
    const notices = [];
    for (const {season:number,rank,pack,quantity} of rewards){
      const id = `${pvp.id}:${number}`;
      if (!Number.isSafeInteger(number) || number < 1 || number >= season.number || receipts.has(id)
          || !Number.isInteger(rank) || rank < 1 || rank > RANK_REWARD_TIERS.at(-1).last
          || typeof pack !== 'string' || !validPackKey(pack) || !Number.isSafeInteger(quantity) || quantity < 1) continue;
      packs[pack] = (packs[pack] ?? 0) + quantity;
      receipts.add(id);
      notices.push(rank);
    }
    if (!notices.length) return;
    Object.assign(save,{packs,rankRewardReceipts:[...receipts],rankRewardNotices:[...previous.rankRewardNotices,...notices]});
    storeSave();
    if (storageIssue){
      Object.assign(save,previous);
      return;
    }
    try { syncCurrentPack(); } catch (error){ console.warn('Rank reward inventory refresh failed', error); }
    showRankRewardNotice();
  }

  function rankTimeLeft(){
    return rankInfo ? rankInfo.endsAt - Date.now() - rankInfo.clockOffset : 0;
  }

  function syncRankRewards(){
    if (!MATCH_URL || document.hidden || rankRewardsSocket) return;
    clearTimeout(rankRewardsTimer);
    let socket;
    try { socket = new WebSocket(MATCH_URL); } catch { return; }
    rankRewardsSocket = socket;
    const timeout = setTimeout(() => socket.close(), 7000);
    let wait = 60000;
    socket.onopen = () => socket.send(JSON.stringify({t:'rank-rewards', id:pvp.id}));
    socket.onmessage = event => {
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (message.t === 'rank-rewards'){
        if (acceptRankSeason(message)){
          receiveRankRewards(message);
          renderRankBoard();
          if (!storageIssue) wait = Math.max(1000, rankTimeLeft() + 1000);
        } else {
          wait = 1000;
        }
        socket.close();
      } else if (message.t === 'error') socket.close();
    };
    socket.onclose = () => {
      clearTimeout(timeout);
      rankRewardsSocket = null;
      rankRewardsTimer = setTimeout(syncRankRewards, wait);
    };
  }

  function renderRankCountdown(){
    const clock = body?.querySelector('#poRankClock');
    if (!clock) return;
    const total = Math.max(0,Math.ceil(rankTimeLeft() / 1000));
    const days = Math.floor(total / 86400);
    const time = [Math.floor(total / 3600) % 24, Math.floor(total / 60) % 60, total % 60]
      .map(value => String(value).padStart(2,'0')).join(':');
    const text = !rankInfo ? '结算时间待同步' : total ? `距结算 ${days} 天 ${time}` : '正在结算…';
    if (clock.textContent !== text) clock.textContent = text;
  }

  function showRankRewardTiers(){
    const rows = RANK_REWARD_TIERS.map(({first,last,pack,quantity}) => {
      const place = first === last ? `第 ${first} 名` : `第 ${first}–${last} 名`;
      return `<tr><td>${place}</td><td>${esc(localizedPackName(pack))} ×${quantity}</td></tr>`;
    }).join('');
    openDialog('排行奖励', `<div><p>每周二 10:00（北京时间）结算。</p>
      <table class="po-rank-prizes"><thead><tr><th scope="col">名次</th><th scope="col">奖励</th></tr></thead>
      <tbody>${rows}</tbody></table></div>${rankDialogClose}`);
  }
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
      const priorSeason = rankInfo?.number;
      const ownPoints = message.list.find(player => player?.id === pvp.id)?.points;
      if (message.season && !acceptRankSeason({...message,points:ownPoints})) return;
      rankBoardState = 'ready';
      replaceBoard(message.list);
      if (rankInfo?.number !== priorSeason) syncRankRewards();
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
    const rowsHost = body?.querySelector('#poRankRows');
    if (!rowsHost) return;
    const list = boardRows();
    const myRank = list.findIndex(p => p.id === pvp.id) + 1;
    rowsHost.innerHTML = list.map((p, i) => `<div class="po-line ${p.id === pvp.id ? 'me' : ''}">
      <span class="rank">${i + 1}</span><span class="name"><span${p.name && p.name !== '训练家' ? ' class="notr"' : ''}>${esc(displayName(p.name))}</span>${p.id === pvp.id ? '（你）' : ''}</span>
      <span class="po-muted" style="flex:none">Lv.${p.level}</span>
      <span class="pts">${p.points}</span></div>`).join('');
    body.querySelector('#poRankPosition').textContent = myRank || '—';
    body.querySelector('#poRankPoints').textContent = pvp.points;
    body.querySelector('#poRankSeason').textContent = rankInfo ? `第${rankInfo.number}赛季` : '赛季积分';
    renderRankCountdown();
    body.querySelector('#poRankStatus').textContent = !MATCH_URL ? '本地练习只记录本机积分。'
      : rankBoardState === 'loading' ? '正在同步全服榜单…'
      : rankBoardState === 'unavailable' ? '暂时无法同步榜单，请重新打开排行榜。'
      : list.length ? '已同步全服榜单。' : '暂时没有上榜玩家。';
  }
  function buildRank(){
    body.innerHTML = `<div class="po-card">
        <div class="po-row po-rank-head"><h3 id="poRankSeason">赛季积分</h3>
          <button type="button" class="po-btn ghost" id="poRankRewardTiers" aria-haspopup="dialog">排行奖励</button></div>
        <p class="po-muted po-rank-clock" id="poRankClock"></p>
        <div class="po-row" style="margin-top:10px;gap:14px;flex-wrap:wrap">
          <span class="po-muted">名次 <b id="poRankPosition" style="color:#a7772f;font-size:15px">—</b></span>
          <span class="po-muted">积分 <b id="poRankPoints" style="color:#a7772f;font-size:15px">${pvp.points}</b></span>
          <span class="po-muted">战绩 <b style="color:#2f9e63">${pvp.wins}胜</b> / <b style="color:#a7772f">${pvp.draws}平</b> / <b style="color:#c0392b">${pvp.losses}负</b></span>
        </div><p class="po-muted po-rank-clock">胜 3 / 平 1 / 负 0</p></div>
      <div class="po-list" id="poRankRows"></div>
      <p class="po-muted" id="poRankStatus" role="status" style="margin-top:12px"></p>
      <div class="po-actions"><button type="button" class="po-btn ghost" id="poRankName">修改名称</button></div>`;
    renderRankBoard();
    startRankBoard();
    if (!rankCountdownTimer) rankCountdownTimer = setInterval(renderRankCountdown,1000);
    body.querySelector('#poRankRewardTiers').addEventListener('click',showRankRewardTiers);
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
      ? {t:'report', build:APP_BUILD, id:pvp.id, name:submitted || undefined, nicknamePending:pvp.nicknamePending, level:lvOf()}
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

  /* ---- 实时匹配：服务器排队并返回战报 ---- */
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
    let joinedMons;
    socket.onopen = () => {
      send({t: 'hello', id: pvp.id, name: submitted || undefined, nicknamePending: pvp.nicknamePending, level: payload.level});
    };
    socket.onmessage = ev => {
      let m = null;
      try { m = JSON.parse(ev.data); } catch (e){ return; }
      if (!m || !m.t) return;
      if (m.t === 'ok'){
        acceptServerName(m, submitted);
        for (const {room,reward,result} of m.receipts || []){
          receiveBattleResult({room,reward,combat:{result}}, {replay:true});
        }
        if (acceptRankSeason(m)) receiveRankRewards(m);
        else if (!m.season && Number.isFinite(m.points)){ pvp.points = m.points; savePvp(); }
        if (!joinedMons){
          const {lineup, pokemonLevels, skills, natures, megaChoices} = payload;
          const items = payload.items.map((key,i)=>key === activeLineup().items[i] && S.equipmentCount(key) ? key : '');
          joinedMons = lineup.map((key,i)=>cardOf(key,pokemonLevels[key],skills[i],items[i],natures[i],megaChoices[i]));
          send({t:'join',build:APP_BUILD,lineup,pokemonLevels,skills,items,natures,megaChoices});
          cb.onStatus('已连接服务器，正在排队…');
        }
      } else if (m.t === 'waiting'){
        cb.onStatus(m.count ? `队列 ${m.count} 人，等待对手…` : '已进入队列，等待对手…');
      } else if (m.t === 'matched'){
        const foe = m.foe || {};
        if (!Array.isArray(foe.lineup) || foe.lineup.length !== TEAM_SIZE
            || !Array.isArray(m.combat?.rounds) || !m.reward || typeof m.room !== 'string'){
          return finish(cb.fail, Object.assign(new Error('对战服务需要更新'), {code:'relay-outdated'}));
        }
        const lineup = slotKeys(foe.lineup), skills = slotKeys(foe.skills), items = slotKeys(foe.items);
        const natures = slotNatures(foe.natures), megaChoices = slotKeys(foe.megaChoices);
        const mons = lineup.map((key, i) =>
          cardOf(key, normalizePokemonLevel(foe.pokemonLevels?.[key]), skills[i], items[i], natures[i], megaChoices[i])).filter(Boolean);
        if (!mons.length) return finish(cb.fail, new Error('bad-foe'));
        const name = foe.bot === true && typeof foe.name === 'string' && foe.name.startsWith(LINEUP_CLONE_NAME_PREFIX)
          ? LINEUP_CLONE_NAME_PREFIX + displayName(foe.name.slice(LINEUP_CLONE_NAME_PREFIX.length)) : displayName(foe.name);
        finish(cb.ok, {id:String(foe.id || ''), name,
                       level: Number(foe.level) || payload.level, mons, skills, items, points: Number(foe.points) || 0,
                       bot:foe.bot === true, combat:m.combat, reward:m.reward, room:m.room, myMons:joinedMons});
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
    timer = setTimeout(() => finish(cb.fail, new Error('timeout')), MATCH_TIMEOUT + 7000);
    let left = Math.round(MATCH_TIMEOUT / 1000);
    tick = setInterval(() => {
      left--;
      if (left > 0) cb.onStatus(`正在匹配… ${left}s 后自动安排同等级对手`);
    }, 1000);
  }

  function unitCard(c, side, i, matchPreview, forms = []){
    const gear = matchPreview ? matchGear(c) : '';
    const restricted = c.item && battleItemRestriction(c,c.item);
    const shown = forms[0] ?? c;
    const portrait = `<div class="mt-art"><img src="${artOf(shown)}" alt="" onerror="${fb(shown)}"></div>`;
    const eq = matchPreview ? '' : [
      c.skill ? `<span class="mt-eq-dot" title="${esc(c.skill.name)}">技</span>` : '',
      c.item ? `<span class="mt-eq-dot it${restricted ? ' unavailable' : ''}" title="${esc(restricted ? itemEffect(c.item,c) : c.item.name)}">具</span>` : ''
    ].filter(Boolean).join('');
    return `<div class="mt-unit ${side}${isDiamond(c) ? ' is-dia' : ''}" data-side="${side}" data-i="${i}">
      <span class="ord"></span>
      ${matchPreview ? '' : '<span class="mt-dynamax-timer" hidden></span><span class="mt-status-list"></span>'}
      ${gear ? `<div class="mt-match-summary">${portrait}${gear}</div>` : portrait}
      <b>${nameplate(shown)}</b>
      <div class="mt-unit-types">${unitTypes(shown)}</div>
      <div class="mt-unit-info">${unitMeta(c,false)}</div>
      <div class="mt-sub"><strong class="mon-level">Lv.${c.level}</strong>${matchPreview ? '' : `<span class="mt-unit-speed">速${c.stats[5]}</span>`}</div>
      ${matchPreview ? statBars(c,forms[0]) : ''}
      ${eq ? `<div class="mt-eq-dots">${eq}</div>` : ''}
    </div>`;
  }
  function stageHTML(myMons, foeMons, banner, matchPreview = false, forms = {}){
    return `<div class="mt-stage" data-stage>
      <div class="mt-banner" data-banner>${banner || ''}</div>
      ${matchPreview ? '' : '<div class="mt-skill-banner" data-skill-banner hidden aria-hidden="true"></div>'}
      <div class="mt-row foe">${foeMons.map((c, i) => unitCard(c, 'foe', i, matchPreview, forms.foe?.[i])).join('')}</div>
      <div class="mt-mid">VS</div>
      <div class="mt-row me">${myMons.map((c, i) => unitCard(c, 'me', i, matchPreview, forms.me?.[i])).join('')}</div>
    </div>`;
  }
  function topBars(myMons, foe, myLv, forms = {}){
    const myHp = hpFor(myLv,previewCards(myMons,forms.me ?? []));
    const foeHp = hpFor(foe.level,previewCards(foe.mons,forms.foe ?? []));
    const keepName = foe.name.startsWith(LINEUP_CLONE_NAME_PREFIX) || (!foe.bot && foe.name !== '训练家');
    return `<div class="mt-top">
      <div>
        <div class="mt-who"><span${pvp.name ? ' class="notr"' : ''}>${esc(nameOf())}</span><small>Lv.${myLv}</small></div>
        <div class="mt-hp" data-hp="me"><span class="mt-hp-lag"></span><i style="transform:scaleX(1)"></i></div>
        <div class="mt-num" data-num="me">HP ${myHp} / ${myHp}</div>
      </div>
      <div class="mt-vsbadge">VS</div>
      <div>
        <div class="mt-who r"><small>Lv.${foe.level}</small><span data-foe-name${keepName ? ' class="notr"' : ''}>对手</span></div>
        <div class="mt-hp foe" data-hp="foe"><span class="mt-hp-lag"></span><i style="transform:scaleX(1)"></i></div>
        <div class="mt-num r" data-num="foe">HP ${foeHp} / ${foeHp}</div>
      </div>
    </div>`;
  }

  /* ---------------- 对战奖励面板 ---------------- */
  function rewardLine(opt){
    return `<div class="po-reward${opt.luck ? ' lucky' : ''}"${opt.note ? ` title="${opt.note}"` : ''}>
      <span class="rw-mark" aria-hidden="true"></span>
      <b class="rw-title">${opt.title}</b>
      ${opt.tag ? `<span class="rw-tag">${opt.tag}</span>` : ''}
      <span class="rw-line">${opt.items.map(it => `<span class="rw-cell${it.hit ? ' hit' : ''}${it.miss ? ' miss' : ''}">${it.text}</span>`).join('')}</span>
    </div>`;
  }
  function entryRewardLine(){
    return rewardLine({
      title:'对战奖励',
      items:[
        {text:uiText('胜：{0} 包', BATTLE_PACKS.win), hit:true},
        {text:uiText('平：{0} 包', BATTLE_PACKS.draw)},
        {text:uiText('负：{0} 包', BATTLE_PACKS.lose)},
        {text:'人机卡包翻倍', hit:true}
      ]
    });
  }
  function resultRewardLine({points, packs, special, dailyPack, berry, bonusPackQuantity = 1}, isBot){
    const items = [{text:`${localizedPackName(BASE_PACK)} ×${packs}`, hit:true}];
    if (!isBot) items.push({text:uiText('积分 +{0}', points), hit: points > 0});
    const quantity = bonusPackQuantity > 1 ? ` ×${bonusPackQuantity}` : '';
    if (special) items.push({text:`✦ ${localizedPackName(special)}${quantity}`, hit:true});
    const fruit = S.rewardBerry(berry);
    if (fruit) items.push({text:`${tr(fruit.name)} ×1`, hit:true});
    if (dailyPack) items.push({text:uiText('每日奖励：{0}{1}', localizedPackName(dailyPack), quantity), hit:true});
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
      const label = body.querySelector('#poTrainerName');
      label.classList.add('notr');
      label.textContent = result.name;
      close();
      if (MATCH_URL) reportScore();
      else pokeToast('名称已保存');
    });
  }

  function buildRulesPage(){
    if (LANG === 'en'){
      body.innerHTML = `<div class="po-card po-rule-page">
        <p>Player matchmaking rounds each lineup’s average Pokémon level down and pairs lineups less than <b>10 levels</b> apart. After <b>8 seconds</b> without a compatible player, you face an AI opponent.</p>
        <p>When the move slot is empty or the equipped move is cooling down, Pokémon use a basic physical or special attack. The attack uses whichever of the Pokémon’s own types deals more damage.</p>
        <p>Same-type moves deal <b>115%</b> damage. Critical hits have a base chance of <b>5%</b>, with bonuses added up to <b>100%</b>, and deal <b>150%</b> damage. Secondary targets take <b>30%</b> damage from multi-target moves or <b>50%</b> from moves that hit every foe. Stats and type effectiveness are calculated for each target.</p>
        <p>Defense reduces physical damage, and Sp. Def reduces special damage. Every 5 points reduce damage by 1 percentage point, up to <b>80%</b> at 400 points.</p>
        <p>Team HP is the sum of the Pokémon’s battle HP multiplied by a trainer-level factor and rounded to the nearest whole HP. The factor reaches <b>2.25×</b> at trainer Lv.<b>${HP_EARLY_LEVEL}</b>.</p>
        <p>Below trainer level <b>${PROTECTION_LEVEL_CUTOFF}</b>, protection against higher-level attackers depends on the defender’s level and a level difference capped at <b>${LEVEL_GAP_LIMIT}</b>.</p>
        <p>Multi-turn moves begin their cooldown after their final phase. A battle without a winner after <b>${MAX_ROUND} turns</b> is a draw. Player battles award <b>${WIN_PTS}</b> points for a win, <b>${DRAW_PTS}</b> for a draw, and <b>0</b> for a loss. AI battles award double packs and no points.</p>
        <p>Each battle has a <b>20%</b> chance to award one Berry. Sitrus and all 18 resistance Berries have equal odds.</p>
        <p>Each of the first <b>${DAILY_BATTLES}</b> battles per day awards one extra special pack. Every battle also has a chance to award a random special pack.</p>
      </div>`;
      return;
    }
    body.innerHTML = `<div class="po-card po-rule-page">
      <p>真人匹配将双方上阵宝可梦的平均等级分别向下取整，差值小于 <b>10 级</b>才能配对。<b>8 秒</b>内没有符合条件的玩家时，转为人机对战。</p>
      <p>技能槽为空或招式正在冷却时，宝可梦会使用普通攻击/特攻，该次攻击会使用对敌伤害更高的自身属性。</p>
      <p>本系招式伤害为<b>115%</b>。基础暴击率<b>5%</b>，暴击加成相加，上限<b>100%</b>，暴击伤害为<b>150%</b>。多目标招式的非主目标承受<b>30%</b>伤害，全屏招式的非主目标承受<b>50%</b>，攻防和属性克制分别结算。</p>
      <p>防御降低物理伤害，特防降低特殊伤害。每 5 点增加 1 个百分点减伤，400 点时达到 <b>80%</b> 上限。</p>
      <p>队伍共享血量为上阵宝可梦的战斗 HP 之和乘以训练家等级倍率，四舍五入为整数。倍率在训练家 <b>Lv.${HP_EARLY_LEVEL}</b> 达到上限 <b>2.25 倍</b>。</p>
      <p>低于<b>${PROTECTION_LEVEL_CUTOFF}</b>级时，受到高等级对手攻击可获得额外减伤，具体数值取决于受击方等级与最多<b>${LEVEL_GAP_LIMIT}</b>级的等级差。</p>
      <p>多回合招式在最后一个施放阶段完成后开始冷却。<br>
        <b>${MAX_ROUND} 回合</b>未分胜负判平。真人对战胜 <b>${WIN_PTS}</b> 分、平 <b>${DRAW_PTS}</b> 分、负 <b>0</b> 分。人机对战不计积分，获得的奖励包总量翻倍。</p>
      <p>每场有<b>20%</b>概率掉落一颗树果，文柚果与 18 种属性抵抗树果等概率产出。</p>
      <p>每天前<b>${DAILY_BATTLES}</b>场对战每场额外送<b>1</b>个特殊卡包。每场战斗均有概率获得额外的特殊卡包。</p>
    </div>`;
  }

  function buildEntry(){
    const mons = lineupCards();
    const ready = mons.length === TEAM_SIZE;
    const lv = lvOf(), bst = lineupBst();
    const forms = previewForms(mons), shown = previewCards(mons,forms);
    const remainDaily = Math.max(0, DAILY_BATTLES - dailyState().battles);
    const record = LANG === 'en' ? [`${pvp.wins} W`, `${pvp.draws} D`, `${pvp.losses} L`]
      : [`${pvp.wins}${tr('胜')}`, `${pvp.draws}平`, `${pvp.losses}${tr('负')}`];
    const trainer = `<div class="po-trainer-head">
      <div class="po-trainer-id">
        <span class="po-trainer-name${pvp.name ? ' notr' : ''}" id="poTrainerName">${esc(nameOf())}</span>
        <span class="po-lv-badge">Lv.${lv}</span>
        <button type="button" class="po-mini-btn po-edit-btn" id="poEditNameBtn" title="修改训练家名称" aria-label="修改训练家名称" aria-controls="poNameEditor" aria-expanded="false">${icon('pencil')}</button>
      </div>
      <span class="po-kpi gold">积分 <b>${pvp.points}</b></span>
    </div>
    <div class="po-kpi-strip">
      <span class="po-kpi po-record">战绩 <b>${record.map(value=>`<span>${value}</span>`).join(' ')}</b></span>
      <span class="po-kpi${remainDaily ? ' gold' : ''}">今日奖励 <b>${remainDaily}/${DAILY_BATTLES}</b></span>
    </div>
    <form id="poNameEditor" hidden>
      <div class="po-name">
        <input id="poNameInput" aria-label="训练家名称" value="${esc(pvp.name)}" placeholder="最多 8 个字" maxlength="8" autocomplete="off" spellcheck="false">
        <button type="submit" id="poNameSave">保存</button>
        <button type="button" data-cancel-name>取消</button>
      </div>
      <p class="po-name-rule">昵称不得包含涉政敏感、色情低俗、血腥暴力及其它不健康内容，违反将无法保存。</p>
      <p class="po-muted" id="poNameMsg" role="status"></p>
    </form>`;
    body.innerHTML = `<div class="po-card po-trainer-card">${trainer}</div>${lineupControls()}
      <section class="po-card po-team-sheet" aria-labelledby="poTeamTitle">
        <div class="po-team-head">
          <h3 id="poTeamTitle">出战阵容</h3>
          <span class="po-bst-pill${bst > TEAM_BST_LIMIT ? ' over' : ''}">种族值 ${bst} / ${TEAM_BST_LIMIT}</span>
        </div>
        <div class="po-mons">${mons.map((card,i)=>monRow(card,forms[i])).join('')}</div>
        ${ready ? `<div class="po-hp-summary">
          <span class="po-hp-big"><small>队伍总生命</small>${hpFor(lv, shown)}</span>
          <span class="po-hp-meta">HP ${teamHpStat(shown)} × ${hpScale(lv).toFixed(2)}（Lv.${lv}）</span>
        </div>` : `<p class="po-muted">${TEAM_READY_HINT}</p>`}
      </section>
      ${ready ? `<div class="po-entry-actions"><button type="button" class="po-btn" id="poMatch">开始匹配</button></div>
      ${entryRewardLine()}
      <div class="po-actions">
        <button type="button" class="po-btn ghost" id="poToLineup">调整阵型</button>
        <button type="button" class="po-btn ghost" id="poToRank">排行榜</button>
      </div>` : `<div class="po-actions po-entry-actions"><button type="button" class="po-btn" id="poToLineup">去布阵</button></div>`}`;
    bindNameEditor();
    bindLineupControls();
    body.querySelector('#poMatch')?.addEventListener('click', startMatch);
    body.querySelector('#poToLineup').addEventListener('click', openLineup);
    body.querySelector('#poToRank')?.addEventListener('click', openRank);
  }

  function startMatch(){
    cancelMatch();
    const mons = lineupCards();
    if (mons.length < TEAM_SIZE){ pokeToast(TEAM_READY_HINT); return; }
    const totalBst = mons.reduce((n, c) => n + c.bst, 0);
    if (totalBst > TEAM_BST_LIMIT){ pokeToast(`${BST_HINT}（现在 ${totalBst}），去阵型换一只`); return; }
    const level = Math.max(1, Math.min(LV_MAX, lvOf()));
    const pokemonLevels = Object.fromEntries(mons.map(card=>[card.key,card.level]));
    const payload = {level, lineup: mons.map(c => c.key), pokemonLevels,
                     skills: mons.map(c => c.skillKey), items: mons.map(c => c.itemKey), natures:mons.map(c => c.natureIndex),
                     megaChoices: mons.map(c => c.megaChoice)};
    const setStatus = t => { const el = body.querySelector('#poStatus'); if (el) el.textContent = t; };

    go('匹配中', () => {
      body.innerHTML = `<div class="po-search"><div class="po-spin"></div>
        <b style="font-size:14px;letter-spacing:.12em">正在匹配对手…</b>
        <p class="po-muted" id="poStatus" role="status">${MATCH_URL ? '正在连接对战服务…' : '正在安排练习对手…'}</p>
        <button type="button" class="po-btn ghost" id="poCancel" style="width:150px;height:38px;font-size:12px">取消</button></div>`;
      body.querySelector('#poCancel').addEventListener('click', back);
    });
    const matching = stack.at(-1);

    const onMatched = foe => {
      if (stack.at(-1) !== matching) return;
      receiveBattleResult(foe);
      const myMons = foe.myMons || mons;
      const note = foe.bot ? '8 秒内未匹配到玩家，服务器已安排练习对手' : '';
      go('匹配成功', () => buildMatchSuccess(myMons, foe, note, level), {replace:true, formPreview:true});
      pokeToast('匹配成功', {duration: 1000, animate: false});
      const confirmation = stack.at(-1);
      matchTimer = setTimeout(() => {
        if (stack.at(-1) === confirmation) go('对战中', () => buildBattle(myMons, foe, level), {replace: true});
      }, MATCH_START_DELAY);
    };
    const fallback = err => {
      if (err?.code === 'reward-unavailable'){
        setStatus(err.message);
        return;
      }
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
      setStatus(err?.code === 'bad-lineup' ? err.message : '对战服务未返回结算，请取消后重试。');
    };

    wsMatch(payload, {onStatus: setStatus, ok: onMatched, fail: fallback});
  }

  function buildMatchSuccess(myMons, foe, note, myLevel){
    const protection = levelProtection(Math.max(myLevel, foe.level), Math.min(myLevel, foe.level));
    const levelNote = protection ? `${myLevel < foe.level ? '我方' : '对手'}获得 ${protectionPercent(protection)} 等级免伤。` : '';
    const events = foe.combat.rounds[0]?.forms ?? [];
    const forms = {me:previewForms(myMons,events,'me'),foe:previewForms(foe.mons,events,'foe')};
    body.innerHTML = `${topBars(myMons, foe, myLevel, forms)}${stageHTML(myMons, foe.mons, '', true, forms)}
      <p class="po-rule" role="status">${note ? `<span>${esc(note)}</span> ` : ''}${levelNote ? `<span>${levelNote}</span> ` : ''}<span>1 秒后自动开始对战。</span></p>`;
    body.querySelector('[data-foe-name]').textContent = foe.name;
  }

  function buildBattle(myMons, foe, myLv){
    const res = foe.combat;
    let myMax = res.start.me, foeMax = res.start.foe;
    body.innerHTML = `${topBars(myMons, foe, myLv)}${stageHTML(myMons, foe.mons, '')}
      <div class="po-log" id="poLog"></div>
      <button type="button" class="po-btn ghost mt-skip" id="poSkip" disabled>5 秒后可跳过</button>`;

    body.querySelector('[data-foe-name]').textContent = foe.name;
    const bars = {me: body.querySelector('[data-hp="me"] i'), foe: body.querySelector('[data-hp="foe"] i')};
    const lags = {me: body.querySelector('[data-hp="me"] .mt-hp-lag'), foe: body.querySelector('[data-hp="foe"] .mt-hp-lag')};
    const hpBox = {me: body.querySelector('[data-hp="me"]'), foe: body.querySelector('[data-hp="foe"]')};
    const nums = {me: body.querySelector('[data-num="me"]'), foe: body.querySelector('[data-num="foe"]')};
    const banner = body.querySelector('[data-banner]');
    const skillBanner = body.querySelector('[data-skill-banner]');
    const skipButton = body.querySelector('#poSkip');
    const stage = body.querySelector('[data-stage]');
    const log = body.querySelector('#poLog');
    const units = {me: [], foe: []};
    const originalCards = {me:myMons,foe:foe.mons};
    const dynamaxEnd = new Map();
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
      nums.me.textContent = `HP ${Math.round(meHp)} / ${Math.round(myMax)}`;
      nums.foe.textContent = `HP ${Math.round(foeHp)} / ${Math.round(foeMax)}`;
    };
    function updateHP(ev){
      if (ev.maxHp){ myMax = ev.maxHp.me; foeMax = ev.maxHp.foe; }
      meHp = ev.meHp; foeHp = ev.foeHp;
      paintHP();
    }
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
    const statusLooks = {
      freeze:['❄','冰冻','#53b9ed'],sleep:['zZ','睡眠','#7263c7'],confuse:['✦','混乱','#dc862a'],
      paralyze:['ϟ','麻痹','#c88608'],flinch:['!','畏缩','#a65c30'],recover:['…','休息','#777196'],
      burn:['♨','灼伤','#e0553d'],poison:['●','中毒','#a64bb0'],toxic:['●','剧毒','#8d3299'],
      bind:['↻','束缚','#9f7139'],curse:['◈','诅咒','#744799'],nightmare:['☾','恶梦','#5041a7'],yawn:['·','瞌睡','#7263c7'],
      leech:['✿','播种','#4c8541'],taunt:['!','挑衅','#ba5b33'],seal:['×','招式封锁','#9c424f'],torment:['≠','连招限制','#96694b'],
      healBlock:['−','回复受限','#865276']
    };
    function updateStatuses(entries){
      for (const side of ['me','foe']) for (const unit of units[side]) unit.querySelector('.mt-status-list').replaceChildren();
      for (const {side,i,effects} of entries) for (const status of effects){
        const look = statusLooks[status], el = units[side]?.[i];
        if (!look || !el) continue;
        const [icon,label,color] = look;
        const badge = document.createElement('span');
        badge.textContent = icon;
        badge.title = label;
        badge.setAttribute('aria-label',label);
        badge.dataset.status = status;
        badge.style.setProperty('--status-color',color);
        el.querySelector('.mt-status-list').appendChild(badge);
      }
    }
    function pulseStatus(el,status){
      const look = statusLooks[status];
      if (!el || !look) return;
      const fx = document.createElement('span');
      fx.className = 'mt-status-fx';
      fx.dataset.status = status;
      fx.style.setProperty('--status-color',look[2]);
      fx.textContent = look[0];
      fx.setAttribute('aria-hidden','true');
      el.querySelector('.mt-art').appendChild(fx);
      setTimeout(()=>fx.remove(),480);
    }
    function renderEffects(ev){
      if (ev.status) pulseStatus(units[ev.side]?.[ev.i],ev.status);
      for (const effect of ev.itemTriggers){
        const unit = units[effect.side]?.[effect.i];
        if (effect.status) pulseStatus(unit,effect.status);
        if (effect.consumed) unit?.querySelector('.mt-eq-dot.it')?.remove();
      }
    }
    function showSkill(ev){
      if (!ev.castTier) return 0;
      skillBanner.style.setProperty('--skill-color',fxColor(ev.castType));
      skillBanner.textContent = ev.moveName;
      skillBanner.hidden = false;
      setTimeout(()=>{ skillBanner.hidden = true; },500);
      return 500;
    }
    function showForm(ev){
      const el = units[ev.side][ev.i], card = originalCards[ev.side][ev.i];
      const form = ev.form;
      const mega = form.type === 'mega';
      if (form.active && !mega) dynamaxEnd.set(el,ev.round + form.remaining - 1);
      else dynamaxEnd.delete(el);
      const image = el.querySelector('.mt-art img');
      const portrait = form.key ? [card.evolution,...card.megaForms].find(candidate=>candidate?.key === form.key) || card : card;
      image.src = new URL(artOf(portrait || card),document.baseURI).href;
      image.onerror = () => { image.onerror = null; image.src = defaultArt(portrait || card); };
      el.querySelector('.poke-nameplate').outerHTML = nameplate(portrait || card,form.name);
      el.querySelector('.mt-unit-types').innerHTML = unitTypes(portrait || card);
      const statsCard = mega && portrait ? portrait : card;
      el.querySelector('.mt-unit-info').innerHTML = unitMeta({...card,ability:statsCard.ability},false);
      el.querySelector('.mt-unit-speed').textContent = `速${(portrait || card).stats[5]}`;
      el.querySelector('.mt-sub .mon-level').textContent = 'Lv.' + (portrait || card).level;
      el.classList.toggle('is-dynamax',form.active && !mega);
      el.classList.toggle('is-mega',form.active && mega);
      el.classList.add('form-shift');
      setTimeout(()=>el.classList.remove('form-shift'),440);
      showBanner(`${form.name} · ${mega ? 'Mega进化' : form.active ? '极巨化' : '恢复原状'}`,450);
      updateCountdown(ev.round);
      updateHP(ev);
    }
    function updateCountdown(round){
      for (const side of ['me','foe']) for (const unit of units[side]){
        const timer = unit.querySelector('.mt-dynamax-timer');
        const left = (dynamaxEnd.get(unit) || 0) - round + 1;
        timer.hidden = left <= 0;
        if (left > 0) timer.textContent = `极巨化 ${left}`;
      }
    }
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
    function attackTrail(src,dst,color,physical){
      if (REDUCE || !src || !dst) return;
      const arena = stage.getBoundingClientRect();
      const a = src.querySelector('.mt-art').getBoundingClientRect(), b = dst.querySelector('.mt-art').getBoundingClientRect();
      const x = a.left + a.width/2, y = a.top + a.height/2;
      const dx = b.left + b.width/2 - x, dy = b.top + b.height/2 - y;
      const trail = document.createElement('span');
      trail.className = 'mt-attack-trail' + (physical ? '' : ' special');
      trail.style.left = `${x - arena.left}px`;
      trail.style.top = `${y - arena.top}px`;
      trail.style.width = `${Math.hypot(dx,dy)}px`;
      trail.style.setProperty('--theta',`${Math.atan2(dy,dx)}rad`);
      trail.style.setProperty('--fx-color',color);
      stage.appendChild(trail);
      setTimeout(()=>trail.remove(),380);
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
        ev.stab && '本系 115%', ev.crit && '会心 150%',
        ev.theoreticalDamage > 0 && `理论伤害 ${Math.round(ev.theoreticalDamage)}`,
        ev.itemReduction > 0 && `道具特效减伤 ${percent(ev.itemReduction)}`,
        ev.defReduction > 0 && `防御减伤 ${percent(ev.defReduction)}`,
        ev.mult > 0 && ev.protection && `等级免伤 ${protectionPercent(ev.protection)}`
      ].filter(Boolean);
      let attack = '';
      if (ev.evolving) attack = '';
      else if (ev.utility) attack = `<b>${esc(ev.atkName)}</b> · ${esc(ev.actionText)}`;
      else if (ev.flinched) attack = `<b>${esc(ev.atkName)}</b> 畏缩，无法出手`;
      else if (!turnEnd){
        attack = `<b>${esc(ev.atkName)}</b> 使用 <b>${esc(ev.moveName)}</b>${ev.atkType ? ` · ${typeTag(ev.atkType)}` : ''}
          攻击 <b>${esc(ev.defName)}</b> · ${ev.physical ? '物理' : '特殊'} ${Math.round(ev.atk)} / ${Math.round(ev.def)}` +
            (flags.length ? ` <span class="po-muted">${flags.map(flag => ` · <span>${flag}</span>`).join('')}</span>` : '') +
            (eff ? ` <span class="eff ${effClass(ev.mult)}">${eff} ${percent(ev.mult)}</span>` : '') +
            (ev.dmg ? ` <strong>−${Math.round(ev.dmg)} HP</strong>` : ' · 无伤害') +
            (ev.recoilDmg ? ` · 自身扣血 −${Math.round(ev.recoilDmg)} HP` : '') +
            (ev.reflectDmg ? ` · 受到反击 −${Math.round(ev.reflectDmg)} HP` : '');
      }
      const items = ev.itemTriggers.map(({side, who, name, text, kind}) =>
        `<span class="po-muted" data-item-kind="${esc(kind)}" data-item-side="${side}">${esc(who)} · ${esc(name)} · ${esc(text)}</span>`);
      line.innerHTML = `<span class="rd">R${ev.round}${turnEnd ? ' 结束' : ''}</span>${[attack, ...items].filter(Boolean).join('<br>')}`;
      log.appendChild(line);
      log.scrollTop = log.scrollHeight;
    }

    function markOrder(list){
      stage.querySelectorAll('.ord').forEach(o => { o.classList.remove('on'); o.textContent = ''; });
      list.forEach(({side,i},index)=>{
        const badge = units[side]?.[i]?.querySelector('.ord');
        if (badge){ badge.textContent = index + 1; badge.classList.add('on'); }
      });
    }

    /* 整场拆成「回合字幕 + 逐次出手」脚本 */
    const script = [];
    res.rounds.forEach(r => {
      script.push({type: 'round', n:r.n, text: r.last ? `第 ${r.n} 回合 · 最后一回合` : `第 ${r.n} 回合`, order: r.order,statuses:r.statuses || []});
      (r.forms || []).forEach(ev=>script.push({type:'form',ev}));
      r.events.forEach(ev => script.push({type: 'hit', ev}));
      r.turnEndEvents.forEach(ev => script.push({type: 'turnEnd', ev}));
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
        updateCountdown(step.n);
        updateStatuses(step.statuses);
        markOrder(step.order);
        stepTimer = setTimeout(next, 700);
        return;
      }
      const ev = step.ev;
      if (step.type === 'form'){
        showForm(ev);
        stepTimer = setTimeout(next,450);
        return;
      }
      const mine = ev.side === 'me';
      const enemyUnits = units[ev.defSide || (mine ? 'foe' : 'me')];
      const src = units[ev.side][ev.i % units[ev.side].length];
      const dst = enemyUnits.length ? enemyUnits[ev.di % enemyUnits.length] : null;
      const skillDelay = showSkill(ev);
      logLine(ev, step.type === 'turnEnd');
      if (step.type === 'turnEnd' || ev.utility || ev.flinched || ev.evolving){
        updateHP(ev);
        if (meHp <= 0 || foeHp <= 0){ settle(); return; }
        renderEffects(ev);
        if (ev.utility) floatText(src, ev.actionText, '', 'pill', 8);
        else if (ev.flinched) floatText(src, '畏缩', '', 'pill', 8);
        else {
          const trigger = ev.itemTriggers?.[0];
          if (trigger) floatText(src, trigger.name, '', 'pill item', -4);
          if (ev.dmg) floatText(src, '−' + ev.dmg, '#c0392b', '', 14);
          const heals = ev.itemTriggers.filter(t => t.kind === 'heal');
          if (heals.length && ev.healDmg) floatText(src, '+' + ev.healDmg, '#2f9e63', 'heal', 14);
        }
        stepTimer = setTimeout(next, Math.max(T_GAP,skillDelay));
        return;
      }
      const color = fxColor(ev.atkType);
      attackTrail(src,dst,color,ev.physical);
      if (src){
        src.style.setProperty('--fx-color', color);
        src.classList.add('turn');
        if (!REDUCE) src.classList.add(mine ? 'lunge-u' : 'lunge-d');
        if (ev.moveName && ev.moveName !== '普通攻击') floatText(src, ev.moveName, '', 'pill', -6);
      }
      setTimeout(() => {
        if (!isPlaying()) return;
        if (src) src.classList.remove('lunge-u', 'lunge-d');
        updateHP(ev);
        if (meHp <= 0 || foeHp <= 0){ settle(); return; }
        renderEffects(ev);
        if (dst){
          const heavy = !!(ev.crit || ev.mult >= 2);
          if (ev.mult === 0){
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
      }, Math.max(REDUCE ? 0 : T_LUNGE,skillDelay));
    }

    skipButton.addEventListener('click', () => {
      if (skipButton.disabled || stack.at(-1) !== battle) return;
      clearTimeout(stepTimer);
      stopped = true;
      settle();
    });
    setTimeout(()=>{
      if (!isPlaying()) return;
      skipButton.disabled = false;
      skipButton.textContent = '跳过动画';
    },SKIP_DELAY);

    paintHP();
    next();
  }

  function receiveBattleResult(foe, {replay = false} = {}){
    const receipts = save.battleReceipts ||= [];
    if (receipts.includes(foe.room)) return;
    const {season,points,totalPoints,packs,special,dailyPack,bonusPackQuantity = 1,daily,berry,consumedItems} = foe.reward;
    const team = activeLineup();
    const refillItems = [];
    for (const {i,key,cardKey} of consumedItems || []){
      if (!S.consumeItem(key)) continue;
      if (team.lineup[i] === canonicalPokemonKey(cardKey) && team.items[i] === key){
        team.items[i] = '';
        refillItems.push({i,key});
      }
    }
    save.packs[BASE_PACK] = (save.packs[BASE_PACK] ?? 0) + packs;
    for (const pack of [special,dailyPack]){
      if (pack && Object.hasOwn(PACK_CONF,pack.split(':')[0])) save.packs[pack] = (save.packs[pack] ?? 0) + bonusPackQuantity;
    }
    const fruit = S.rewardBerry(berry);
    if (fruit) S.awardItem(fruit.key);
    for (const {i,key} of refillItems){
      const equipped = team.items.filter(itemKey => itemKey === key).length;
      if (equipped < S.equipmentCount(key)) team.items[i] = key;
    }
    receipts.push(foe.room);
    save.battleReceipts = receipts.slice(-100);
    storeSave();
    if (!replay && (season == null || season >= pvp.rankSeason)){
      if (season > pvp.rankSeason){
        pvp.rankSeason = season;
        pvp.points = totalPoints;
      } else {
        pvp.points = Math.max(pvp.points,totalPoints);
      }
    }
    pvp.daily = daily;
    const result = foe.combat.result;
    if (result === 'win') pvp.wins++;
    else if (result === 'draw') pvp.draws++;
    else pvp.losses++;
    pvp.history.push({r:result,pts:points,at:Date.now(),special:special || undefined,daily:dailyPack || undefined});
    pvp.history = pvp.history.slice(-20);
    savePvp();
    try { syncCurrentPack(); } catch (error){ console.warn('Battle reward inventory refresh failed', error); }
  }

  function finish(res, myMons, foe){
    clearTimeout(stepTimer);
    const {points,special,bonusPackQuantity = 1} = foe.reward;
    const label = res.result === 'win' ? '胜利' : res.result === 'draw' ? '平局' : '失败';
    go('对战结果', () => {
      body.innerHTML = `
        <div class="po-result ${res.result}">
          <b>${label}</b>
          <p class="po-muted">${res.roundsPlayed} 回合　我方 ${res.meHp} : ${res.foeHp} 对手　${foe.bot ? '人机对战不计积分' : `积分 +${points}（共 ${pvp.points}）`}</p>
          <p class="po-muted"><span>战绩 ${pvp.wins}胜 ${pvp.draws}平 ${pvp.losses}负</span>${res.result === 'draw' ? ` <span>${res.roundsPlayed === MAX_ROUND && res.meHp && res.foeHp ? `（${MAX_ROUND} 回合未分胜负）` : '（双方同时倒下）'}</span>` : ''}</p>
        </div>
        ${resultRewardLine(foe.reward,foe.bot)}
        ${myMons && foe && foe.mons ? stageHTML(myMons, foe.mons, res.roundsPlayed + ' 回合') : ''}
        <div class="po-actions">
          <button type="button" class="po-btn" id="poAgain">再来一局</button>
          <button type="button" class="po-btn ghost" id="poBackEntry">返回</button>
        </div>`;
      if (res.meHp <= 0) body.querySelectorAll('.mt-unit.me').forEach(u => u.classList.add('down'));
      if (res.foeHp <= 0) body.querySelectorAll('.mt-unit.foe').forEach(u => u.classList.add('down'));
      if (special) pokeToast(uiText('获得特殊卡包：{0} ×{1}', localizedPackName(special), bonusPackQuantity), {duration: 2080});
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
      t.textContent = tr(msg);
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
    syncRankRewards();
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
  setTimeout(() => { showRankRewardNotice(); syncRankRewards(); }, 700);
  dialog.addEventListener('close',showRankRewardNotice);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden){ showRankRewardNotice(); syncRankRewards(); }
  });

  window.__pokeBattle = {
    open: openBattle,
    openRank,
    openLineup,
    startMatch, ensureLineup, hpFor, effectiveness, validateName,
    pvp: () => pvp,
    setLineup(keys){
      const team = activeLineup();
      const lineup = slotKeys(keys).map(key=>canonicalPokemonKey(key));
      team.megaChoices = lineup.map((key,i)=>key === team.lineup[i] ? team.megaChoices[i] : '');
      team.lineup = lineup;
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
