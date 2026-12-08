/* ================= 宝可梦改造层（插在原版 IIFE 末尾、init 之前） =================
   只替换：卡池（宝可梦 × 版本）、稀有度（种族值）、卡图（版本精灵图/立绘）、卡包（五种精灵球）
   保留：原版开包动画、卡面骨架、雷达图、图鉴、市场、奖杯、等级等全部界面与交互
*/
(function(){
 try{
  const P = window.__POKE_PATCH__ || {};
  const APP_BUILD = '__POKECARD_BUILD_ID__';
  const MON = P.mon || [];
  const VERS = P.vers || [];
  const CARD_VERS = [...VERS, ...(P.specialVers || [])];
  const STATS_BY_GEN = P.statsByGen || {};
  const monBase = (mon, gen) => STATS_BY_GEN[gen]?.[mon[0]]?.[0] ?? mon[3];
  const monBst = (mon, gen) => STATS_BY_GEN[gen]?.[mon[0]]?.[1] ?? mon[4];
  const ROSTER = P.roster || {};
  const SPECIAL = P.special || [];
  const MOVES = P.moves || [];
  const ITEMS = P.items || [];
  const LEARNSETS = P.learnsets;
  /*__BATTLE_LEARNSETS__*/
  /*__BATTLE_SPECIAL_LOOKUP__*/
  /*__BATTLE_ABILITY_LOOKUP__*/
  const TYPE_CN = {normal:'一般',fire:'火',water:'水',electric:'电',grass:'草',ice:'冰',fighting:'格斗',poison:'毒',ground:'地面',flying:'飞行',psychic:'超能力',bug:'虫',rock:'岩石',ghost:'幽灵',dragon:'龙',dark:'恶',steel:'钢',fairy:'妖精'};
  const REGION = {kanto:'关都',"original-johto":'城都',hoenn:'丰缘',"original-sinnoh":'神奥',"extended-sinnoh":'神奥',"updated-johto":'城都',"original-unova":'合众',"updated-unova":'合众',kalos:'卡洛斯',"updated-hoenn":'丰缘',"original-alola":'阿罗拉',"updated-alola":'阿罗拉',galar:'伽勒尔',hisui:'洗翠',paldea:'帕底亚'};

  const MON_BY_ID = new Map(MON.map(m => [m[0], m]));
  const ROSTER_SET = {};
  for (const k in ROSTER) ROSTER_SET[k] = new Set(ROSTER[k]);
  const tierOf = bst => bst < 300 ? 0 : bst < 400 ? 1 : bst < 525 ? 2 : bst < 600 ? 3 : 4;
  const DIAMOND_TIER = 5;
  /* 黄金大师球：100% 只出钻石卡（种族值越高越难抽，见 pickDia） */
  for (const diaOnlyKey of ['gold', 'goldFamous']){
    if (PACK_CONF[diaOnlyKey]) PACK_CONF[diaOnlyKey].diaOnly = true;
  }
  const DIAMOND_CAP = 0.005;
  const DIAMOND_UR_SCALE = 0.01;
  const SPECIAL_BY_ID = new Map(SPECIAL.map(sp => [sp.id, sp]));
  const MOVE_BY_CARD_ID = new Map(MOVES.map(mv => [mv.cardId, mv]));
  const BASE_MOVE_KEYS = MOVES.filter(move => move.base).map(move => `${move.cardId}:0`);
  const equipmentCount = key => save.equipmentCounts?.[key] || (save.keys.includes(key) ? 1 : 0);
  function equipmentGem(tier, base = false){
    const grade = base ? 'BASE' : tier && RARITIES[tier]?.key;
    return grade ? `<span class="equipment-gem ${grade}" aria-label="稀有度 ${grade}"><i aria-hidden="true"></i>${grade}</span>` : '';
  }
  const baseGrade = cardGrade;
  cardGrade = function(person, key = ''){
    return person.__move || person.__item ? equipmentGem(person.tier,person.__move?.base) : baseGrade(person, key);
  };
  const englishItemWords = I18N.en.words;
  const titleCase = word => word.charAt(0).toUpperCase() + word.slice(1);
  for (const [key, conf] of Object.entries(PACK_CONF)){
    const english = {base:'Poké Ball', poke:'Poké Ball', gold:'Gold Master Ball', goldFamous:'Gold Master Ball', candy:'Rare Candy'};
    englishItemWords[conf.name] = conf.englishName || english[key] || `${titleCase(key)} Ball`;
  }
  const localizedPackName = key => tr(PACK_CONF[String(key).split(':')[0]]?.name || '卡包');
  const uiText = (template, ...values) => tr(template).replace(/\{(\d+)\}/g, (_, i) => String(values[i] ?? ''));
  Object.assign(englishItemWords, {
    '市场已刷新': 'Market refreshed',
    '组合包': 'Combo packs',
    '组合包刷新': 'Combo packs reset in',
    '组合包已刷新': 'Combo packs refreshed',
    '道具卡': 'Item Card', '携带道具': 'Held item', '不分世代与版本': 'All generations and versions',
    '可装配至出战宝可梦道具槽': 'Equip in a Pokémon’s item slot', '版本': 'Version',
    '全通用': 'All versions', '分类': 'Category', '触发': 'Trigger', '通用': 'General',
    '形态变化': 'Form Change', '招式强化': 'Move Enhancement',
    '属性强化': 'Type Boost', '属性抗性果': 'Resistance Berry', '道具标签': 'Item Tags',
    '道具': 'Item', '对战携带效果': 'Battle Effect', '战斗中无效果。': 'No effect in battle.',
    '选择道具': 'Choose Item', '道具槽': 'Item Slot', '卸下道具': 'Unequip Item', '点击装备': 'Equip an item',
    '＋ 道具槽': '+ Item Slot', '已在其它槽位装备': 'Equipped in another slot',
    '（当前）': ' (equipped)', '当前卡池不产出。': 'No longer drops from packs.'
  });
  for (const [type, zh] of Object.entries(TYPE_CN)) {
    englishItemWords[zh] = titleCase(type);
    englishItemWords[zh + '系'] = titleCase(type) + ' type';
  }
  const wholePercentText = text => text.replace(/(\d+\.\d+)(\s*(?:[%％]|个百分点))/g,
    (_, value, suffix) => `${Math.round(Number(value))}${suffix}`);
  function describeItem(item){
    const key = item.effectType === 'typeResistMultiplier' && item.effectTypeFilter === 'normal'
      ? 'normalResist' : item.effectType;
    const [trigger, triggerEn, description, descriptionEn] = P.itemCopy?.[key] || [];
    if (!description) return item;
    const value = item.effectValue;
    const pct = number => Math.round(number * 100);
    const fields = {percent: pct(value), bonus: pct(value - 1), reduction: pct(1 - value)};
    const format = (text, type) => wholePercentText(text.replace(/\{(\w+)\}/g, (_, field) => field === 'type' ? type : fields[field]));
    const text = format(description, TYPE_CN[item.effectTypeFilter] || '');
    const textEn = format(descriptionEn, titleCase(item.effectTypeFilter || ''));
    englishItemWords[trigger] = triggerEn;
    englishItemWords[text] = textEn;
    englishItemWords[item.name] = item.key === 'kings-rock' ? "King's Rock" : item.key.split('-').map(titleCase).join(' ');
    return {...item, tier: Math.max(1, item.tier), description: text, triggerLabel: trigger};
  }
  const ITEM_BY_CARD_ID = new Map(ITEMS.map(item => [item.cardId, describeItem(item)]));
  const specialTier = sp => DIAMOND_VERS[sp.formType] ? DIAMOND_TIER : tierOf(sp.bst);
  const DIAMOND_VERS = { mega: ['x', 'y', 'or', 'as'], gmax: ['sword', 'shield'], ultra: ['us', 'um'] };
  const DIAMOND_IDS = SPECIAL.filter(sp => specialTier(sp) === DIAMOND_TIER).map(sp => sp.id);
  const DIAMOND_BY_TYPE = {};
  for (const id of DIAMOND_IDS){
    for (const t of SPECIAL_BY_ID.get(id).types) (DIAMOND_BY_TYPE[t] ||= []).push(id);
  }
  const VER_BY_ID = new Map(CARD_VERS.map((v, i) => [v.id, i]));
  function legacySpecialVersion(sp){
    const pool = DIAMOND_VERS[sp.formType];
    if (!pool) return specialVersion(sp);
    return VER_BY_ID.get(pool[hashStr(String(sp.id)) % pool.length]) ?? 0;
  }
  function specialVersion(sp){
    const pool = sp.versions;
    if (pool?.length) return VER_BY_ID.get(pool[hashStr(String(sp.id)) % pool.length]) ?? 0;
    return DIAMOND_VERS[sp.formType] ? legacySpecialVersion(sp) : 0;
  }
  function isMonKey(key){ const id = Number(String(key).split(':')[0]); return MON_BY_ID.has(id) || SPECIAL_BY_ID.has(id); }
  function isSpecialKey(key){ const id = Number(String(key).split(':')[0]); return SPECIAL_BY_ID.has(id); }
  function isMoveKey(key){ const id = Number(String(key).split(':')[0]); return MOVE_BY_CARD_ID.has(id); }
  function isItemKey(key){ const id = Number(String(key).split(':')[0]); return ITEM_BY_CARD_ID.has(id); }

  /* ---------- 性格（25 种，规则与原作一致：一项 ×1.1、一项 ×0.9，HP 不受影响） ---------- */
  const STAT_CN = ['HP', '攻击', '防御', '特攻', '特防', '速度'];
  /* [名称, 上升项, 下降项]，-1 = 无；五项“无修正”对应原作的 Hardy/Docile/Bashful/Quirky/Serious */
  const NATURES = [
    ['勤奋', -1, -1], ['坦率', -1, -1], ['害羞', -1, -1], ['浮躁', -1, -1], ['认真', -1, -1],
    ['孤独', 1, 2], ['固执', 1, 3], ['顽皮', 1, 4], ['勇敢', 1, 5],
    ['大胆', 2, 1], ['淘气', 2, 3], ['乐天', 2, 4], ['悠闲', 2, 5],
    ['内敛', 3, 1], ['马虎', 3, 2], ['慢吞吞', 3, 4], ['冷静', 3, 5],
    ['温和', 4, 1], ['温顺', 4, 2], ['慎重', 4, 3], ['自大', 4, 5],
    ['胆小', 5, 1], ['急躁', 5, 2], ['开朗', 5, 3], ['天真', 5, 4]
  ];
  function hashStr(str){
    let h = 2166136261;
    for (let i = 0; i < str.length; i++){ h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  const NAT_COUNT = NATURES.length;                 // 25
  const natureAt = idx => {
    const n = NATURES[((idx % NAT_COUNT) + NAT_COUNT) % NAT_COUNT];
    return {name: n[0], up: n[1], down: n[2], idx: ((idx % NAT_COUNT) + NAT_COUNT) % NAT_COUNT};
  };
  /* 性格是卡片身份的一部分：同一只宝可梦的不同性格算不同卡 */
  function natureOf(id, vi){ return natureAt(hashStr(id + '@' + vi) % NAT_COUNT); }
  function natureStats(base, nat){
    return base.map((v, i) => {
      if (i === 0 || (nat.up !== i && nat.down !== i)) return v;   // HP 永不受性格影响
      return nat.up === i ? Math.floor(v * 1.1) : Math.floor(v * 0.9);
    });
  }
  function enhancedStats(base, nat, level, key){
    const stats = natureStats(base, nat);
    if (!level) return stats;
    const [first, second, ...others] = base.map((_, i) => i)
      .sort((a, b) => base[b] - base[a] || a - b);
    stats[first] += 2 * level;
    stats[second] += 2 * level;
    // 同一卡键的每级分配可重现，读档与联机双方用相同结果。
    const rng = randomFor(hashStr(key), 2026);
    for (let i = 0; i < level; i++){
      const a = Math.floor(rng() * 4);
      const b = Math.floor(rng() * 3);
      stats[others[a]]++;
      stats[others[b < a ? b : b + 1]]++;
    }
    return stats;
  }
  function natureText(nat){
    return nat.up < 0 ? '无修正' : `${STAT_CN[nat.up]} +10%　${STAT_CN[nat.down]} -10%`;
  }

  /* 每个版本、每个稀有度的真实池子 */
  const VPOOL = VERS.map(v => {
    const set = ROSTER_SET[v.dex] || new Set();
    const buckets = [[], [], [], [], []];
    for (const m of MON) if (set.has(m[0])) buckets[tierOf(monBst(m, v.gen))].push(m[0]);
    return buckets;
  });
  const variantPoolVersions = {lgp: 'yellow', lge: 'yellow', za: 'violet'};
  for (const form of SPECIAL.filter(sp => specialTier(sp) < DIAMOND_TIER)){
    const vi = specialVersion(form), version = CARD_VERS[vi];
    // 独立版本的形态一起进入同地区或世代的常规包池。
    const poolIndex = vi < VERS.length ? vi : VER_BY_ID.get(variantPoolVersions[version.id]);
    VPOOL[poolIndex][specialTier(form)].push(form.id);
  }

  /* 卡包：只保留五种精灵球 */
  const BALLS = {
    poke:    {top:'#e3372e', bottom:'#f4f1ea', accent:'#ff6a55', deco:'none'},
    great:   {top:'#2f6fc4', bottom:'#f4f1ea', accent:'#6aa8ff', deco:'waves'},
    ultra:   {top:'#23232b', bottom:'#f4f1ea', accent:'#f2c53d', deco:'chevron'},
    beast:   {top:'#16233f', bottom:'#f4f1ea', accent:'#dcbd84', deco:'rings'},
    master:  {top:'#6b3fa0', bottom:'#f4f1ea', accent:'#ff8ec7', deco:'m'},
    repeat:  {top:'#d9601f', bottom:'#f4f1ea', accent:'#ffb27a', deco:'dots'},
    lure:    {top:'#e04b3a', bottom:'#f4f1ea', accent:'#ffd166', deco:'hooks'},
    dive:    {top:'#2e7fc4', bottom:'#dff0ff', accent:'#8fd8ff', deco:'waves'},
    fast:    {top:'#f0c53a', bottom:'#f4f1ea', accent:'#e04b3a', deco:'bolt'},
    friend:  {top:'#58a94a', bottom:'#f4f1ea', accent:'#c7f08a', deco:'leaf'},
    premier: {top:'#f2f0ea', bottom:'#f4f1ea', accent:'#e3372e', deco:'none'},
    level:   {top:'#e0453a', bottom:'#f4f1ea', accent:'#f7d34a', deco:'chevron'},
    heal:    {top:'#f2a8c4', bottom:'#f4f1ea', accent:'#ffffff', deco:'cross'},
    safari:  {top:'#8a9a4a', bottom:'#f4f1ea', accent:'#d8e08a', deco:'dots'},
    quick:   {top:'#3fa9d8', bottom:'#f4f1ea', accent:'#f7e04a', deco:'bolt'},
    dream:   {top:'#c98ad0', bottom:'#f4f1ea', accent:'#ffe3f4', deco:'dots'},
    nest:    {top:'#7ab648', bottom:'#f4f1ea', accent:'#f7e04a', deco:'leaf'},
    timer:   {top:'#d8d2c4', bottom:'#f4f1ea', accent:'#33343d', deco:'clock'},
    dusk:    {top:'#2b2b33', bottom:'#f4f1ea', accent:'#8ee06a', deco:'dots'},
    luxury:  {top:'#1c1c22', bottom:'#f4f1ea', accent:'#dcbd84', deco:'stripes'},
    moon:    {top:'#1b2a4a', bottom:'#f4f1ea', accent:'#f7e04a', deco:'crescent'},
    heavy:   {top:'#6b7280', bottom:'#e6e8ee', accent:'#c3ccdd', deco:'stripes'},
    love:    {top:'#f08ab0', bottom:'#f4f1ea', accent:'#ffffff', deco:'heart'},
    gsBlue:  {top:'#3e8ac9', bottom:'#d5edff', accent:'#d4edff', deco:'gs'},
    gsGold:  {top:'#bb8539', bottom:'#f1ebe1', accent:'#ffe0a0', deco:'gs'},
    gsViolet:{top:'#8755c9', bottom:'#eadcf8', accent:'#ebd5ff', deco:'gs'},
    gsGreen: {top:'#358768', bottom:'#d5f2df', accent:'#bff3cd', deco:'gs'},
    candy:   {top:'#48b8ff', bottom:'#e9f7ff', accent:'#b6f2ff', deco:'candy'}
  };
  /* 每版本 × 属性 × 稀有度的细分池子 */
  const TPOOL_T = VPOOL.map(pool => {
    const out = {};
    pool.forEach((ids, tier) => ids.forEach(id => {
      const types = SPECIAL_BY_ID.get(id)?.types ?? MON_BY_ID.get(id)[2];
      for (const type of types) (out[type] ||= [[], [], [], [], []])[tier].push(id);
    }));
    return out;
  });
  /* 按属性池的真实分布计算属性球的稀有度权重。 */
  for (const key in PACK_CONF){
    const conf = PACK_CONF[key];
    if (!conf.type) continue;
    const counts = [0, 0, 0, 0, 0];
    for (const byType of TPOOL_T){
      byType[conf.type]?.forEach((bucket, tier) => { counts[tier] += bucket.length; });
    }
    const total = counts.reduce((a, b) => a + b, 0) || 1;
    // 真实池子分布 × 稀有度衰减（越往上越难出）
    const DAMP = [1, 1, .55, .30, .16];
    const raw = counts.map((c, i) => (c / total) * DAMP[i]);
    const sum = raw.reduce((a, b) => a + b, 0) || 1;
    conf.weights = raw.map(w => +(w / sum * 100).toFixed(1));
    // 硬上限：属性池再豪华也不能让 UR/SSR 泛滥，溢出量并入 SR
    if (conf.weights[4] > 2){ conf.weights[2] += conf.weights[4] - 2; conf.weights[4] = 2; }
    if (conf.weights[3] > 7){ conf.weights[2] += conf.weights[3] - 7; conf.weights[3] = 7; }
    conf.weights = conf.weights.map(w => +w.toFixed(1));
    conf.labels = counts.map((c, i) => c > 0 ? ['N','R','SR','SSR','UR'][i] : null).filter(Boolean);
  }
  for (const key in PACK_CONF){
    const conf = PACK_CONF[key];
    const prev = PACK_KINDS[key] || {};
    PACK_KINDS[key] = Object.assign({}, prev, {
      name: conf.name, weights: conf.weights?.slice() ?? [], groups: null,
      filter: null, lon: null, sky: null, shelf: conf.shelf ?? null, famous: false, ball: conf.ball
    });
  }

  const PACK_GRADES = ['N', 'R', 'SR', 'SSR', 'UR', 'DR'];
  const pick = list => list[Math.floor(Math.random() * list.length)];
  function normalizePackWeights(weights){
    const total = weights.reduce((sum, value) => sum + value, 0);
    return total ? weights.map(weight => weight / total) : null;
  }
  function rollPackGrade(odds){
    let roll = Math.random();
    for (let grade = 0; grade < odds.length; grade++){
      roll -= odds[grade];
      if (roll < 0) return grade;
    }
    return odds.findLastIndex(chance => chance > 0);
  }
  function pokemonPackPool(conf, vi){
    const buckets = conf.type ? TPOOL_T[vi][conf.type] : VPOOL[vi];
    if (!buckets) return null;
    const weights = conf.weights.map((weight, grade) => buckets[grade].length ? weight : 0);
    if (conf.type){
      const fallback = [2, 1, 0, 3, 4].find(grade => buckets[grade].length);
      if (fallback === undefined) return null;
      weights[fallback] += conf.weights.reduce((sum, weight, grade) => sum + weight - weights[grade], 0);
      if (buckets[2].length) {
        weights[2] += (weights[3] + weights[4]) * .3;
        weights[3] *= .7;
        weights[4] *= .7;
      }
    }
    const odds = normalizePackWeights(weights);
    return odds ? {vi, buckets, odds} : null;
  }
  const pokemonPackPools = new Map(Object.values(PACK_CONF).filter(conf => conf.kind !== 'candy' && !conf.slots).map(conf =>
    [conf, VERS.map((_, vi) => pokemonPackPool(conf, vi)).filter(Boolean)]));

  function monCard(id, vi, natIdx, level){
    if (id >= 10001 && id <= 29999){
      const sp = SPECIAL_BY_ID.get(id);
      if (sp) return specialCard(sp, natIdx, level);
    }
    const m = MON_BY_ID.get(id) || MON[0];
    const ver = VERS[vi] || VERS[0];
    const nat = natIdx == null ? natureOf(m[0], vi) : natureAt(natIdx);
    const code = vi * NAT_COUNT + nat.idx;
    const key = m[0] + ':' + code;
    const enhancement = enhancementLevel(level ?? save.enhancements[key]);
    const base = monBase(m, ver.gen), bst = monBst(m, ver.gen), tier = tierOf(bst);
    const stats = enhancedStats(base, nat, enhancement, key);
    const attributes = stats.map((score, i) => ({
      name: STAT_CN[i], score, base: base[i],
      rank: Math.round(score * 37), scoreRank: Math.round(score * 37),
      tier: score >= 120 ? 2 : score >= 90 ? 1 : 0,
      up: nat.up === i, down: nat.down === i
    }));
    return {
      id: m[0], name: m[1], female: false,
      birth: ver.year, month: 0, birthMonth: 0, year: ver.year,
      age: code, life: 720, remaining: Math.max(0, 720 - bst), maxAge: 720, bst,
      nation: '第' + m[5] + '世代', place: REGION[ver.dex] || '未知', era: ver.name, role: '',
      wish: null, wishKind: null, wishId: 0,
      attributes, tags: [], x: 0, score: bst, tier,
      art: 'modern', profile: 'pokemon', historical: null,
      __mon: { id: m[0], name: m[1], types: m[2], base, stats, bst, gen: m[5],
               flag: m[6], ver, vi, nat: nat.idx, nature: nat.name, up: nat.up, down: nat.down, enhancement, tier,
               ability: ver.gen >= m[5] ? abilityFor(P.abilities,m[0],ver) : null }
    };
  }
  function specialCard(sp, natIdx, level){
    const vi = specialVersion(sp), ver = CARD_VERS[vi] || VERS[0];
    // The saved card code keeps its original version index so existing cards and upgrades still resolve.
    const savedVi = legacySpecialVersion(sp);
    const nat = natIdx == null ? natureOf(sp.id, savedVi) : natureAt(natIdx);
    const code = savedVi * NAT_COUNT + nat.idx;
    const key = sp.id + ':' + code;
    const enhancement = enhancementLevel(level ?? save.enhancements[key]);
    const stats = enhancedStats(sp.stats, nat, enhancement, key);
    const tier = specialTier(sp), isDiamond = tier === DIAMOND_TIER;
    const attributes = stats.map((score, i) => ({
      name: STAT_CN[i], score, base: sp.stats[i],
      rank: Math.round(score * 37), scoreRank: Math.round(score * 37),
      tier: score >= 120 ? 2 : score >= 90 ? 1 : 0,
      up: nat.up === i, down: nat.down === i
    }));
    return {
      id: sp.id, name: sp.name, female: false,
      birth: ver.year, month: 0, birthMonth: 0, year: ver.year,
      age: code, life: 720, remaining: Math.max(0, 720 - sp.bst), maxAge: 720, bst: sp.bst,
      nation: '第' + ver.gen + '世代', place: isDiamond ? '钻石限定' : sp.region ? '地区形态' : '特殊形态', era: ver.name, role: '',
      wish: null, wishKind: null, wishId: 0,
      attributes, tags: [], x: 0, score: sp.bst, tier,
      art: 'modern', profile: 'pokemon', historical: null,
      __mon: { id: sp.id, name: sp.name, types: sp.types, base: sp.stats, stats, bst: sp.bst, gen: ver.gen,
               flag: isDiamond ? 'D' : MON_BY_ID.get(sp.baseId)?.[6], ver, vi, nat: nat.idx, nature: nat.name, up: nat.up, down: nat.down, enhancement,
               isDiamond, formType: sp.formType, baseId: sp.baseId, tier, ability: abilityFor(P.abilities,sp.id,ver) }
    };
  }
  function moveCard(cardId){
    const mv = MOVE_BY_CARD_ID.get(cardId);
    if (!mv) return null;
    const attrIdx = mv.damageClass === 'special' ? 3 : 1;
    const attributes = STAT_CN.map((name, i) => {
      const score = i === attrIdx ? mv.power : 0;
      return { name, score, base: score, rank: Math.round(score * 37), scoreRank: Math.round(score * 37),
               tier: score >= 120 ? 2 : score >= 90 ? 1 : 0, up: false, down: false };
    });
    return {
      id: mv.cardId, name: mv.name, female: false,
      birth: 0, month: 0, birthMonth: 0, year: 0,
      age: 0, life: 720, remaining: 0, maxAge: 720, bst: mv.power,
      nation: '技能卡', place: TYPE_CN[mv.type] || mv.type, era: '第' + mv.gen + '世代', role: '',
      wish: null, wishKind: null, wishId: 0,
      attributes, tags: [], x: 0, score: mv.power, tier: mv.tier,
      art: 'modern', profile: 'pokemon', historical: null,
      __move: { ...mv, description: wholePercentText(mv.description || ''), key: mv.cardId + ':0', moveKey: mv.key,
        iconPath: `art/types/${mv.type}.webp` }
    };
  }
  function itemCard(cardId){
    const it = ITEM_BY_CARD_ID.get(cardId);
    if (!it) return null;
    const attributes = STAT_CN.map(name => ({ name, score: 0, base: 0, rank: 0, scoreRank: 0, tier: 0, up: false, down: false }));
    return {
      id: it.cardId, name: it.name, female: false,
      birth: 0, month: 0, birthMonth: 0, year: 0,
      age: 0, life: 720, remaining: 0, maxAge: 720, bst: it.tier * 100,
      nation: '道具卡', place: it.category || '通用', era: '', role: '',
      wish: null, wishKind: null, wishId: 0,
      attributes, tags: [], x: 0, score: it.tier * 100, tier: it.tier,
      art: 'modern', profile: 'pokemon', historical: null,
      __item: { ...it, key: it.cardId + ':0', itemKey: it.key, iconPath: it.iconPath || 'art/items/' + it.key + '.webp' }
    };
  }

  /* ---------- 卡图 ---------- */
  const artCache = new Map();
  const versionArt = Object.fromEntries(
    Object.entries(P.art || {}).map(([set, ids]) => [set, new Set(ids)])
  );
  function artPath(mon){
    if (mon.formType) return `art/special/${mon.id}.webp`;
    const set = mon.ver?.set;
    const folder = versionArt[set]?.has(mon.id) ? set : 'default';
    return `art/${folder}/${mon.id}.webp`;
  }
  function loadArt(mon, cb){
    const src = artPath(mon), fb = `art/default/${mon.baseId || mon.id}.webp`;
    if (artCache.has(src)) return cb(artCache.get(src));
    const img = new Image();
    img.onload = () => { artCache.set(src, img); cb(img); };
    img.onerror = () => {
      if (src === fb) return cb(null);
      const alt = new Image();
      alt.onload = () => { artCache.set(src, alt); cb(alt); };
      alt.onerror = () => cb(null);
      alt.src = fb;
    };
    img.src = src;
  }
  const _portrait = portrait;
  portrait = function(canvas, p){
    if (p && p.__move) return drawMovePortrait(canvas, p.__move);
    if (p && p.__item) return drawItemPortrait(canvas, p.__item);
    if (!p || !p.__mon) return _portrait(canvas, p);
    const mon = p.__mon, ctx = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
    canvas.style.imageRendering = 'auto';
    ctx.clearRect(0, 0, w, h);
    const g = ctx.createRadialGradient(w * .5, h * .46, h * .05, w * .5, h * .5, w * .62);
    g.addColorStop(0, hexA(mon.ver.color, .55));
    g.addColorStop(.55, hexA(mon.ver.color, .14));
    g.addColorStop(1, 'rgba(8,8,14,0)');
    ctx.fillStyle = '#0c0b13'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,.05)'; ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 24){ ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    loadArt(mon, img => {
      if (!img) return;
      const pad = h * .08;
      const scale = Math.min((w - pad * 2) / img.width, (h - pad * 2) / img.height);
      const dw = img.width * scale, dh = img.height * scale;
      ctx.save();
      ctx.imageSmoothingEnabled = img.width > 128;   // 像素精灵图用最近邻，别糊
      ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = h * .06; ctx.shadowOffsetY = h * .02;
      ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
      ctx.restore();
    });
  };
  function hexA(hex, a){
    const n = parseInt((hex || '#888888').slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  function loadImage(src, cb){
    const img = new Image();
    img.onload = () => cb(img);
    img.onerror = () => cb(null);
    img.src = src;
  }
  function drawMovePortrait(canvas, mv){
    const ctx = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
    canvas.style.imageRendering = 'auto';
    ctx.clearRect(0, 0, w, h);
    const col = TYPE_COLOR[mv.type] || '#6890f0';
    // 能量底纹
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#0d0c18');
    bg.addColorStop(.5, mix(col, '#110f1d', .72));
    bg.addColorStop(1, '#090912');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    const glow = ctx.createRadialGradient(w * .5, h * .48, h * .04, w * .5, h * .48, w * .56);
    glow.addColorStop(0, hexA(col, .65));
    glow.addColorStop(.5, hexA(col, .18));
    glow.addColorStop(1, 'rgba(8,8,14,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
    loadImage(mv.iconPath, img => {
      if (!img) return;
      const size = Math.min(w, h) * .68;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.shadowColor = '#0008';
      ctx.shadowBlur = h * .045;
      ctx.drawImage(img, (w - size) / 2, (h - size) / 2, size, size);
      ctx.restore();
    });
  }
  function drawItemPortrait(canvas, it){
    const ctx = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
    canvas.style.imageRendering = 'auto';
    ctx.clearRect(0, 0, w, h);
    const col = (it.effectTypeFilter && TYPE_COLOR[it.effectTypeFilter]) || '#e0b35e';
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#100e1b');
    bg.addColorStop(.55, mix(col, '#141122', .78));
    bg.addColorStop(1, '#0b0a14');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    const g = ctx.createRadialGradient(w * .5, h * .46, h * .04, w * .5, h * .46, w * .52);
    g.addColorStop(0, hexA(col, .46));
    g.addColorStop(.55, hexA(col, .14));
    g.addColorStop(1, 'rgba(8,8,14,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // 展示光台环
    ctx.save();
    ctx.strokeStyle = hexA(col, .45);
    ctx.lineWidth = Math.max(1.2, h * .01);
    ctx.beginPath(); ctx.arc(w * .5, h * .47, h * .34, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.16)';
    ctx.beginPath(); ctx.arc(w * .5, h * .47, h * .28, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    loadImage(it.iconPath, img => {
      if (!img) return;
      const pad = h * .2;
      const scale = Math.min((w - pad * 2) / img.width, (h - pad * 2) / img.height);
      const dw = img.width * scale, dh = img.height * scale;
      ctx.save();
      ctx.imageSmoothingEnabled = img.width > 64;
      ctx.shadowColor = hexA(col, .55); ctx.shadowBlur = h * .09;
      ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2 - h * .02, dw, dh);
      ctx.restore();
    });
  }

  /* ---------- 抽卡 ---------- */
  const ITEMS_BY_TIER = {};
  for (const it of ITEMS) if (it.obtainable) (ITEMS_BY_TIER[it.tier] || (ITEMS_BY_TIER[it.tier] = [])).push(it.cardId);
  const candyOdds = normalizePackWeights(PACK_CONF.candy.weights.map((weight, grade) => ITEMS_BY_TIER[grade]?.length ? weight : 0));
  const MOVES_BY_TIER = PACK_GRADES.map((_, tier) => MOVES.filter(move => !move.base && !move.legacy && move.tier === tier).map(move => move.cardId));
  const MOVES_BY_TYPE = new Map(typeBallPacks.map(key => {
    const {type} = PACK_CONF[key];
    return [type, MOVES_BY_TIER.map(ids => ids.filter(id => MOVE_BY_CARD_ID.get(id).type === type))];
  }));
  const skillOdds = normalizePackWeights([0, 1000, 500, 300, 180, 20]);
  const skillShare = .55;
  function drawTypeSkill(type, grade){
    const ids = MOVES_BY_TYPE.get(type)?.[grade];
    return ids?.length && Math.random() < skillShare ? moveCard(pick(ids)) : null;
  }
  const pokemonPackOdds = new Map([...pokemonPackPools].map(([conf, pools]) => {
    const odds = PACK_GRADES.slice(0, DIAMOND_TIER).map(() => 0);
    for (const pool of pools) pool.odds.forEach((chance, grade) => {
      odds[grade] += chance / pools.length;
    });
    const ur = odds[4];
    // With very scarce UR, DR stays below ~51% of UR; the curve approaches 0.5% in high-tier packs.
    if (conf.diaOnly) return [conf, [0, 0, 0, 0, 0, 1]];
    const diamond = DIAMOND_CAP * (1 + DIAMOND_UR_SCALE) * ur / (ur + DIAMOND_UR_SCALE);
    return [conf, [...odds.map(chance => chance * (1 - diamond)), diamond]];
  }));
  const shelfDraws = Array.from({length: PACK_GRADES.length}, () => new Map());
  const selectedDraws = new Map();
  function addShelfDraw(id, vi, bst, tier){
    function add(pool){
      const versions = pool.get(id) ?? [];
      versions.push({id, vi, bst, tier, dex: SPECIAL_BY_ID.get(id)?.baseId ?? id});
      pool.set(id, versions);
    }
    add(shelfDraws[tier]);
    if (bst >= 590 && bst <= 670) add(selectedDraws);
  }
  VPOOL.forEach((buckets, vi) => buckets.forEach((ids, tier) => ids.forEach(id => {
    const bst = SPECIAL_BY_ID.get(id)?.bst ?? monBst(MON_BY_ID.get(id), VERS[vi].gen);
    addShelfDraw(id, vi, bst, tier);
  })));
  for (const id of DIAMOND_IDS){
    const sp = SPECIAL_BY_ID.get(id);
    addShelfDraw(id, specialVersion(sp), sp.bst, DIAMOND_TIER);
  }
  const inverseBst = card => 1 / card.bst;
  const shelfDrawTable = (pool, weight) => Array.from(pool.values(), versions => [
    versions.reduce((sum, card) => sum + weight(card), 0) / versions.length,
    versions
  ]);
  const shelfSsr = Array.from(shelfDraws[3].values());
  const shelfUr = shelfDrawTable(shelfDraws[4], inverseBst);
  const shelfMixed = [...shelfUr, ...shelfDrawTable(shelfDraws[DIAMOND_TIER], inverseBst)];
  const shelfSelected = shelfDrawTable(selectedDraws, inverseBst);
  function shelfSlotOdds(slot){
    const table = slot === 'selected' ? shelfSelected : shelfMixed;
    const weights = PACK_GRADES.map(() => 0);
    for (const [weight, versions] of table){
      const versionTotal = versions.reduce((sum, card) => sum + inverseBst(card), 0);
      for (const card of versions) weights[card.tier] += weight * inverseBst(card) / versionTotal;
    }
    return normalizePackWeights(weights);
  }
  const slotOdds = {mixed: shelfSlotOdds('mixed'), selected: shelfSlotOdds('selected')};
  for (const key of specialShelfPacks){
    const conf = PACK_CONF[key];
    const odds = PACK_GRADES.map((_, i) => conf.slots.reduce((sum, slot) =>
      sum + (typeof slot === 'number' ? Number(slot === i) : slotOdds[slot][i]), 0) / conf.slots.length);
    pokemonPackOdds.set(conf, odds);
    PACK_KINDS[key].weights = odds;
  }
  function packOdds(conf){
    return conf.kind === 'candy' ? skillOdds.map((chance, grade) => chance * skillShare + (candyOdds[grade] || 0) * (1 - skillShare)) : pokemonPackOdds.get(conf);
  }
  function drawShelfCard(conf, drawn){
    const slot = conf.slots[drawn.length];
    let card;
    if (slot === 3){
      card = pick(pick(shelfSsr));
    } else {
      let table = slot === 4 ? shelfUr : shelfMixed;
      if (slot === 'selected'){
        const ids = new Set(drawn.map(key => {
          const id = Number(key.split(':')[0]);
          return SPECIAL_BY_ID.get(id)?.baseId ?? id;
        }));
        table = shelfSelected.filter(([, versions]) => !ids.has(versions[0].dex));
      }
      const versions = weighted(table, Math.random);
      card = weighted(versions.map(card => [inverseBst(card), card]), Math.random);
    }
    return monCard(card.id, card.vi, Math.floor(Math.random() * NAT_COUNT));
  }
  /* 钻石池：权重 = 1 / 种族值 —— 种族值越高，开出概率越低 */
  const DIA_WEIGHTS = new WeakMap();
  function diaWeightTable(ids){
    let table = DIA_WEIGHTS.get(ids);
    if (table) return table;
    const cum = [];
    let total = 0;
    for (const id of ids){
      const sp = SPECIAL_BY_ID.get(id);
      total += 1 / Math.max(1, sp ? sp.bst : 600);
      cum.push(total);
    }
    table = {ids, cum, total};
    DIA_WEIGHTS.set(ids, table);
    return table;
  }
  function pickDia(pool){
    const ids = (pool && pool.length) ? pool : DIAMOND_IDS;
    const table = diaWeightTable(ids);
    const roll = Math.random() * table.total;
    for (let i = 0; i < table.cum.length; i++) if (roll < table.cum[i]) return table.ids[i];
    return table.ids[table.ids.length - 1];
  }

  const _drawFromPack = drawFromPack;
  drawFromPack = function(key, state, lv, drawn = []){
    const k = String(key).split(':')[0], conf = PACK_CONF[k] || PACK_CONF.base;
    if (conf.slots) return {person: drawShelfCard(conf, drawn), queue: []};
    if (conf.kind === 'candy'){
      const person = Math.random() < skillShare
        ? moveCard(pick(MOVES_BY_TIER[rollPackGrade(skillOdds)]))
        : itemCard(pick(ITEMS_BY_TIER[rollPackGrade(candyOdds)]));
      return {person, queue: []};
    }
    if (Math.random() < packOdds(conf)[DIAMOND_TIER]){
      const skill = drawTypeSkill(conf.type, DIAMOND_TIER);
      return {person: skill || monCard(pickDia(DIAMOND_BY_TYPE[conf.type]), 0, Math.floor(Math.random() * NAT_COUNT)), queue: []};
    }
    const pool = pick(pokemonPackPools.get(conf));
    if (!pool) return _drawFromPack(key, state, lv);
    const grade = rollPackGrade(pool.odds);
    const skill = drawTypeSkill(conf.type, grade);
    if (skill) return {person: skill, queue: []};
    const id = pick(pool.buckets[grade]);
    return {person: monCard(id, pool.vi, Math.floor(Math.random() * NAT_COUNT)), queue: []};
  };
  drawPerson = function(){ return monCard(MON[Math.floor(Math.random() * MON.length)], Math.floor(Math.random() * VERS.length), Math.floor(Math.random() * NAT_COUNT)); };
  function pokemonFromKey(key, level){
    const parts = String(key).split(':');
    const id = Number(parts[0]), code = Number(parts[1]);
    if (!isFinite(id)) return monCard(MON[0][0], 0, 0, level);
    if (id >= 30001 && id <= 39999) return moveCard(id);
    if (id >= 40001 && id <= 49999) return itemCard(id);
    const vi = Math.floor((isFinite(code) ? code : 0) / NAT_COUNT);
    const nat = (isFinite(code) ? code : 0) % NAT_COUNT;
    return monCard(id, Math.max(0, Math.min(VERS.length - 1, vi)), nat, level);
  }
  loadPerson = key => pokemonFromKey(key);
  pending = savedPending();

  /* 强化规则：抽到「同版本 + 同一种宝可梦」的重复卡时，从已有的同款里随机挑一张 +1
     （性格不同也算同款；例如已有 5 只「红版超梦」，再抽到红版超梦就随机强化其中一只） */
  const enhancementGroup = key => {
    const colon = key.indexOf(':');
    return key.slice(0, colon) + ':' + Math.floor(Number(key.slice(colon + 1)) / NAT_COUNT);
  };
  const collectOriginal = collectCard;
  collectCard = function(who, queue, received, batchCollection){
    if (!received || !who.__mon) return collectOriginal(who, queue, received, batchCollection);
    const key = personKey(who), group = enhancementGroup(key);
    if (batchCollection && !batchCollection.groups){
      const groups = batchCollection.groups = new Map();
      for (const ownedKey of save.keys){
        const ownedGroup = enhancementGroup(ownedKey);
        if (!groups.has(ownedGroup)) groups.set(ownedGroup, []);
        groups.get(ownedGroup).push(ownedKey);
      }
    }
    const groups = batchCollection?.groups;
    const pool = groups ? (groups.get(group) ?? []) : save.keys.filter(k => enhancementGroup(k) === group);
    const previousCount = pool.length;
    const first = collectOriginal(who, queue, received, batchCollection);
    if (groups && first){
      pool.push(key);
      if (!previousCount) groups.set(group, pool);
    }
    if (!previousCount) return first;
    const target = pool[Math.floor(Math.random() * previousCount)];
    const level = enhancementLevel(save.enhancements[target]);
    if (level >= MAX_ENHANCEMENT) return first;
    const nextLevel = level + 1;
    save.enhancements[target] = nextLevel;
    const upgraded = pokemonFromKey(target, nextLevel);
    who.enhancementNotice = `强化 +${nextLevel}：${upgraded.name}（${upgraded.__mon.nature}）`;
    if (target === key){
      who.attributes = upgraded.attributes;
      who.__mon = upgraded.__mon;
    }
    return first;
  };

  /* 人物专属的“戏剧/命运”事件不再触发（那套依赖历史人物数据） */
  advanceDrama = function(state){ return {left: state.left, targets: state.targets, queue: state.queue}; };

  /* 市场免费货架改成经验制：奖励就是 MARKET_FREE（黄金大师球 / goldFamous:1），
     每 1000 点经验领 1 个，进度从 0 开始累积
     expTotal 优先读存档里的累计经验，没有就按 等级×10 + 当前格 推出来 */
  const CLAIM_EXP = 1000;
  const expTotal = () => {
    const L = (save && save.level) || {};
    if (Number.isFinite(L.expTotal)) return Math.max(0, L.expTotal);
    return Math.max(0, ((L.lv || 1) - 1) * 10 + (L.charge || 0));
  };
  const claimExp = state => (state && Number.isFinite(state.goldClaimExp) && state.goldClaimExp >= 0 ? state.goldClaimExp : 0);
  goldNeed = function(state){ return claimExp(state) + CLAIM_EXP; };
  window.__pkGoldTaken = state => expTotal() < goldNeed(state);
  window.__pkExpNeed = state => {
    const need = goldNeed(state), cur = expTotal();
    return cur >= need ? '已达成 · 可免费领取' : `经验 ${cur} / ${need}`;
  };
  /* 进度条：文字 + 一条细条，跟着 renderMarket / 领取后刷新 */
  function paintClaimBar(state){
    const timer = byId('freeTimer');
    if (!timer) return;
    state = state || marketState();
    const base = claimExp(state), need = goldNeed(state), cur = expTotal();
    const span = Math.max(1, need - base);
    const p = Math.max(0, Math.min(1, (cur - base) / span));
    timer.innerHTML = `<span>${cur >= need ? '已达成 · 可免费领取' : `经验 ${cur} / ${need}`}</span>`
      + `<i class="pk-claim-bar" style="--p:${p.toFixed(3)}" aria-hidden="true"></i>`;
  }
  function ensureMarketTopRow(){
    const free = byId('marketFree'), base = byId('baseOffer');
    if (!free || !base) return;
    let row = byId('pkMarketTopRow');
    if (!row){
      row = document.createElement('div');
      row.id = 'pkMarketTopRow';
      row.className = 'pk-market-top-row';
      free.parentNode.insertBefore(row, free);
    }
    if (free.parentNode !== row) row.appendChild(free);
    if (base.parentNode !== row) row.appendChild(base);
  }
  function decorateMarketGrid(){
    const grid = byId('marketGrid');
    if (!grid) return;
    grid.querySelectorAll('.offer').forEach(offer => {
      const c = offer.querySelector('canvas[data-mini]');
      const k = c ? String(c.dataset.mini || '').split(':')[0] : '';
      offer.classList.toggle('shelf-candy', k === 'candy');
      offer.classList.toggle('shelf-master', k === 'master');
      offer.classList.toggle('shelf-beast', k === 'beast');
    });
  }
  const _renderBaseOffer = renderBaseOffer;
  renderBaseOffer = function(){
    const out = _renderBaseOffer.apply(this, arguments);
    try { ensureMarketTopRow(); } catch (e){}
    return out;
  };
  const _renderMarket = renderMarket;
  renderMarket = function(){
    const out = _renderMarket.apply(this, arguments);
    try { ensureMarketTopRow(); paintClaimBar(); decorateMarketGrid(); } catch (e){}
    return out;
  };
  try {
    const st = document.createElement('style');
    st.textContent = `
      /* 市场顶部：黄金大师球 + 精灵球×5 同行并排展示 */
      #marketView{padding-bottom:8px}
      #marketView .market-bar{margin-bottom:8px}
      #marketGrid{gap:8px}
      #marketView .market-grid .offer{min-width:0;padding:7px 6px 6px;gap:5px}
      #marketView .market-grid .offer .offer-pack{
        --market-pack-width:clamp(39px,7.3svh,56px);
        width:var(--market-pack-width);height:calc(var(--market-pack-width) * 150 / 104);min-height:0;flex:none}
      #marketView .market-grid .offer-name{min-height:1.2em}
      #marketView .claim{min-height:32px}
      .pk-market-top-row{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:0 0 8px;align-items:stretch}
      .pk-market-top-row #marketFree,.pk-market-top-row #baseOffer{margin:0!important;min-width:0;display:flex}
      .pk-market-top-row #marketFree>.offer,.pk-market-top-row #baseOffer{
        flex:1;width:100%;flex-direction:row;align-items:center;
        gap:7px;padding:8px 7px;border-radius:16px;box-sizing:border-box}
      .pk-market-top-row .offer.free .offer-pack{width:clamp(32px,6.8svh,52px);margin:0;flex:none}
      #pkMarketTopRow .offer .free-side{min-width:0;flex:1;align-items:stretch;gap:4px;text-align:center}
      #pkMarketTopRow .offer-name{font-size:12px;line-height:1.2;letter-spacing:.02em;text-align:center}
      #pkMarketTopRow .claim{width:100%;height:32px;min-width:0;padding:0 3px;font-size:11px;letter-spacing:.04em;justify-content:center}
      #freeTimer{width:100%;display:flex;flex-direction:column;gap:4px;font-size:10px;line-height:1.25;margin:0!important;text-align:center}
      #freeTimer .pk-claim-bar{display:block;width:100%;height:5px;border-radius:99px;background:#ffffff24;position:relative;overflow:hidden;box-shadow:inset 0 1px 2px #00000033}
      #freeTimer .pk-claim-bar:after{content:"";position:absolute;left:0;top:0;bottom:0;width:calc(var(--p,0) * 100%);
        border-radius:99px;background:linear-gradient(90deg,#f5b938,#fff0b3 70%,#ffe27a);transition:width .35s ease}
      #pkMarketTopRow #baseTimer{margin:0!important;font-size:10px;min-height:13px;display:flex;align-items:center;justify-content:center}
      /* 神奇糖果 / 究极球 / 大师球货架专属视觉 */
      .offer.shelf-candy{--a:#7cd4ff;--lamp:#7ce8ffb8;--badge-outline:#102b4d;background:linear-gradient(168deg,#1f6fb8,#0f2a4c 72%,#1a3d6b)!important}
      .offer.shelf-candy .offer-name{color:#eefaff}
      .offer.shelf-candy .claim{background:linear-gradient(180deg,#b8f2ff,#64c7ff);color:#0b2440;box-shadow:inset 0 1px 0 #ffffff99}
      .offer.shelf-master{--a:#e0a8ff;--lamp:#c07effb0;--badge-outline:#27104a;background:linear-gradient(168deg,#6930a8,#240e44 74%,#3b1968)!important}
      .offer.shelf-master .offer-name{color:#f9efff}
      .offer.shelf-beast{--a:#f0cf88;--lamp:#dcbd84a8;--badge-outline:#14203b;background:linear-gradient(168deg,#213866,#121e38 75%,#1c2e54)!important}
      .offer.shelf-beast .offer-name{color:#fff4da}
    `;
    document.head.appendChild(st);
  } catch (e){}
  // 领取免费货架：先推进经验里程碑，再刷新 UI 与红点，消除领取后市场红点多 1 的 bug
  claimGoldPack = function(button, state){
    if (goldTaken(state)) return;                        // 先用旧的 goldClaimExp 判断能否领取
    state.goldClaimExp = goldNeed(state);                // 再推进里程碑（旧 + CLAIM_EXP）
    save.packs[MARKET_FREE] = (save.packs[MARKET_FREE] ?? 0) + 1;
    storeSave(); sfx('claim'); trophyBump('market');
    const offer = animateMarketClaim(button, SHELF_TIER.gold);
    button.disabled = true;
    try { paintClaimBar(state); } catch (e){}            // 原版用等级文案，这里改成经验进度
    setTimeout(() => {
      offer.classList.remove('claiming');
      const locked = goldTaken(state);
      offer.classList.toggle('locked', locked);
      button.disabled = locked;
    }, 520);
    updateMarketDot();
  };

  /* ---------- 卡面文字：把人物档案换成宝可梦资料 ---------- */
  const _renderPerson = renderPerson;
  renderPerson = function(p, source, animate){
    byId('binderNatureNav').hidden = true;
    byId('binderNatureProgress').hidden = true;
    const detail = byId('binderAbility');
    detail.hidden = source !== 'binder' || !p.__mon?.ability;
    if (!detail.hidden){
      const {id,name,trigger,description} = p.__mon.ability;
      const copy = LANG === 'en' ? pokemonAbilityCopy[id] : SHORT_ABILITY_TEXT[id] || abilityDescription(trigger,description);
      detail.innerHTML = `<strong>${safe(name)}</strong><p>${safe(copy)}</p>`;
    } else {
      detail.replaceChildren();
    }
    _renderPerson(p, source, animate);
    try { decorateCard(p); } catch (err){}
  };
  const enhancementBadge = level => `<span class="poke-enhancement" aria-label="强化 +${level}">+${level}</span>`;
  function addEnhancementBadge(name, level){
    if (!name) return;
    const text = document.createElement('span');
    text.className = 'poke-name';
    text.textContent = name.textContent;
    name.classList.add('poke-nameplate');
    name.replaceChildren(text);
    name.insertAdjacentHTML('beforeend', enhancementBadge(level));
  }
  function decorateCard(p){
    const card = byId('personCard');
    if (!p || !card) return;
    if (p.__mon) return decorateMon(p.__mon);
    const grade = card.querySelector('.name-grade');
    if (grade) grade.outerHTML = equipmentGem(p.tier,p.__move?.base);
    if (p.__move) return decorateMove(p.__move);
    if (p.__item) return decorateItem(p.__item);
  }
  const FORM_LABEL_CN = { mega: 'Mega 超级进化', gmax: '超极巨化', ultra: '究极形态' };
  function decorateMon(mon){
    const card = byId('personCard');
    if (!card) return;
    const oldBox = card.querySelector('.pk-special-box');
    if (oldBox) oldBox.remove();
    addEnhancementBadge(byId('personName'), mon.enhancement);
    const serial = card.querySelector('.serial');
    if (serial) serial.textContent = `NO. ${String(mon.baseId ?? mon.id).padStart(4, '0')} · ${mon.isDiamond ? '钻石' : mon.ver.name}`;
    const origin = card.querySelector('.origin');
    if (origin) origin.innerHTML = mon.isDiamond
      ? `✦ 钻石限定 · ${FORM_LABEL_CN[mon.formType] || '特殊形态'}<br>第${mon.gen}世代 · ${mon.ver.name}`
      : `第${mon.gen}世代 · ${mon.formType === 'regional' ? '地区形态' : mon.formType ? '特殊形态' : (REGION[mon.ver.dex] || '') + '图鉴'}<br>${mon.ver.name} · ${mon.ver.year} 年`;
    const life = card.querySelector('dl.life');
    if (life) life.innerHTML = `
      <div><dt>种族值</dt><dd><strong>${mon.bst}</strong></dd></div>
      <div><dt>属性</dt><dd class="poke-card-types">${mon.types.map(t => typeBadge(t)).join('')}</dd></div>
      <div><dt>${mon.isDiamond ? '状态' : '版本'}</dt><dd>${mon.isDiamond ? (FORM_LABEL_CN[mon.formType] || '特殊') : mon.ver.name}</dd></div>`;
    const line = card.querySelector('.life-line');
    if (line) line.style.display = 'none';   // 原「已度过的寿命」进度条让给性格条
    const wish = card.querySelector('.wish');
    if (wish) wish.remove();
    const heading = card.querySelector('.tags-heading strong');
    if (heading) heading.textContent = '特性';
    const row = card.querySelector('.tag-row') || card.querySelector('.no-rare');
    if (row) row.outerHTML = `<div class="tag-row"><span class="poke-ability-name${mon.ability ? ' poke-ability-tag' : ''}">${safe(mon.ability?.name || '—')}</span></div>`;
    const score = card.querySelector('.card-score');
    if (score) score.textContent = mon.bst;
    /* 性格条 + 雷达图上的增减箭头 */
    const radar = card.querySelector('.attributes');
    if (radar){
      radar.style.display = '';
      let strip = card.querySelector('.poke-nature');
      if (!strip){
        strip = document.createElement('div');
        strip.className = 'poke-nature';
        radar.insertAdjacentElement('beforebegin', strip);
      }
      strip.innerHTML = `<b>性格</b><span class="nn">${mon.nature}</span>` +
        (mon.up >= 0
          ? `<i class="up">${STAT_CN[mon.up]} ↑</i><i class="down">${STAT_CN[mon.down]} ↓</i>`
          : '<i class="flat">无修正</i>');
    }
    card.querySelectorAll('.radar-label[data-attribute]').forEach(btn => {
      const i = Number(btn.dataset.attribute);
      const readout = btn.querySelector('.radar-readout');
      if (!readout || readout.querySelector('.nat-arrow')) return;
      if (mon.up === i) readout.insertAdjacentHTML('beforeend', '<span class="nat-arrow up">▲</span>');
      else if (mon.down === i) readout.insertAdjacentHTML('beforeend', '<span class="nat-arrow down">▼</span>');
    });
    fitCardText();
  }
  const moveCooldown = mv => mv.cooldown ?? (mv.recover ? 1 : Math.floor(mv.power / 60));
  const moveCooldownText = mv => `冷却${moveCooldown(mv)}回合`;
  function decorateMove(mv){
    const card = byId('personCard');
    if (!card) return;
    const serial = card.querySelector('.serial');
    if (serial) serial.textContent = `NO. ${String(mv.cardId).padStart(5, '0')} · 技能卡`;
    const origin = card.querySelector('.origin');
    const category = {physical:'物理', special:'特殊', status:'变化'}[mv.damageClass];
    if (origin) origin.innerHTML = `技能卡 · ${category}招式<br>第${mv.gen}世代 · ${mv.base ? 'BASE · 自动解锁' : '可装配至出战宝可梦技能槽'}`;
    const cooldown = mv.recover ? '强制休息 1 回合' : `${moveCooldown(mv)} 回合`;
    const critical = mv.fixedCrit ? '<div><dt>暴击</dt><dd>必定</dd></div>'
      : mv.critChance ? `<div><dt>${mv.critMainOnly ? '主目标暴击加成' : '暴击加成'}</dt><dd>+${mv.critChance} 个百分点</dd></div>` : '';
    const life = card.querySelector('dl.life');
    if (life) life.innerHTML = `
      <div><dt>威力</dt><dd><strong>${mv.power}</strong></dd></div>
      <div><dt>冷却</dt><dd>${cooldown}</dd></div>
      ${critical}`;
    const line = card.querySelector('.life-line');
    if (line) line.style.display = 'none';
    const wish = card.querySelector('.wish');
    if (wish) wish.remove();
    const heading = card.querySelector('.tags-heading strong');
    if (heading) heading.textContent = '招式属性';
    const row = card.querySelector('.tag-row') || card.querySelector('.no-rare');
    if (row) row.outerHTML = `<div class="tag-row">${typeBadge(mv.type)}<span class="tp-chip" style="--tc:#8fb6ff">${category}</span></div>`;
    const score = card.querySelector('.card-score');
    if (score) score.textContent = mv.power;
    const radar = card.querySelector('.attributes');
    if (radar){
      radar.style.display = 'none';
      let box = card.querySelector('.pk-special-box');
      if (!box){ box = document.createElement('div'); box.className = 'pk-special-box'; radar.insertAdjacentElement('afterend', box); }
      box.innerHTML = `<div class="pk-sb-title">招式战斗说明</div><p>${mv.description || '按该招式威力和属性结算伤害。'}</p>`;
    }
    const strip = card.querySelector('.poke-nature');
    if (strip) strip.remove();
    fitCardText();
  }
  function decorateItem(it){
    const card = byId('personCard');
    if (!card) return;
    const serial = card.querySelector('.serial');
    if (serial) serial.textContent = `NO. ${String(it.cardId).padStart(5, '0')} · 道具卡`;
    const origin = card.querySelector('.origin');
    if (origin) origin.innerHTML = `携带道具 · 不分世代与版本<br>${it.category || '通用'} · 可装配至出战宝可梦道具槽`;
    const life = card.querySelector('dl.life');
    if (life) life.innerHTML = `
      <div><dt>分类</dt><dd><strong>${it.category || '通用'}</strong></dd></div>
      <div><dt>触发</dt><dd>${it.triggerLabel || '—'}</dd></div>
      <div><dt>版本</dt><dd>全通用</dd></div>`;
    const line = card.querySelector('.life-line');
    if (line) line.style.display = 'none';
    const wish = card.querySelector('.wish');
    if (wish) wish.remove();
    const heading = card.querySelector('.tags-heading strong');
    if (heading) heading.textContent = '道具标签';
    const row = card.querySelector('.tag-row') || card.querySelector('.no-rare');
    const filterChip = it.effectTypeFilter ? typeBadge(it.effectTypeFilter) : '';
    if (row) row.outerHTML = `<div class="tag-row"><span class="tp-chip tp-legend">${it.category || '通用'}</span>${filterChip}</div>`;
    const score = card.querySelector('.card-score');
    if (score) score.textContent = it.tier * 100;
    const radar = card.querySelector('.attributes');
    if (radar){
      radar.style.display = 'none';
      let box = card.querySelector('.pk-special-box');
      if (!box){ box = document.createElement('div'); box.className = 'pk-special-box'; radar.insertAdjacentElement('afterend', box); }
      box.innerHTML = `<div class="pk-sb-title">对战携带效果</div><p>${it.description || '战斗中无效果。'}</p>${it.obtainable ? '' : '<p class="pk-sb-sub">当前卡池不产出。</p>'}`;
    }
    const strip = card.querySelector('.poke-nature');
    if (strip) strip.remove();
    fitCardText();
  }
  const TYPE_COLOR = {normal:'#a8a878',fire:'#f08030',water:'#6890f0',electric:'#f8d030',grass:'#78c850',ice:'#98d8d8',fighting:'#c03028',poison:'#a040a0',ground:'#e0c068',flying:'#a890f0',psychic:'#f85888',bug:'#a8b820',rock:'#b8a038',ghost:'#705898',dragon:'#7038f8',dark:'#705848',steel:'#b8b8d0',fairy:'#ee99ac'};
  const typeBadge = type => `<span class="tp-chip poke-type" data-poke-type="${safe(type)}" style="--tc:${TYPE_COLOR[type] || '#a8a878'}">${safe(TYPE_CN[type] || type)}</span>`;
  const typeOptionStyle = type => TYPE_COLOR[type] ? ` style="background:color-mix(in srgb,${TYPE_COLOR[type]} 52%,#fff);color:#17121d"` : '';
  const SHORT_ABILITY_TEXT = {
    26:'免疫地面攻击，且不享受仅对接地宝可梦生效的场地增益。重力和黑色铁球可使自身接地。',
    31:'吸走双方的单体电属性招式，并免疫该招式。首次吸收后，特攻提高10%，持续2回合。',
    54:'每次攻击后，下一回合必定休息，无法行动。',
    109:'攻防结算时忽略对手相关能力的提升和降低。',
    112:'前5回合攻击和速度减半。',
    114:'吸走双方的单体水属性招式，并免疫该招式。首次吸收后，特攻提高10%，持续2回合。',
    129:'己方血池不超过一半时，攻击和特攻减半。',
    180:'队友消耗道具后，首次将自己的道具交给该队友。',
    216:'其他宝可梦首次完成舞蹈招式后，自身速度提高15%持续1回合，并承接原招的能力变化、扣血与异常。单项能力变化上限10%。',
    238:'首次受伤后，场上其他宝可梦的速度降低10%，持续2回合。',
  };
  function wireTypeSelect(select){
    if (!select) return;
    const paint = () => {
      const color = TYPE_COLOR[select.value];
      if (color) select.style.setProperty('--tc',color);
      else select.style.removeProperty('--tc');
    };
    select.classList.add('poke-type-select');
    select.addEventListener('change',paint);
    paint();
  }
  function abilityDescription(trigger,description){
    description = wholePercentText(description);
    const when = trigger.replace(/时$/, '');
    if (['自身特性生效期间','本特性生效时'].includes(trigger) || description.startsWith(when)) return description;
    return `${trigger}，${description.replace(/。?$/,'。')}`;
  }

  /* ---------- 点雷达图看单项：换成宝可梦口径（种族值 / 实际能力 / 全图鉴排名） ---------- */
  function statRank(i, base, gen = 9){
    return 1 + MON.filter(mon => mon[5] <= gen && monBase(mon, gen)[i] > base).length;
  }
  const _attributeDetails = attributeDetails;
  attributeDetails = function(index){
    const p = viewed, mon = p && p.__mon;
    if (!mon || !p.attributes || !p.attributes[index]) return _attributeDetails(index);
    const item = p.attributes[index], base = mon.base[index], actual = item.score, gen = mon.ver.gen;
    const dexSize = MON.filter(species => species[5] <= gen).length;
    const why = mon.up === index ? `性格「${mon.nature}」+10%`
      : mon.down === index ? `性格「${mon.nature}」-10%`
      : (index === 0 ? 'HP 不受性格影响' : '性格无影响');
    openDialog(item.name,
      `<p><b>种族值</b>　${base}　<span style="opacity:.62">（${mon.name} · ${mon.ver.name}）</span></p>` +
      `<p><b>实际能力</b>　${actual}　<span style="opacity:.62">${why} · 强化 +${mon.enhancement}</span></p>` +
      `<p><b>第 ${gen} 世代图鉴排名</b>　第 ${statRank(index, base, gen)} 名 / ${dexSize} 种</p>` +
      (gen === 1 ? '<p>第一世代共用「特殊」，计入种族值总和一次。</p>' : '') +
      `<p style="opacity:.72">性格只改能力值，不改种族值；一只宝可梦只会有一项 +10%、一项 -10%，五项性格无任何修正。</p>`);
  };

  /* 供战斗模块复用同一套性格/能力值与图鉴元数据 */
  window.__pokeMon = {
    STAT_CN, NATURES, TYPE_CN, TYPE_COLOR, VERS, CARD_VERS, REGION, typeBadge, typeOptionStyle, wireTypeSelect,
    natureOf, natureStats, natureText, statRank, artPath,
    info: (key, level) => pokemonFromKey(key, level).__mon,
    isMonKey, isSpecialKey, isMoveKey, isItemKey,
    moveInfo: key => { const p = moveCard(Number(String(key).split(':')[0])); return p && p.__move; },
    itemInfo: key => { const p = itemCard(Number(String(key).split(':')[0])); return p && p.__item; },
    ownedMoves: () => [...new Set([...BASE_MOVE_KEYS, ...save.keys.filter(isMoveKey)])],
    ownedItems: () => save.keys.filter(isItemKey),
    canLearn, firstMatchingSkill, equipmentCount, equipmentGem, moveCooldownText,
    awardItem(key){
      const item = ITEMS.find(entry => entry.key === key);
      if (item) collectCard(itemCard(item.cardId), []);
    },
    consumeItem(key){
      if (!isItemKey(key)) return false;
      const count = equipmentCount(key);
      if (!count) return false;
      if (count > 2){
        save.equipmentCounts[key] = count - 1;
      } else {
        if (save.equipmentCounts) delete save.equipmentCounts[key];
        if (count === 1){
          save.keys = save.keys.filter(owned=>owned !== key);
          save.favorites = save.favorites.filter(favorite=>favorite !== key);
        }
      }
      return true;
    },
    SPECIAL_BY_ID, MOVE_BY_CARD_ID, ITEM_BY_CARD_ID, DIAMOND_TIER
  };

  /* ---------- 图鉴：名称/编号查找 + 类型/世代/版本/属性筛选 + 排序 ---------- */
  let dexName = '', dexKind = 'all', dexGen = '', dexVer = '', dexType = '';
  let ownedNatureGroups = new Map();
  const binderGroupId = key => {
    const meta = binderMeta(key);
    return meta.base ? `${meta.id}:${meta.gen}:${meta.ver}` : key;
  };
  const STAT_SORT_INDEX = {hp: 0, atk: 1, def: 2, spa: 3, spd: 4, spe: 5};
  const BINDER_SORTS = [
    ['dex', '编号 小→大（默认）'],
    ['dex-desc', '编号 大→小'],
    ['bst-desc', '种族值/威力 高→低'],
    ['bst-asc', '种族值/威力 低→高'],
    ...Object.entries(STAT_SORT_INDEX).flatMap(([field, i]) => [
      [field + '-desc', STAT_CN[i] + ' 高→低'], [field + '-asc', STAT_CN[i] + ' 低→高']
    ]),
    ['enhance-desc', '强化等级 高→低'],
    ['enhance-asc', '强化等级 低→高']
  ];
  const SORT_TIP = {
    dex: '',
    'bst-desc': '按种族值/威力：从高到低',
    'bst-asc': '按种族值/威力：从低到高',
    'enhance-desc': '按强化等级：从高到低',
    'enhance-asc': '按强化等级：从低到高'
  };
  for (const [field, i] of Object.entries(STAT_SORT_INDEX)){
    SORT_TIP[field + '-desc'] = `按${STAT_CN[i]}：从高到低（含性格与强化）`;
    SORT_TIP[field + '-asc'] = `按${STAT_CN[i]}：从低到高（含性格与强化）`;
  }
  const KIND_OPTIONS = [
    ['all', '全部'],
    ['regular', '常规宝可梦'],
    ['diamond', '钻石宝可梦'],
    ['mega', 'Mega'],
    ['gmax', '极巨化'],
    ['ultra', '究极'],
    ['regional', '地区形态'],
    ['variant', '其他特殊形态'],
    ['move', '技能卡'],
    ['item', '道具卡']
  ];
  const GEN_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const VER_OPTIONS = CARD_VERS;
  const TYPE_OPTIONS = Object.keys(TYPE_CN);
  let binderSort = 'dex';
  try {
    const savedSort = localStorage.getItem('poke-binder-sort');
    if (BINDER_SORTS.some(([id]) => id === savedSort)) binderSort = savedSort;
  } catch (e){}

  /* 卡键 → 图鉴元数据（不经过 loadPerson，一千张也不会卡） */
  const BINDER_META = new Map();
  function binderMeta(key){
    let m = BINDER_META.get(key);
    if (m) return m;
    const parts = String(key).split(':');
    const id = Number(parts[0]), code = Number(parts[1]) || 0;
    m = { id: id || 0, dex: id || 0, code, name: '', kind: 'regular', gen: 0, ver: '', types: [], bst: 0, tier: 0 };
    if (id >= 1 && id <= 1025){
      const mon = MON_BY_ID.get(id);
      if (mon){
        const vi = Math.min(Math.floor(code / NAT_COUNT), VERS.length - 1), ver = VERS[vi];
        m.name = mon[1]; m.gen = mon[5]; m.types = mon[2];
        m.bst = monBst(mon, ver.gen); m.tier = tierOf(m.bst);
        m.ver = ver.id; m.base = monBase(mon, ver.gen);
      }
    } else if (id >= 10001 && id <= 29999){
      const sp = SPECIAL_BY_ID.get(id);
      if (sp){
        const ver = CARD_VERS[specialVersion(sp)];
        m.name = sp.name; m.gen = ver.gen; m.types = sp.types; m.bst = sp.bst; m.tier = specialTier(sp);
        m.base = sp.stats;
        m.ver = ver.id; m.kind = sp.formType; m.dex = sp.baseId;
      }
    } else if (id >= 30001 && id <= 39999){
      const mv = MOVE_BY_CARD_ID.get(id);
      if (mv){ m.name = mv.name; m.gen = mv.gen; m.types = [mv.type]; m.bst = mv.power; m.tier = mv.tier; m.kind = 'move'; }
    } else if (id >= 40001 && id <= 49999){
      const it = ITEM_BY_CARD_ID.get(id);
      if (it){ m.name = it.name; m.gen = 0; m.types = it.effectTypeFilter ? [it.effectTypeFilter] : []; m.bst = it.tier * 100; m.tier = it.tier; m.kind = 'item'; }
    }
    BINDER_META.set(key, m);
    return m;
  }
  function binderSortValue(key, meta, field){
    const level = enhancementLevel(save.enhancements[key]);
    if (field === 'enhance') return level;
    const index = STAT_SORT_INDEX[field];
    if (index === undefined) return meta[field];
    return meta.base ? enhancedStats(meta.base, natureAt(meta.code % NAT_COUNT), level, key)[index] : null;
  }
  function sortBinderKeys(keys, mode){
    const [field,direction] = mode.split('-');
    const sign = direction === 'desc' ? -1 : 1;
    return keys.map(key => {
      const meta = binderMeta(key);
      return {key, meta, value: binderSortValue(key, meta, field)};
    }).sort((a, b) => {
      if ((a.value == null) !== (b.value == null)){
        return a.value == null ? 1 : -1;
      }
      return ((a.value ?? 0) - (b.value ?? 0)) * sign ||
        a.meta.dex - b.meta.dex || a.meta.id - b.meta.id || a.meta.code - b.meta.code;
    }).map(entry => entry.key);
  }
  function matchesBinderFilters(key){
    const m = binderMeta(key);
    if (dexName){
      const q = dexName.trim().toLowerCase();
      if (q){
        if (/^\d+$/.test(q)){
          if (Number(q) !== (m.dex ?? m.id)) return false;
        } else if (![m.name, tr(m.name), tr(m.name, 'en')].some(name => name.toLowerCase().includes(q))) return false;
      }
    }
    if (dexKind && dexKind !== 'all'){
      if (dexKind === 'diamond'){
        if (m.tier !== DIAMOND_TIER) return false;
      } else if (m.kind !== dexKind) return false;
    }
    if (dexGen && m.gen !== Number(dexGen)) return false;
    if (dexVer && m.ver !== dexVer) return false;
    if (dexType && !m.types.includes(dexType)) return false;
    return true;
  }
  function installDexFilters(){
    const view = byId('binderView');
    if (!view || view.querySelector('#poDexName')) return;
    const host = byId('binderControls');
    if (!host) return;
    const box = document.createElement('div');
    box.className = 'po-dex-search';
    box.innerHTML = `<input id="poDexName" type="search" autocomplete="off" aria-label="按名称或编号搜索" placeholder="名称或编号"><button type="button" id="poDexClear" aria-label="清除搜索" hidden>${icon('close')}</button>`;
    const filters = document.createElement('div');
    filters.className = 'po-dex-filters';
    const opt = (id, label, options, emptyLabel) => `<label><span>${label}</span><select id="${id}" aria-label="${label}">${emptyLabel != null ? `<option value="">${emptyLabel}</option>` : ''}${options.map(([v, l]) => `<option value="${v}"${id === 'poDexType' ? typeOptionStyle(v) : ''}>${safe(l)}</option>`).join('')}</select></label>`;
    filters.innerHTML =
      opt('poDexKind', '类型', KIND_OPTIONS, null) +
      opt('poDexGen', '世代', GEN_OPTIONS.map(g => [g, '第' + g + '世代']), '全部') +
      opt('poDexVer', '版本', VER_OPTIONS.map(v => [v.id, v.name]), '全部') +
      opt('poDexType', '属性', TYPE_OPTIONS.map(t => [t, TYPE_CN[t]]), '全部');
    const tools = document.createElement('label');
    tools.className = 'po-dex-sort';
    tools.innerHTML = `<select id="poDexSort" aria-label="图鉴排序方式">${BINDER_SORTS.map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}</select>`;
    const queryRow = document.createElement('div');
    queryRow.className = 'po-dex-query-row';
    queryRow.append(box, tools);
    host.prepend(queryRow, filters);
    const nameInput = box.querySelector('#poDexName');
    const clear = box.querySelector('#poDexClear');
    const applySearch = () => {
      dexName = nameInput.value.trim();
      clear.hidden = !nameInput.value;
      binderPage = 0;
      renderBinder();
    };
    nameInput.addEventListener('input', event => { if (!event.isComposing) applySearch(); });
    nameInput.addEventListener('compositionend', applySearch);
    clear.addEventListener('click', () => {
      nameInput.value = '';
      applySearch();
      nameInput.focus();
    });
    const bindSelect = (sel, setter) => {
      const el = filters.querySelector(sel);
      if (!el) return;
      el.addEventListener('change', () => {
        setter(el.value);
        try { binderPage = 0; } catch (e){}
        renderBinder();
        const vp = document.querySelector('#frame>main');
        if (vp) vp.scrollTop = 0;
      });
    };
    bindSelect('#poDexKind', v => { dexKind = v; });
    bindSelect('#poDexGen', v => { dexGen = v; });
    bindSelect('#poDexVer', v => { dexVer = v; });
    bindSelect('#poDexType', v => { dexType = v; });
    wireTypeSelect(filters.querySelector('#poDexType'));
    const sort = tools.querySelector('#poDexSort');
    sort.value = binderSort;
    sort.addEventListener('change', () => {
      binderSort = BINDER_SORTS.some(([id]) => id === sort.value) ? sort.value : 'dex';
      try { localStorage.setItem('poke-binder-sort', binderSort); } catch (e){}
      try { binderPage = 0; } catch (e){}
      renderBinder();
      const vp = document.querySelector('#frame>main');
      if (vp) vp.scrollTop = 0;
    });
  }

  const binderEnhancement = key => enhancementLevel(save.enhancements[key]);
  const binderNatureId = key => binderMeta(key).code % NAT_COUNT;
  function buildBinderRows(keys){
    const coverByGroup = new Map();
    for (const key of keys){
      const group = binderGroupId(key);
      const cover = coverByGroup.get(group);
      if (!cover || binderEnhancement(key) > binderEnhancement(cover) ||
          (binderEnhancement(key) === binderEnhancement(cover) && binderMeta(key).code < binderMeta(cover).code)){
        coverByGroup.set(group, key);
      }
    }
    return sortBinderKeys([...coverByGroup.values()], binderSort).map(key => ({
      key, count: ownedNatureGroups.get(binderGroupId(key))?.size ?? 0
    }));
  }

  const natureNav = byId('binderNatureNav');
  const natureProgress = byId('binderNatureProgress');
  let detailNatures = [], natureIndex = 0;
  function renderBinderNature(direction = 0){
    const focus = natureNav.contains(document.activeElement) ? document.activeElement : null;
    const p = loadCollectedPerson(detailNatures[natureIndex]);
    resetCardSwipe();
    renderPerson(p, 'binder');
    natureNav.hidden = detailNatures.length < 2;
    natureProgress.hidden = natureNav.hidden;
    if (natureNav.hidden) return;
    natureProgress.max = detailNatures.length;
    natureProgress.value = natureIndex + 1;
    natureProgress.setAttribute('aria-valuetext',`${natureIndex + 1} / ${detailNatures.length}`);
    if (focus) focus.focus({preventScroll:true});
    if (direction && !motion.matches && typeof card.animate === 'function'){
      card.animate([{transform:`translateX(${direction * 16}px)`,opacity:.68},{transform:'none',opacity:1}],
        {duration:185,easing:'cubic-bezier(.16,1,.3,1)'});
    }
  }
  openBinderCard = key => {
    const group = ownedNatureGroups.get(binderGroupId(key));
    const others = [...(group?.values() ?? [])].filter(other => binderNatureId(other) !== binderNatureId(key)).sort((a,b) =>
      binderEnhancement(b) - binderEnhancement(a) || binderMeta(a).code - binderMeta(b).code);
    detailNatures = [key, ...others];
    natureIndex = 0;
    renderBinderNature();
  };
  binderSwipeEnabled = () => screen === 'result' && resultSource === 'binder' && !dialog.open && detailNatures.length > 1;
  stepBinderNature = direction => {
    if (!binderSwipeEnabled()) return false;
    natureIndex = (natureIndex + direction + detailNatures.length) % detailNatures.length;
    sfx('flip');
    renderBinderNature(direction);
    return true;
  };
  natureNav.addEventListener('click', event => {
    const button = event.target.closest('[data-nature-step]');
    if (button && !button.disabled) stepBinderNature(Number(button.dataset.natureStep));
  });
  views.result.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (direction && stepBinderNature(direction)) event.preventDefault();
  });

  const _renderBinder = renderBinder;
  renderBinder = function(){
    try { installDexFilters(); } catch (e){}
    ownedNatureGroups = new Map();
    for (const key of save.keys){
      if (!binderMeta(key).base) continue;
      const id = binderGroupId(key);
      if (!ownedNatureGroups.has(id)) ownedNatureGroups.set(id, new Map());
      const natures = ownedNatureGroups.get(id);
      const nature = binderNatureId(key), previous = natures.get(nature);
      if (!previous || binderEnhancement(key) > binderEnhancement(previous)) natures.set(nature, key);
    }
    const filtered = dexName || (dexKind && dexKind !== 'all') || dexGen || dexVer || dexType;
    const keys = filtered ? save.keys.filter(matchesBinderFilters) : save.keys;
    const shownCount = _renderBinder(keys, buildBinderRows);
    _renderBinderDecorate();
    const cnt = byId('binderCount');
    if (cnt){
      const bits = [];
      if (shownCount !== save.keys.length) bits.push(`筛选出 ${shownCount} 张`);
      if (SORT_TIP[binderSort]) bits.push(SORT_TIP[binderSort]);
      if (bits.length) cnt.textContent += '　' + bits.join('　');
    }
    const list = byId('binderList');
    if (list && !shownCount && filtered){
      list.innerHTML = `<p class="empty">没有符合条件的卡</p>`;
    }
  };
  const _renderBinderDecorate = function(){
    try {
      document.querySelectorAll('#binderList .binder-card').forEach(cell => {
        const btn = cell.querySelector('[data-person]');
        const small = cell.querySelector('.binder-meta small');
        if (!btn || !small) return;
        const key = btn.dataset.person;
        const p = loadPerson(key);
        if (!p) return;
        const strong = cell.querySelector('.binder-meta strong');
        const ser = cell.querySelector('.serial');
        if (p.__mon){
          addEnhancementBadge(strong, p.__mon.enhancement);
          small.classList.add('binder-pokemon-details');
          small.innerHTML = `<span class="binder-types">${p.__mon.types.map(t=>typeBadge(t)).join('')}</span>${p.__mon.ability ? `<span class="binder-ability-name poke-ability-tag">${safe(p.__mon.ability.name)}</span>` : ''}`;
          cell.title = `${p.__mon.name} · ${p.__mon.ver.name} · 性格${p.__mon.nature}（${natureText(p.__mon)}）`;
          if (ser) ser.textContent = `NO. ${String(p.__mon.baseId ?? p.__mon.id).padStart(4, '0')} · ${p.__mon.ver.name}`;
        } else if (p.__move){
          small.classList.add('binder-move-details');
          small.innerHTML = `${typeBadge(p.__move.type)}<span>威力 ${p.__move.power} · ${moveCooldownText(p.__move)}</span>`;
          cell.title = `${p.__move.name} · ${p.__move.description || ''}`;
          if (ser) ser.textContent = `NO. ${String(p.__move.cardId).padStart(5, '0')} · 技能`;
        } else if (p.__item){
          small.textContent = p.__item.category || '通用';
          cell.title = `${p.__item.name} · ${p.__item.description || ''}`;
          if (ser) ser.textContent = `NO. ${String(p.__item.cardId).padStart(5, '0')} · 道具`;
        }
        const quantity = equipmentCount(key);
        if ((p.__move || p.__item) && quantity > 1){
          cell.parentElement.classList.add('is-stacked');
          if (quantity > 2) cell.parentElement.classList.add('is-deep');
          cell.querySelector('.thumb').insertAdjacentHTML('beforeend', `<span class="binder-nature-count" aria-label="持有 ${quantity} 张">x${quantity}</span>`);
        }
      });
    } catch (err){}
  };

  /* ---------- 包面：画精灵球 ---------- */
  const _packLook = packLook;
  packLook = function(key){
    const look = _packLook(key);
    if (PACK_CONF[look.name]) return Object.assign({}, look, {family: 'symbol', foil: null});
    return look;
  };

  const _paintLabel = paintLabel;
  paintLabel = function(canvas, back, flatGlobe, packKey){
    const key = String(packKey || (pack3d && pack3d.packKey) || 'base:1').split(':')[0];
    const conf = PACK_CONF[key];
    if (!conf) return _paintLabel(canvas, back, flatGlobe, packKey);
    try { paintBallLabel(canvas, back, conf); } catch (err){ _paintLabel(canvas, back, flatGlobe, packKey); }
  };
  const BALL_ACCENT = {poke:'#ff6a55', great:'#6aa8ff', ultra:'#f2c53d', beast:'#dcbd84', master:'#ff8ec7'};
  function paintBallLabel(canvas, back, conf){
    const ctx = canvas.getContext('2d'), s = canvas.width / 104;
    const ball = BALLS[conf.ball] || BALLS.poke;
    const accent = (BALLS[conf.ball] || {}).accent || '#ffffff';
    ctx.setTransform(s, 0, 0, s, 0, 0);
    // 底纹：球色渐层
    const g = ctx.createLinearGradient(0, 0, 30, 150);
    g.addColorStop(0, ball.top);
    g.addColorStop(.42, mix(ball.top, '#0b0b12', .55));
    g.addColorStop(.72, '#0a0a11');
    g.addColorStop(1, mix(ball.top, '#0b0b12', .3));
    ctx.fillStyle = g; ctx.fillRect(0, 0, 104, 150);
    // 斜向光束
    const beam = ctx.createLinearGradient(0, 150, 104, 0);
    beam.addColorStop(.32, 'rgba(255,255,255,0)');
    beam.addColorStop(.45, 'rgba(255,255,255,.14)');
    beam.addColorStop(.52, 'rgba(255,255,255,0)');
    ctx.fillStyle = beam; ctx.fillRect(0, 0, 104, 150);
    // 细密竖纹（箔纸）
    ctx.globalAlpha = .12;
    for (let x = 0; x < 104; x += 2){ ctx.fillStyle = x % 4 ? '#ffffff' : '#000000'; ctx.fillRect(x, 0, 1, 150); }
    ctx.globalAlpha = 1;
    // 上封口
    ctx.fillStyle = 'rgba(3,3,8,.72)'; ctx.fillRect(0, 0, 104, 13);
    ctx.fillStyle = 'rgba(255,255,255,.30)'; ctx.fillRect(0, 13, 104, .6);
    ctx.font = '700 4.6px Archive,system-ui,sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,.62)'; ctx.textAlign = 'center';
    ctx.fillText('POKÉMON TCG', 52, 9.2);
    // 下封口
    ctx.fillStyle = 'rgba(3,3,8,.72)'; ctx.fillRect(0, 138, 104, 12);
    ctx.fillStyle = 'rgba(255,255,255,.22)'; ctx.fillRect(0, 137.4, 104, .6);
    // 球徽
    if (back){
      ctx.globalAlpha = .45; drawBall(ctx, 52, 64.6, 23.9, conf.ball); ctx.globalAlpha = 1;
    } else {
      // 与着色器里浮雕球心的位置/半径对齐（uv 64.6 / 半径 23.9），不然立体高光会偏
      const halo = ctx.createRadialGradient(52, 64.6, 6, 52, 64.6, 40);
      halo.addColorStop(0, hexA(accent, .38)); halo.addColorStop(1, hexA(accent, 0));
      ctx.fillStyle = halo; ctx.fillRect(12, 24.6, 80, 80);
      const ring = ctx.createLinearGradient(0, 34, 0, 96);
      ring.addColorStop(0, hexA(accent, .9)); ring.addColorStop(1, hexA(accent, .25));
      ctx.strokeStyle = ring; ctx.lineWidth = .8;
      ctx.beginPath(); ctx.arc(52, 64.6, 29.4, 0, Math.PI * 2); ctx.stroke();
      drawBall(ctx, 52, 64.6, 23.9, conf.ball);
    }
    // 名称铭牌
    const plateY = 92, plateH = 34;
    roundRect(ctx, 8, plateY, 88, plateH, 7);
    ctx.fillStyle = 'rgba(4,5,10,.88)'; ctx.fill();
    ctx.strokeStyle = hexA(accent, .75); ctx.lineWidth = .7; ctx.stroke();
    ctx.fillStyle = hexA(accent, .9); ctx.fillRect(20, plateY + 3.2, 64, .6);
    // 名称
    const title = tr(conf.name);
    ctx.textAlign = 'center';
    ctx.font = '800 12px Archive,"PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillText(title, 52, plateY + 16.4, 80);
    ctx.fillStyle = '#fff'; ctx.fillText(title, 52, plateY + 15.6, 80);
    // 池子标记（小尺寸缩略图不画，避免糊成一团）
    if (canvas.width < 260){ ctx.textAlign = 'left'; return; }
    const pool = conf.kind === 'candy'
      ? [tr('技能'), tr('道具')]
      : packOdds(conf).flatMap((chance, i) => chance > 0 ? [PACK_GRADES[i]] : []);
    const label = pool.join(' · ');
    let fs = label.length > 11 ? 5.6 : label.length > 8 ? 6.2 : 6.8;
    ctx.font = `800 ${fs}px Archive,"PingFang SC","Microsoft YaHei",sans-serif`;
    const lw = ctx.measureText(label).width;
    roundRect(ctx, 52 - lw / 2 - 4, plateY + 19.4, lw + 8, 9.6, 4.8);
    ctx.fillStyle = hexA(accent, .22); ctx.fill();
    ctx.strokeStyle = hexA(accent, .55); ctx.lineWidth = .45; ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.fillText(label, 52, plateY + 26.2);
    ctx.textAlign = 'left';
  }
  function mix(a, b, t){
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
    const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
    const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
    return `rgb(${r},${g},${bl})`;
  }
  function spread(text){ return text; }
  function roundRect(ctx, x, y, w, h, r){
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function drawRareCandy(ctx, cx, cy, r){
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-.42);
    // 两侧拧紧的透明蓝白糖纸翅膀
    [-1, 1].forEach(dir => {
      ctx.beginPath();
      ctx.moveTo(dir * r * .55, 0);
      ctx.lineTo(dir * r * 1.12, -r * .44);
      ctx.quadraticCurveTo(dir * r * 1.24, 0, dir * r * 1.12, r * .44);
      ctx.closePath();
      const wg = ctx.createLinearGradient(dir * r * .55, -r * .4, dir * r * 1.18, r * .4);
      wg.addColorStop(0, '#eefaff');
      wg.addColorStop(.55, '#8ce0ff');
      wg.addColorStop(1, '#369be8');
      ctx.fillStyle = wg; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.72)'; ctx.lineWidth = Math.max(.7, r * .05); ctx.stroke();
    });
    // 中心饱满糖球
    const cg = ctx.createRadialGradient(-r * .22, -r * .26, r * .06, 0, 0, r * .72);
    cg.addColorStop(0, '#ffffff');
    cg.addColorStop(.28, '#9be8ff');
    cg.addColorStop(.72, '#349ef2');
    cg.addColorStop(1, '#1c5fb8');
    ctx.beginPath(); ctx.arc(0, 0, r * .68, 0, Math.PI * 2);
    ctx.fillStyle = cg; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = Math.max(.8, r * .06); ctx.stroke();
    // 中心星芒高光
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    ctx.beginPath(); ctx.ellipse(-r * .22, -r * .22, r * .17, r * .09, -.55, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < 8; i++){
      const a = i * Math.PI / 4, rad = i % 2 === 0 ? r * .22 : r * .07;
      const x = r * .18 + Math.cos(a) * rad, y = r * .15 + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath(); ctx.fillStyle = '#fff9d6'; ctx.fill();
    ctx.restore();
  }
  function drawBall(ctx, cx, cy, r, kind){
    if (kind === 'candy') return drawRareCandy(ctx, cx, cy, r);
    const ball = BALLS[kind] || BALLS.poke;
    const accent = ball.accent || '#ffffff';
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = ball.bottom; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI, 0); ctx.fillStyle = ball.top; ctx.fill();
    ctx.strokeStyle = accent; ctx.fillStyle = accent;
    ctx.lineWidth = Math.max(.8, r * .1); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const deco = ball.deco || 'none';
    if (deco === 'waves'){
      ctx.beginPath(); ctx.arc(cx, cy + r * .16, r * .78, Math.PI * 1.16, Math.PI * 1.84); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy + r * .3, r * .5, Math.PI * 1.16, Math.PI * 1.84); ctx.stroke();
    } else if (deco === 'chevron'){
      ctx.beginPath(); ctx.moveTo(cx - r * .5, cy - r * .56); ctx.lineTo(cx, cy - r * .22); ctx.lineTo(cx + r * .5, cy - r * .56); ctx.stroke();
    } else if (deco === 'rings'){
      ctx.beginPath(); ctx.arc(cx, cy - r * .34, r * .42, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy - r * .34, r * .2, 0, Math.PI * 2); ctx.stroke();
    } else if (deco === 'm'){
      ctx.beginPath(); ctx.moveTo(cx - r * .5, cy - r * .3); ctx.lineTo(cx - r * .27, cy - r * .62); ctx.lineTo(cx, cy - r * .28);
      ctx.lineTo(cx + r * .27, cy - r * .62); ctx.lineTo(cx + r * .5, cy - r * .3); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx - r * .5, cy - r * .12, r * .1, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx + r * .5, cy - r * .12, r * .1, 0, Math.PI * 2); ctx.fill();
    } else if (deco === 'gs'){
      const shell = ctx.createLinearGradient(cx, cy - r, cx, cy + r);
      shell.addColorStop(0, mix(ball.top, '#ffffff', .55));
      shell.addColorStop(.44, ball.top);
      shell.addColorStop(.5, mix(ball.top, '#101012', .3));
      shell.addColorStop(.51, ball.bottom);
      shell.addColorStop(1, mix(ball.bottom, '#161322', .42));
      ctx.fillStyle = shell;
      ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r);
      ctx.font = `900 ${r * .64}px system-ui,sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#171322';
      ctx.fillText('GS', cx, cy - r * .47);
    } else if (deco === 'dots'){
      ctx.globalAlpha = .95;
      [[-.42,-.42],[.4,-.5],[.02,-.7],[-.2,-.28],[.44,-.2]].forEach(([dx, dy]) => {
        ctx.beginPath(); ctx.arc(cx + dx * r, cy + dy * r, r * .085, 0, Math.PI * 2); ctx.fill();
      });
      ctx.globalAlpha = 1;
    } else if (deco === 'bolt'){
      ctx.beginPath();
      ctx.moveTo(cx + r * .12, cy - r * .78); ctx.lineTo(cx - r * .26, cy - r * .18);
      ctx.lineTo(cx + r * .02, cy - r * .18); ctx.lineTo(cx - r * .14, cy + r * .24); ctx.stroke();
    } else if (deco === 'leaf'){
      ctx.save(); ctx.translate(cx, cy - r * .38);
      [-.5, .5].forEach(dir => {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(dir * r * .42, -r * .34, 0, -r * .56);
        ctx.quadraticCurveTo(dir * r * .12, -r * .28, 0, 0);
        ctx.fill();
      });
      ctx.restore();
    } else if (deco === 'cross'){
      ctx.fillRect(cx - r * .1, cy - r * .62, r * .2, r * .46);
      ctx.fillRect(cx - r * .24, cy - r * .48, r * .48, r * .18);
    } else if (deco === 'clock'){
      ctx.beginPath(); ctx.arc(cx, cy - r * .34, r * .34, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx, cy - r * .34); ctx.lineTo(cx, cy - r * .52); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx, cy - r * .34); ctx.lineTo(cx + r * .16, cy - r * .26); ctx.stroke();
    } else if (deco === 'stripes'){
      ctx.globalAlpha = .9;
      [-.52, -.18, .16, .5].forEach(dx => ctx.fillRect(cx + dx * r, cy - r, r * .1, r));
      ctx.globalAlpha = 1;
    } else if (deco === 'crescent'){
      ctx.beginPath(); ctx.arc(cx, cy - r * .34, r * .34, .5, Math.PI * 2 - .5); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx + r * .14, cy - r * .3, r * .26, 1.2, Math.PI * 2 - .2); ctx.stroke();
    } else if (deco === 'heart'){
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * .18);
      ctx.bezierCurveTo(cx - r * .42, cy - r * .5, cx - r * .5, cy - r * .12, cx, cy - r * .34 + r * .1);
      ctx.bezierCurveTo(cx + r * .5, cy - r * .12, cx + r * .42, cy - r * .5, cx, cy - r * .18);
      ctx.fill();
    } else if (deco === 'hooks'){
      ctx.beginPath(); ctx.arc(cx - r * .26, cy - r * .36, r * .16, Math.PI * .2, Math.PI * 1.5); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx + r * .26, cy - r * .36, r * .16, Math.PI * 1.5, Math.PI * 2.8); ctx.stroke();
    }
    // 中缝
    ctx.fillStyle = '#15151c'; ctx.fillRect(cx - r, cy - r * .1, r * 2, r * .2);
    // 光泽
    const gloss = ctx.createRadialGradient(cx - r * .38, cy - r * .48, r * .05, cx, cy, r * 1.25);
    gloss.addColorStop(0, 'rgba(255,255,255,.55)');
    gloss.addColorStop(.45, 'rgba(255,255,255,.06)');
    gloss.addColorStop(1, 'rgba(0,0,0,.4)');
    ctx.fillStyle = gloss; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.restore();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = Math.max(1, r * .07); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, r * .3, 0, Math.PI * 2); ctx.fillStyle = '#15151c'; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, r * .19, 0, Math.PI * 2); ctx.fillStyle = '#f8f6f1'; ctx.fill();
    ctx.restore();
  }

  drawCardBack = function(canvas){
    const ctx = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
    const cx = w / 2, cy = h / 2;
    const background = ctx.createRadialGradient(cx, cy, w * .1, cx, cy, h * .57);
    background.addColorStop(0, '#a83a43');
    background.addColorStop(.54, '#521c32');
    background.addColorStop(1, '#201723');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);
    roundRect(ctx, w * .05, w * .05, w * .9, h - w * .1, w * .05);
    ctx.lineWidth = w * .012;
    ctx.strokeStyle = '#f6dec6';
    ctx.stroke();
    for (const radius of [.36, .42]){
      ctx.beginPath();
      ctx.arc(cx, cy, w * radius, 0, Math.PI * 2);
      ctx.lineWidth = w * .004;
      ctx.strokeStyle = '#f9d1ba5c';
      ctx.stroke();
    }
    drawBall(ctx, cx, cy, w * .29, 'poke');
  };

  /* 卡面属性小标签样式 */
  try {
    const st = document.createElement('style');
    st.textContent = `.market-grid{grid-template-columns:repeat(3,minmax(0,1fr))!important}
    .market-grid .offer{min-width:0}
    .market-grid .offer-name{white-space:normal;text-align:center;justify-content:center;line-height:1.2}
    .market-grid .offer-pack canvas{max-width:100%}
    .tp-chip{display:inline-flex;align-items:center;justify-content:center;height:22px;padding:0 10px;border-radius:11px;font:750 11px var(--sans);color:#14111a;background:var(--tc,#999);box-shadow:inset 0 -1px 0 #00000030}
    .tp-chip+.tp-chip{margin-left:6px}.tp-legend{background:linear-gradient(120deg,#f1c253,#fff3cf);color:#3a2500}
    .poke-nameplate,.binder-meta strong.poke-nameplate{display:inline-flex;align-items:center;gap:.3em;max-width:100%;min-width:0}
    .poke-nameplate .poke-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #personName .poke-name{white-space:normal}
    .poke-enhancement{display:inline-block;flex:none;padding:.12em .42em;border:1px solid #b68a3e66;border-radius:5px;
      color:#6b451b;background:linear-gradient(145deg,#fff4d5,#eac478);font:800 .74em/1.15 var(--sans,system-ui);
      letter-spacing:0;font-variant-numeric:tabular-nums;white-space:nowrap;box-shadow:inset 0 1px #fff9}
    #personName .poke-enhancement{font-size:.53em}
    /* 卡面性格条 */
    .poke-nature{display:flex;align-items:center;justify-content:center;gap:.7em;margin:1cqi 0 0;padding:.26em .8em;border-radius:1em;
      background:#221b250d;border:1px solid #221b2514;font-size:clamp(9px,3.5cqi,11.5px);line-height:1.45;letter-spacing:.05em}
    .poke-nature b{font-size:.86em;font-weight:750;letter-spacing:.16em;color:var(--muted,#7d7282)}
    .poke-nature .nn{font-weight:850;letter-spacing:.1em}
    .poke-nature i{font-style:normal;font-weight:800;font-variant-numeric:tabular-nums}
    .poke-nature i.up{color:#c0392b}.poke-nature i.down{color:#2f6fa8}.poke-nature i.flat{color:var(--muted,#7d7282);font-weight:700}
    .card .attributes{margin-top:1cqi}
    .radar-readout .nat-arrow{font-size:.62em;margin-left:.18em;vertical-align:.12em;line-height:1}
    .radar-readout .nat-arrow.up{color:#c0392b}.radar-readout .nat-arrow.down{color:#2f6fa8}
    /* 图鉴 */
    .binder-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px}
    #binderView .binder-head h2,#binderView .binder-tabs{margin:0}
    #binderView .binder-tabs{padding:2px}
    #binderView .binder-tabs button{font-size:11px;min-height:30px;padding:0 11px;letter-spacing:.03em}
    .binder-controls{display:grid;gap:8px;margin-bottom:12px}
    #binderView .tier-filter{flex-wrap:wrap;gap:6px;margin:0}
    #binderView .tier-filter .rarity{min-height:30px;padding:4px 9px}
    .po-dex-query-row{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:8px}
    .equipment-gem{display:inline-flex;align-items:center;gap:4px;flex:none;font:900 10px/1 var(--sans);color:var(--gem-ink,#241b31)}
    .card .equipment-gem{align-self:center;font-size:12px}
    .binder-card .equipment-gem{color:#fff;text-shadow:0 1px 2px #000}
    .equipment-gem i{width:13px;height:15px;background:linear-gradient(143deg,#fff 12%,var(--gem-light) 37%,var(--gem) 48%,var(--gem-shadow) 100%);
      clip-path:polygon(50% 0,92% 25%,92% 67%,50% 100%,8% 67%,8% 25%);filter:drop-shadow(0 1px 1px #0008)}
    .equipment-gem.R{--gem:#4780cb;--gem-light:#abd4ff;--gem-shadow:#173f91}
    .equipment-gem.SR{--gem:#8a58d2;--gem-light:#dec1ff;--gem-shadow:#452381}
    .equipment-gem.SSR{--gem:#d39a24;--gem-light:#fff1ab;--gem-shadow:#99590a}
    .equipment-gem.UR{--gem:#c34781;--gem-light:#ffc1da;--gem-shadow:#832063}
    .equipment-gem.DR{--gem:#45bfbf;--gem-light:#d6ffff;--gem-shadow:#156080}
    .equipment-gem.BASE{--gem:#75627a;--gem-light:#e7dbea;--gem-shadow:#4c3c53}
    .po-dex-search{position:relative;min-width:0}
    .po-dex-filters{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
    .po-dex-filters label{display:grid;gap:3px;min-width:0}
    .po-dex-filters label>span{font:700 11px var(--sans);color:#63596b}
    .po-dex-search input,.po-dex-query-row select,.po-dex-filters select{
      width:100%;min-width:0;height:35px;border-radius:9px;border:1px solid var(--faint);
      padding:0 9px;background:#fffdf8;color:var(--ink);font:650 12px var(--sans);
    }
    .po-dex-search input{padding-right:33px}
    .po-dex-search input::-webkit-search-cancel-button{appearance:none}
    .po-dex-search input::placeholder{color:#746879}
    .po-dex-search button{position:absolute;top:0;right:0;display:grid;place-items:center;width:34px;height:35px;color:#685c72}
    .po-dex-search button svg{width:14px;height:14px}
    .po-dex-query-row select,.po-dex-filters select{text-overflow:ellipsis}
    .po-dex-query-row :focus-visible,.po-dex-filters :focus-visible{outline:2px solid #785d93;outline-offset:1px}
    .binder-cell{position:relative;min-width:0;isolation:isolate;display:grid}
    .binder-cell .binder-card{animation:none}
    .binder-cell.is-stacked{padding:0 5px 5px 0}
    .binder-cell.is-stacked::before,.binder-cell.is-deep::after{
      content:"";position:absolute;inset:3px 2px 2px 3px;border-radius:11px;
      background:var(--paper);border:1px solid #796a8580;pointer-events:none;z-index:-1;
    }
    .binder-cell.is-deep::after{inset:6px 0 0 6px;background:#d9cedd;z-index:-2}
    .binder-nature-count{position:absolute;right:5px;bottom:5px;z-index:1;padding:2px 6px;
      border:1px solid #e7d4a980;border-radius:7px;background:#271f30ed;color:#fff1cd;
      font:750 11px/1.2 var(--sans);font-variant-numeric:tabular-nums}
    #resultView:has(.binder-nature-nav:not([hidden])) .card-stage{touch-action:pan-y}
    .poke-card-types,.binder-types{display:flex;flex-wrap:wrap;gap:3px;min-width:0}
    .poke-card-types{justify-content:center}
    .poke-type{background:color-mix(in srgb,var(--tc) 65%,#fff);color:#18121e}
    select.poke-type-select{box-shadow:inset 0 -3px var(--tc,transparent)}
    .poke-card-types .poke-type,.binder-meta .poke-type{height:auto;min-height:17px;padding:1px 5px;margin:0;font-size:10px;line-height:1.25}
    .binder-meta small.binder-pokemon-details{display:grid;grid-template-rows:minmax(17px,auto) minmax(17px,auto);
      align-items:center;gap:3px;white-space:normal;overflow:visible}
    .binder-meta small.binder-move-details{display:flex;align-items:center;flex-wrap:wrap;gap:3px 4px;
      white-space:normal;overflow:visible}
    .binder-move-details .poke-type{flex:none}
    .poke-ability-tag{display:inline-block;width:fit-content;max-width:100%;min-height:17px;box-sizing:border-box;
      border-radius:5px;padding:2px 6px;background:#141414;color:#fff;font-size:10px;font-weight:750;
      line-height:1.25;overflow-wrap:anywhere}
    .card .poke-ability-tag{padding-inline:8px;font-size:11px}
    .binder-ability{margin:10px auto 0;width:96%;padding:10px 13px;border:1px solid #cfc4d2;
      border-radius:12px;background:#faf6ed;color:#35283b;font:13px/1.5 var(--sans);overflow-wrap:anywhere}
    .binder-ability strong{display:block;margin-bottom:2px;color:#3d284a}
    .binder-ability p{margin:0}
    .binder-nature-nav{position:absolute;z-index:5;top:clamp(46px,16vw,112px);inset-inline:0%;
      display:flex;justify-content:space-between;pointer-events:none}
    .binder-nature-nav button{pointer-events:auto;min-width:40px;min-height:40px;display:grid;place-items:center;
      border:1px solid #d8c9dc;border-radius:11px;color:#392d46;background:#faf6edf5;box-shadow:0 2px 8px #221b2522}
    .binder-nature-nav button:focus-visible{outline:2px solid #74598e;outline-offset:0}
    .binder-nature-progress{display:block;appearance:none;width:96%;height:4px;margin:9px auto 0;border:0;border-radius:4px;background:#e1d9e3;color:#6f5387}
    .binder-nature-nav[hidden],.binder-ability[hidden],.binder-nature-progress[hidden]{display:none}
    .binder-nature-progress::-webkit-progress-bar{background:#e1d9e3;border-radius:4px}
    .binder-nature-progress::-webkit-progress-value{background:#6f5387;border-radius:4px}
    .binder-nature-progress::-moz-progress-bar{background:#6f5387;border-radius:4px}`;
    document.head.appendChild(st);
  } catch (err){}

  /* 初始化后重绘一次包面与货架，让精灵球立刻生效 */
  /* ---------- 等级宝箱：只掉落精灵球 ---------- */
  chestPack = function(){
    const r = Math.random() * .97;
    if (r < .58) return 'poke:1';
    if (r < .80) return 'great:1';
    if (r < .92) return 'ultra:1';
    return 'beast:1';
  };


  /* ---------- 等级：500 级起提高每级经验需求 ---------- */
  const LV_MAX = 1000;
  const EX_BASE_LEVEL = 150;
  const EX_BASE = 10780;
  const EX_POW = 0.6;
  const LEVEL_EXP_SCALE_START = 500;
  const LEVEL_EXP_SCALE = 5;
  const LEVEL_STEP_EXP = 10;       // 每 10 点经验 1 个宝箱（与改造前频率一致）
  // 第 L 级从「round 结果正好等于 L」的第一点经验开始（用 L-0.5 对齐，避免四舍五入错位）
  const baseExpForLv = L => L <= 1 ? 0
    : Math.ceil(EX_BASE * Math.pow((Math.min(LV_MAX, L) - 0.5) / EX_BASE_LEVEL, 1 / EX_POW));
  const levelExpScaleBase = baseExpForLv(LEVEL_EXP_SCALE_START);
  const expForLv = lv => {
    const base = baseExpForLv(lv);
    return base + Math.max(0, base - levelExpScaleBase) * (LEVEL_EXP_SCALE - 1);
  };
  const lvForExp = exp => {
    // 原曲线门槛按整数经验向上取整，反算时也要对齐到整数。
    const base = exp <= levelExpScaleBase ? Math.max(0, exp)
      : levelExpScaleBase + Math.floor((exp - levelExpScaleBase) / LEVEL_EXP_SCALE);
    return Math.max(1, Math.min(LV_MAX, Math.round(EX_BASE_LEVEL * Math.pow(base / EX_BASE, EX_POW))));
  };

  function levelState(){
    if (!save.level) save.level = {lv: 1, charge: 0, tints: []};
    const L = save.level;
    if (!Number.isFinite(L.expTotal)) L.expTotal = Math.max(0, ((L.lv || 1) - 1) * 10 + (L.charge || 0));
    if (!Number.isFinite(L.chestsGiven)) L.chestsGiven = Math.floor(L.expTotal / LEVEL_STEP_EXP);
    // 单独保留旧存档的等级进度，避免迁移经验计入宝箱和免费货架。
    if (!Number.isFinite(L.levelExpCredit)){
      const oldProgress = Math.max(0, Math.min(L.expTotal, baseExpForLv(LV_MAX)) - levelExpScaleBase);
      L.levelExpCredit = oldProgress * (LEVEL_EXP_SCALE - 1);
    }
    return L;
  }
  function levelProgress(){
    const L = levelState();
    const lv = Math.max(1, Math.min(LV_MAX, L.lv || 1));
    const lo = expForLv(lv), hi = expForLv(Math.min(LV_MAX, lv + 1));
    const need = Math.max(1, hi - lo);
    const cur = Math.max(0, Math.min(need, L.expTotal + L.levelExpCredit - lo));
    return {lv, lo, hi, need, cur, ratio: lv >= LV_MAX ? 1 : Math.max(0, Math.min(1, cur / need)), capped: lv >= LV_MAX};
  }
  function shareBar(){
    let el = levelBar.querySelector('.pk-share');
    if (!el){
      el = document.createElement('span');
      el.className = 'pk-share';
      levelBar.appendChild(el);
    }
    return el;
  }
  function paintLevelLabel(){
    const p = levelProgress();
    const tail = p.capped ? '已满级' : `${p.cur} / ${p.need}`;
    levelNum.innerHTML = `${p.lv} 级<small class="pk-exp-num">${tail}</small>`;
    try {
      const s = shareBar();
      s.classList.remove('on', 'ur');
      s.style.setProperty('--p', (p.ratio * 100).toFixed(2) + '%');
    } catch (e){}
    levelBar.title = p.capped ? '已满级' : `经验 ${p.cur} / ${p.need}（下一级）`;
  }
  function syncLevel(tier){
    const L = levelState();
    const before = L.lv || 1;
    L.lv = lvForExp(L.expTotal + L.levelExpCredit);
    const p = levelProgress();
    L.charge = Math.min(9, Math.round(p.ratio * 10));
    L.tints = Array(L.charge).fill(tier == null ? 0 : tier);
    // 宝箱按经验发（每 10 点 1 个），保证压缩后产出节奏不变
    const due = Math.floor(L.expTotal / LEVEL_STEP_EXP) - (L.chestsGiven || 0);
    if (due > 0){ save.chests = (save.chests || 0) + due; L.chestsGiven = (L.chestsGiven || 0) + due; }
    // 长条与存档同步（不再逐格播放，直接按比例填充）
    levelShown.lv = L.lv;
    levelShown.charge = L.charge;
    levelShown.tints = L.tints.slice();
    try { renderLevel(); } catch (e){}
    if (L.lv > before){ try { levelUpFx(); } catch (e){} }
  }
  gainExp = function(tier){
    const L = levelState();
    L.expTotal += LEVEL_CHARGE[tier] ?? 0;
    syncLevel(tier);
    try { applyLevel(); } catch (e){}
  };
  addCharge = function(tiers){                    // 一次性累加全部经验，只结算一次，跨级只触发一次 levelUpFx
    const L = levelState();
    for (const tier of tiers) L.expTotal += LEVEL_CHARGE[tier] ?? 0;
    syncLevel();
    try { applyLevel(); } catch (e){}
    storeSave();
  };
  const _renderLevel = renderLevel;
  renderLevel = function(){
    _renderLevel.apply(this, arguments);
    try { paintLevelLabel(); } catch (e){}
  };
  try {
    const st = document.createElement('style');
    st.textContent = `
      /* 十格隐掉，换成一条能丝滑推进的连续长条 */
      .level-bar{position:relative!important;display:block!important;height:12px;border-radius:6px;
        background:#221b2516;overflow:hidden;box-shadow:inset 0 0 0 1px #221b2514}
      .level-bar>i{position:absolute;inset:0;opacity:0!important;transition:none!important}
      .level-bar>.pk-share{position:absolute;left:0;top:0;bottom:0;display:block;opacity:1!important;width:var(--p,0%);background:linear-gradient(90deg,#3fa86a,#8fe07a 60%,#ffe9a6);
        border-radius:6px;transition:width .45s cubic-bezier(.3,.9,.3,1);box-shadow:0 0 8px #8fe07a55}
      .level-num{line-height:1.05}
      .level-num .pk-exp-num{display:block;font-size:9px;font-weight:650;letter-spacing:.02em;opacity:.62;
        font-variant-numeric:tabular-nums;transform:translateY(1px)}
    `;
    document.head.appendChild(st);
  } catch (e){}
  try { syncLevel(); storeSave(); } catch (e){}   // 按累计经验恢复等级并刷新界面

  /* ---------- 成就系统：彻底移除（含横幅 / 入口 / 页面 / 经验气泡） ---------- */
  function killAchievements(){
    checkTrophies = function(){ return null; };
    try {
      bannerQueue.length = 0;
      bannerBusy = false;
      nextBanner = function(){ bannerQueue.length = 0; };
      trophyBanner.classList.remove('in');
      trophyBanner.hidden = true;
      trophyBanner.remove();          // 节点直接摘掉，任何路径都不可能再弹出来
    } catch (err){}
    try {
      showTrophies = function(){};
      renderTrophies = function(){};
      const view = byId('trophyView');
      if (view) view.remove();
    } catch (err){}
    const st = document.createElement('style');
    st.textContent = `#trophyBanner,#trophyView,.trophy-banner,.cup{display:none!important}
      .trophy-exp-tag,.exp-tag.trophy-exp-tag{display:none!important}`;
    document.head.appendChild(st);
  }
  killAchievements();

  /* ---------- 手机端省电：降低 3D 包分辨率与帧率 ---------- */
  const _sizePack3d = sizePack3d;
  sizePack3d = function(){
    if (!pack3d.ok) return;
    const c = pack3d.canvas;
    const busy = (typeof progress !== 'undefined' && progress > 0) || grip || stage.classList.contains('opening');
    const cap = mobileRender ? (busy ? 1 : 1.2) : 2;   // 手指在包上时降到 1x，松手回 1.2x
    const dpr = Math.min(window.devicePixelRatio || 1, cap);
    const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (w && h && (c.width !== w || c.height !== h)){ c.width = w; c.height = h; }
  };
  packFrame = function(now){
    pack3d.raf = 0;
    if (screen !== 'home' || document.hidden) return;
    const idle = progress <= 0 && !grip && !motes.length && !stage.classList.contains('opening') && !stage.classList.contains('swapping');
    if (!idle || !pack3d.active) pack3d.active = now;
    const gap = mobileRender ? 70 : 40;          // 手机闲时约 14fps
    if (idle && now - (pack3d.drawn ?? 0) < gap){ pack3d.raf = requestAnimationFrame(packFrame); return; }
    pack3d.drawn = now;
    if (pack3d.ok && !stage.classList.contains('swapping')) drawPack3d(now);
    if (progress > 0 || motes.length || pack3d.mouthDirty){ drawMouthLight(now); pack3d.mouthDirty = progress > 0 || motes.length > 0; }
    if (!motion.matches || progress > 0 || motes.length || pack3d.face > .01 && pack3d.face < .99) pack3d.raf = requestAnimationFrame(packFrame);
  };
  const _emit = emit;
  emit = function(x, y, count, opts){
    return _emit(x, y, mobileRender ? Math.max(1, Math.ceil(count * .55)) : count, opts);
  };
  const _skyLoop = skyLoop;
  let skyTick = 0;
  skyLoop = function(now){
    if (mobileRender && (skyTick++ % 3)) return;   // 星空降到约 10fps
    return _skyLoop(now);
  };

  /* ---------- 动效节流：闲时暂停卡面动画 ---------- */
  try {
    const st = document.createElement('style');
    st.textContent = `
      /* 只播一次揭示动画，不再无限摇摆（整卡 transform + 大阴影每帧重合成） */
      .card{animation-iteration-count:1!important}
      /* 停留 2.5 秒后暂停卡面里所有持续动画（镭射/光晕/星芒/粒子） */
      #resultView.poke-idle .card,
      #resultView.poke-idle .card *,
      #resultView.poke-idle .card-stage *,
      #resultView.poke-idle #rays{animation-play-state:paused!important}
    `;
    document.head.appendChild(st);
  } catch (e){}
  let idleTimer = 0;
  function scheduleCardIdle(){
    const view = byId('resultView');
    if (!view) return;
    view.classList.remove('poke-idle');
    clearTimeout(idleTimer);
    const pause = () => {
      if (screen !== 'result') return;
      if (!ctaRow.classList.contains('waiting') && !card.classList.contains('hold') &&
          !cardStage.classList.contains('advancing')) view.classList.add('poke-idle');
      else idleTimer = setTimeout(pause, 500);
    };
    idleTimer = setTimeout(pause, 2500);
  }
  ['pointerdown', 'touchstart', 'wheel'].forEach(t => window.addEventListener(t, () => {
    if (screen === 'result') scheduleCardIdle();
  }, {passive: true}));
  const _renderPerson2 = renderPerson;
  renderPerson = function(p, source, animate){
    _renderPerson2(p, source, animate);
    scheduleCardIdle();
  };

  /* ---------- 移动端：托盘保留静态小包，市场使用共享 WebGL ----------
     注意：画布节点必须保留。底栏切包、宝箱飞包都会用 canvas 取位置，
     早先直接 replaceWith(img) 会让运行中新增的卡包「点不动」（找不到 canvas 抛错）。 */
  const _mountMini = mountMiniPack;
  mountMiniPack = function(canvas, key, phase, roll){
    if (!mobileRender || canvas.closest('#marketView')) return _mountMini(canvas, key, phase, roll);
    try {
      const src = packThumb(key);
      if (!src) return _mountMini(canvas, key, phase, roll);
      canvas.classList.add('mini-sway');
      canvas.style.setProperty('--ph', (-((phase || 0) * 1.7) % 5).toFixed(2) + 's');
      canvas.style.background = `url("${src}") center/100% 100% no-repeat`;
    } catch (e){ return _mountMini(canvas, key, phase, roll); }
  };

  /* ---------- 长按批量开包 ---------- */
  function pokeToast(msg){
    let t = document.getElementById('pokeToast');
    if (!t){
      t = document.createElement('div');
      t.id = 'pokeToast';
      t.className = 'notr';
      t.setAttribute('role', 'status');
      t.style.cssText = 'position:fixed;left:50%;bottom:104px;transform:translate(-50%,8px);z-index:60;padding:9px 16px;border-radius:12px;background:#16151feb;border:1px solid #ffffff24;color:#f2eadb;font:600 12px/1.4 "PingFang SC",system-ui,sans-serif;letter-spacing:.04em;opacity:0;transition:.22s;pointer-events:none;white-space:nowrap;box-shadow:0 10px 24px -12px #000';
      document.body.appendChild(t);
    }
    t.textContent = tr(msg);
    requestAnimationFrame(() => { t.style.opacity = '1'; t.style.transform = 'translate(-50%,0)'; });
    clearTimeout(t._timer);
    t._timer = setTimeout(() => { t.style.opacity = '0'; t.style.transform = 'translate(-50%,8px)'; }, 1900);
  }
  document.addEventListener('marketrefresh', ev => {
    const {comboRefreshed,offer} = ev.detail;
    const kind = offer.split(':')[0];
    const message = comboRefreshed ? '组合包已刷新' : '市场已刷新';
    pokeToast(specialShelfPacks.includes(kind) ? `${tr(message)} · ${localizedPackName(offer)}` : message);
  });
  const BATCH_MIN_PACKS = 2;
  const BATCH_MAX_PACKS = 1000;
  const packConfig = key => PACK_CONF[String(key).split(':')[0]];
  function listedPackOdds(conf){
    return normalizePackWeights(packOdds(conf).slice(0, DIAMOND_TIER));
  }
  function batchOpen(){
    if (opening || swapping || chestBusy || dialog.open || screen !== 'home' || !hasPack()) return false;
    const current = save.currentPack;
    const type = packStockGroup(current);
    if (!packConfig(current)) return false;
    const packs = [];
    let count = 0;
    const keys = [current, ...Object.keys(save.packs).filter(key => key !== current)];
    for (const key of keys){
      if (packStockGroup(key) !== type) continue;
      const quantity = Math.min(save.packs[key], BATCH_MAX_PACKS - count);
      if (quantity <= 0) continue;
      packs.push([key, quantity]);
      count += quantity;
      if (count === BATCH_MAX_PACKS) break;
    }
    if (count < BATCH_MIN_PACKS){ pokeToast('同类型至少有 2 包才能批量开'); return false; }
    recoverPackInput();
    clickBlocked = true;
    dismissGuide();
    const cards = packs.reduce((sum, [key, stock]) => sum + packCards(key) * stock, 0);
    try { createPending(); } catch (e){
      console.error(e);
      pokeToast('暂时无法开包，请重试');
      return false;
    }
    const parked = packs.flatMap(([key]) => {
      const pack = key === current ? null : save.parked?.[key];
      return pack ? [{key: pack.cards[0], wishId: pack.wishId, queue: pack.queue}, ...(pack.rest || [])] : [];
    });
    progress = 1;
    try { setTear(1); } catch (e){}
    if (!finishPack({packs, count, cards, parked})) return false;
    pokeToast('已开启 ' + count + ' 包');
    return true;
  }
  (function(){
    const holdMs = 440;
    let hold = null, timer = 0;
    function clear(){
      clearTimeout(timer);
      hold = null;
    }
    function openHeldPack(){
      const current = hold?.current;
      clear();
      if (current === save.currentPack && !grip?.active && batchOpen()) navigator.vibrate?.(12);
    }
    pouch.addEventListener('pointerdown', ev => {
      if (!ev.isPrimary){ clear(); return; }
      if (opening || swapping || chestBusy || dialog.open || screen !== 'home' || ev.button !== 0) return;
      const current = save.currentPack;
      if (!hasPack() || !packConfig(current) || shownGroupCount(current) < BATCH_MIN_PACKS) return;
      clear();
      hold = {id: ev.pointerId, x: ev.clientX, y: ev.clientY, current, start: performance.now(),
        slop: ev.pointerType === 'touch' ? 14 : dragThreshold};
      timer = setTimeout(openHeldPack, holdMs);
    }, true);
    const moved = ev => Math.hypot(ev.clientX - hold.x, ev.clientY - hold.y) >= hold.slop;
    document.addEventListener('pointermove', ev => {
      if (hold?.id === ev.pointerId && moved(ev)) clear();
    }, true);
    document.addEventListener('pointerup', ev => {
      if (hold?.id !== ev.pointerId) return;
      if (!moved(ev) && performance.now() - hold.start >= holdMs) openHeldPack();
      else clear();
    }, true);
    document.addEventListener('pointercancel', ev => { if (hold?.id === ev.pointerId) clear(); }, true);
    document.addEventListener('pointerdown', ev => { if (hold && hold.id !== ev.pointerId) clear(); }, true);
    document.addEventListener('visibilitychange', () => { if (document.hidden) clear(); });
    window.addEventListener('blur', clear);
    pouch.addEventListener('contextmenu', ev => ev.preventDefault());
    const hint = document.createElement('button');
    hint.type = 'button';
    hint.id = 'batchHint';
    hint.textContent = '批量开包 · 同类型满 2 包也可长按';
    hint.style.cssText = 'align-self:center;padding:6px 10px;font-size:11px;color:#60556d;text-align:center';
    hint.addEventListener('click', batchOpen);
    stage.insertAdjacentElement('afterend', hint);
  })();

  /* ---------- 批量开包：普通档位直接显示，SSR / UR 等完整揭晓 ---------- */
  const AUTO_FLIP_GAP = 320;          // 普通卡停留
  const AUTO_FLIP_RARE_PAUSE = 3000;  // 下一张是 SSR / UR 时，先停这么久留出手动点击的机会
  let autoFlipOn = false, autoFlipDue = 0, autoFlipSeen = false;
  function autoFlipStop(){
    autoFlipOn = false; autoFlipDue = 0; autoFlipSeen = false;
  }
  const _finishPack = finishPack;
  finishPack = function(batch){
    const ok = _finishPack(batch);
    if (ok){
      autoFlipOn = !!(batch && ((batch.count ?? 0) > 1 || (batch.packs?.length ?? 0) > 1));
      autoFlipDue = 0; autoFlipSeen = false;
    }
    return ok;
  };
  const _renderPersonAuto = renderPerson;
  renderPerson = function(p, source, animate){
    const showImmediately = autoFlipOn && source === 'home' && p.tier <= 2;
    return _renderPersonAuto(p, source, animate && !showImmediately);
  };
  function autoFlipTick(){
    if (!autoFlipOn) return;
    // 开包后卡面有几百毫秒才切到结果页，这段时间只等不退出
    if (screen !== 'result' || resultSource !== 'home'){
      autoFlipDue = 0;
      if (autoFlipSeen) autoFlipStop();     // 已经翻到结果页又离开 → 结束
      return;
    }
    autoFlipSeen = true;
    // 玩家点开卡面详情 = 想细看，交还给手动
    if (dialog.open){ autoFlipStop(); return; }
    // 队列空 = 已经是最后一张，把「下一包」留给玩家自己按
    if (!revealQueue.length){ autoFlipStop(); return; }
    const tier = viewed ? (viewed.tier || 0) : 0;
    const nextTier = revealQueue[0].tier || 0;
    const now = performance.now();
    if (!canAdvanceResult()){ autoFlipDue = 0; return; }
    if (!autoFlipDue){
      // 下一张是 SSR / UR：先停 3 秒，这段时间随时可以自己点；没点就继续自动翻
      autoFlipDue = now + (nextTier >= 3 ? AUTO_FLIP_RARE_PAUSE : AUTO_FLIP_GAP);
      return;
    }
    if (now >= autoFlipDue){ autoFlipDue = 0; advanceResult(-1, tier >= 3); }
  }
  try { setInterval(autoFlipTick, 160); } catch (e){}
  ['pointerdown', 'keydown'].forEach(type => window.addEventListener(type, () => {
    if (autoFlipOn) autoFlipDue = 0;   // 玩家自己动手了，就把自动倒计时推后
  }, {passive: true}));

  /* ---------- 奖杯：换成宝可梦口径，删掉不存在的人属性 ---------- */
  const TCACHE = new Map();
  function trophyInfo(key){
    if (TCACHE.has(key)) return TCACHE.get(key);
    let p = null;
    try { p = loadPerson(key); } catch (e){ p = null; }
    let v = null;
    if (p && p.__mon){
      const m = p.__mon;
      v = {tier: p.tier, id: m.id, types: m.types, gen: m.gen, flag: m.flag,
           stats: natureStats(m.base, m), ver: m.ver.id};
    }
    TCACHE.set(key, v);
    return v;
  }
  trophyStats = function(){
    const s = {tiers:[0,0,0,0,0,0], species:new Set(), versions:new Set(), gens:new Set(), types:new Set(),
               legend:0, myth:0, peak:0, hex:0, attr:[0,0,0,0,0,0], total:0};
    for (const key of save.keys){
      const m = trophyInfo(key);
      if (!m) continue;
      s.tiers[m.tier]++;
      s.species.add(m.id); s.versions.add(m.ver); s.gens.add(m.gen);
      for (const t of m.types) s.types.add(t);
      if (m.flag === 'L') s.legend++;
      if (m.flag === 'M') s.myth++;
      let mx = 0, mn = 999;
      for (let i = 0; i < 6; i++){ const v = m.stats[i]; if (v > mx) mx = v; if (v < mn) mn = v; if (v >= 100) s.attr[i]++; }
      if (mx >= 150) s.peak++;
      if (mn >= 80) s.hex++;
    }
    return s;
  };
  function specialKinds(){
    const list = (save.trophy && save.trophy.kinds) || [];
    let n = 0;
    for (const k of list){ const c = PACK_CONF[String(k).split(':')[0]]; if (c && c.type) n++; }
    return n;
  }
  (function(){
    const drop = new Set(['places','home','eras','old','now','roles','elders','century','babies',
      'talents','gifted','genius','peak','hex','body','mind','joy','fame','looks','luck','past','namesake','twin']);
    for (let i = TROPHY_TRACKS.length - 1; i >= 0; i--) if (drop.has(TROPHY_TRACKS[i].id)) TROPHY_TRACKS.splice(i, 1);
    const kinds = TROPHY_TRACKS.find(t => t.id === 'kinds');
    if (kinds) kinds.steps = [[3,TW],[6,TB],[10,TP],[15,TO],[20,TX]];
    const blue = TROPHY_TRACKS.find(t => t.id === 'blue');
    if (blue){
      blue.id = 'special'; blue.name = '属性球';
      blue.goal = n => `开过 ${n} 种属性球`;
      blue.steps = [[1,TW],[4,TB],[8,TP],[12,TO],[16,TX]];
      blue.value = () => specialKinds();
    }
    const ATTR = ['生命','攻击','防御','特攻','特防','速度'];
    const added = [
      {id:'species', name:'图鉴', goal:n=>`收集 ${n} 种宝可梦`, steps:[[10,TW],[50,TB],[150,TP],[350,TO],[600,TX]], value:s=>s.species.size},
      {id:'versions', name:'版本', goal:n=>`收集 ${n} 个版本`, steps:[[2,TW],[5,TB],[9,TP],[14,TO],[20,TX]], value:s=>s.versions.size},
      {id:'gens', name:'世代', goal:n=>`集齐 ${n} 个世代`, steps:[[2,TW],[4,TB],[6,TP],[8,TO],[9,TX]], value:s=>s.gens.size},
      {id:'types', name:'属性', goal:n=>`收集 ${n} 种属性`, steps:[[3,TW],[6,TB],[10,TP],[14,TO],[18,TX]], value:s=>s.types.size},
      {id:'legend', name:'传说', goal:n=>`收集 ${n} 张传说宝可梦`, steps:[[1,TW],[3,TB],[8,TP],[15,TO],[25,TX]], value:s=>s.legend},
      {id:'myth', name:'幻兽', goal:n=>`收集 ${n} 张幻之宝可梦`, steps:[[1,TW],[2,TB],[5,TP],[8,TO],[12,TX]], value:s=>s.myth},
      {id:'peak', name:'尖峰', goal:n=>`拥有 ${n} 张单项种族值 ≥150 的卡`, steps:[[1,TB],[5,TP],[15,TO],[30,TX]], value:s=>s.peak},
      {id:'hex', name:'六边形', goal:n=>`拥有 ${n} 张六项种族值都 ≥80 的卡`, steps:[[1,TB],[3,TP],[8,TO],[15,TX]], value:s=>s.hex}
    ];
    ATTR.forEach((name, i) => added.push({
      id:'a' + i, name,
      goal:n=>`拥有 ${n} 张${name} ≥100 的卡`,
      steps:[[10,TW],[50,TB],[150,TP],[400,TO],[700,TX]],
      value:s=>s.attr[i]
    }));
    const at = TROPHY_TRACKS.findIndex(t => t.id === 'total');
    TROPHY_TRACKS.splice(at < 0 ? TROPHY_TRACKS.length : at, 0, ...added);
  })();

  /* 清理原版存档里的“人类”卡；并把老存档（键 = id:版本）迁移成 id:版本*25+性格 */
  try {
    if (save && Array.isArray(save.keys)){
      let migrated = false;
      try { migrated = localStorage.getItem('poke-key-v2') === '1'; } catch (e){}
      if (!migrated){
        const migrateKey = k => {
          const [i, a] = String(k).split(':').map(Number);
          if (!(i >= 1 && i <= 1025) || !isFinite(a)) return k;
          if (a < VERS.length) return i + ':' + (a * NAT_COUNT + natureOf(i, a).idx);
          return k;
        };
        const migrateRecord = record => Object.fromEntries(Object.entries(record).map(([key, value]) =>
          [migrateKey(key), value]));
        save.keys = [...new Set(save.keys.map(migrateKey))];
        save.favorites = [...new Set(save.favorites.map(migrateKey))];
        save.gifted = [...new Set(save.gifted.map(migrateKey))];
        const levels = {};
        for (const [key, level] of Object.entries(save.enhancements)){
          const migratedKey = migrateKey(key);
          levels[migratedKey] = Math.max(levels[migratedKey] || 0, level);
        }
        save.enhancements = levels;
        save.cardWishes = migrateRecord(save.cardWishes);
        save.nameOverrides = migrateRecord(save.nameOverrides);
      }
      save.keys = save.keys.filter(k => {
        const [i, a] = String(k).split(':').map(Number);
        if (i >= 1 && i <= 1025) return a >= 0 && Math.floor(a / NAT_COUNT) < VERS.length;
        if (i >= 10001 && i <= 29999) return Number.isInteger(a) && a >= 0;   // 特殊形态
        if (i >= 30001 && i <= 39999) return true;                            // 技能卡
        if (i >= 40001 && i <= 49999) return true;                            // 道具卡
        return false;
      });
      if (!migrated){
        storeSave();
        if (!storageIssue) localStorage.setItem('poke-key-v2', '1');
      }
    }
    if (pending && !pending.__mon && !pending.__move && !pending.__item){ pending = null; }
    if (save && save.pending && (!pending)) save.pending = null;
    if (typeof prepareNext === 'function' && !opening) prepareNext();
  } catch (err){}

  /* ---------- 每日礼物：右下角，2 级后每天可领 1 次（3 个高级球卡包） ---------- */
  const GIFT_KEY = 'poke-daily-gift-v1';
  const GIFT_PACK = 'ultra:1', GIFT_NUM = 3, GIFT_MIN_LEVEL = 2;
  function grantComboLoginGift(now = Date.now()){
    if (now < COMBO_LOGIN_GIFT_START || now >= COMBO_LOGIN_GIFT_END || save.comboLoginGiftDay === COMBO_LOGIN_GIFT_DAY) return false;
    for (const kind of specialShelfPacks){
      const key = comboPackKey(kind);
      save.packs[key] = (save.packs[key] ?? 0) + 3;
    }
    save.comboLoginGiftDay = COMBO_LOGIN_GIFT_DAY;
    storeSave();
    return true;
  }
  function showComboLoginGift(){
    if (document.hidden || !grantComboLoginGift()) return;
    if (opening || chestBusy) renderTray();
    else syncCurrentPack();
    counters();
    pokeToast('登录礼物已到账：四种组合包各 3 个');
  }
  document.addEventListener('pokecardready',showComboLoginGift,{once:true});
  document.addEventListener('visibilitychange',showComboLoginGift);
  window.addEventListener('pageshow',showComboLoginGift);
  function giftToday(){
    try { return dayKey(); } catch (e){ return new Date().toDateString(); }
  }
  function giftClaimed(){
    try { return localStorage.getItem(GIFT_KEY) === giftToday(); } catch (e){ return false; }
  }
  function giftLevel(){
    return (save && save.level && save.level.lv) || 1;
  }
  function giftRefresh(){
    const btn = byId('poDailyGift');
    if (!btn) return;
    const done = giftClaimed(), unlocked = giftLevel() >= GIFT_MIN_LEVEL;
    btn.classList.toggle('done', done);
    // 2 级前不出现；领过之后当天直接消失
    btn.classList.toggle('off', done || !unlocked);
    btn.setAttribute('aria-label', done ? '今日礼物已领取，明天再来'
      : unlocked ? '领取每日礼物：高级球卡包 ×3' : `${GIFT_MIN_LEVEL} 级解锁每日礼物`);
    const main = btn.querySelector('.pg-main'), sub = btn.querySelector('.pg-sub');
    if (main) main.textContent = done ? '明日再来' : '每日礼物';
    if (sub) sub.textContent = done ? '今天已领' : '高级球 ×3';
  }
  function claimGift(){
    if (chestBusy || opening || dialog.open) return;
    if (giftLevel() < GIFT_MIN_LEVEL){ pokeToast(`${GIFT_MIN_LEVEL} 级才能领取每日礼物`); return; }
    if (giftClaimed()){ pokeToast('今天的礼物已经领过了，明天再来'); return; }
    try { localStorage.setItem(GIFT_KEY, giftToday()); } catch (e){}
    save.packs[GIFT_PACK] = (save.packs[GIFT_PACK] ?? 0) + GIFT_NUM;
    if (!save.packs[save.currentPack]) save.currentPack = GIFT_PACK;
    storeSave();
    try { syncCurrentPack(); } catch (e){}
    try { counters(); } catch (e){}
    giftRefresh();
    const btn = byId('poDailyGift');
    if (btn){ btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop'); }
    pokeToast('每日礼物：高级球卡包 ×3');
    navigator.vibrate?.(14);
  }
  function installGift(){
    let btn = byId('poDailyGift');
    if (!btn){
      btn = document.createElement('button');
      btn.id = 'poDailyGift';
      btn.type = 'button';
      btn.className = 'po-gift';
      btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11.2h16V20a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M3 7.6h18v3.6H3z"/><path d="M12 7.6V21"/><path d="M12 7.6S10.7 3 8.4 3a2.3 2.3 0 0 0 0 4.6z"/><path d="M12 7.6S13.3 3 15.6 3a2.3 2.3 0 0 1 0 4.6z"/></svg><span class="pg-txt"><b class="pg-main">每日礼物</b><i class="pg-sub">高级球 ×3</i></span><span class="pg-dot" aria-hidden="true"></span>`;
      btn.addEventListener('click', claimGift);
    }
    const homeIcons = byId('pokeHomeIcons');
    if (homeIcons){
      if (btn.parentNode !== homeIcons) homeIcons.prepend(btn);
    } else {
      const foot = document.querySelector('#sharedDock .home-foot');
      if (!btn.parentNode) (foot || document.body).appendChild(btn);
    }
    giftRefresh();
  }
  /* ---------- UI 布局重构：释放空间、底栏下移、移走多余文案、钻石棱镜视觉 ---------- */
  function upgradeLayoutAndVisuals(){
    // 1. 将说明按钮、语言选择、已开启包统计搬迁至顶部紧凑工具条，释放底栏高度并下移底栏
    const topbar = document.querySelector('#frame > .topbar');
    const aboutBtn = byId('aboutButton');
    const langBtn = byId('langButton');
    const homeCount = byId('homeCount');
    const soundBtn = byId('soundButton');
    if (topbar && aboutBtn && langBtn && homeCount){
      let left = topbar.querySelector('.pk-top-left');
      if (!left){
        left = document.createElement('div');
        left.className = 'pk-top-left';
        topbar.prepend(left);
      }
      if (aboutBtn.parentNode !== left) left.appendChild(aboutBtn);
      if (langBtn.parentNode !== left) left.appendChild(langBtn);
      let right = topbar.querySelector('.pk-top-right');
      if (!right){
        right = document.createElement('div');
        right.className = 'pk-top-right';
        topbar.appendChild(right);
      }
      if (homeCount.parentNode !== right) right.appendChild(homeCount);
      if (soundBtn && soundBtn.parentNode !== right) right.appendChild(soundBtn);
      // 隐藏空掉的 .home-foot 彻底把底栏往下移
      const foot = document.querySelector('#sharedDock .home-foot');
      if (foot) foot.hidden = true;
    }
    const diaBtn = document.querySelector('#tierFilter button[data-tier="5"]');
    if (diaBtn) diaBtn.title = '钻石';
    // 3. 确保每日礼物搬入主页快捷图标行左侧
    installGift();
  }
  try {
    const st = document.createElement('style');
    st.textContent = `
      /* ===== 1. 顶部工具栏重排 & 底栏下移释放空间 ===== */
      #frame > .topbar{
        height:38px!important;min-height:38px!important;padding:4px 0 2px;
        display:flex!important;align-items:center;justify-content:space-between;gap:6px;flex:none;z-index:8
      }
      #frame > .topbar > span:empty,#frame > .topbar > .tools{display:none!important}
      .pk-top-left,.pk-top-right{display:inline-flex;align-items:center;gap:6px;min-width:0}
      .pk-top-left .about-button,.pk-top-left .lang-button{
        height:25px;font-size:11px;background:#fffdf8cc;box-shadow:inset 0 0 0 1px #221b2520
      }
      .pk-top-right #homeCount{
        margin:0!important;padding:0 9px;height:25px;display:inline-flex;align-items:center;gap:2px;
        border-radius:99px;background:#fffdf8cc;box-shadow:inset 0 0 0 1px #221b251c;
        font-size:11px;line-height:1;color:var(--muted,#6b6376);white-space:nowrap
      }
      .pk-top-right #homeCount strong{color:var(--ink,#221b25);font-weight:850;margin:0 2px}
      .pk-top-right #soundButton{width:26px;height:26px;border-radius:99px;background:#fffdf8cc;box-shadow:inset 0 0 0 1px #221b251c}
      .pk-top-right #soundButton svg{width:14px;height:14px}
      /* 移除多余文案：主页副标题“开卡包..” & 图鉴标题下方“已收录..” */
      #gameTagline,#binderCount{display:none!important}
      .intro{padding-top:2px!important}
      #gameTitle{margin-bottom:4px!important}
      /* 底栏下移收紧，释放最大展示空间 */
      .shared-dock{padding-top:0!important;padding-bottom:max(4px,env(safe-area-inset-bottom))!important}
      .shared-dock .home-entries{margin:4px 0 0!important;border-radius:18px}
      .shared-dock .entry{height:46px!important}
      .shared-dock .home-foot{display:none!important}
      html.tab-layout #frame>main>section:not(#homeView){padding-top:6px!important}
      #binderView h2,#marketView h2{margin:2px 0 8px!important;font-size:22px!important}
      /* 主页每日礼物按钮放入快捷行左侧 */
      #pokeHomeIcons{align-items:center!important}
      .po-gift{margin-right:auto;position:relative;
        display:none;align-items:center;gap:6px;height:32px;padding:0 11px 0 8px;box-sizing:border-box;
        border:1px solid #d8a95a;border-radius:99px;
        background:linear-gradient(120deg,#e0b878,#fbeecd 46%,#e8cb95 74%,#c99a4e);color:#4a2e00;
        font:800 11px/1.05 "PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif;
        letter-spacing:.05em;box-shadow:0 6px 14px -12px #a7772f,inset 0 1px 0 #fff9;
        transition:transform .18s;-webkit-tap-highlight-color:transparent}
      body[data-screen="home"] .po-gift{display:inline-flex}
      .po-gift.off{display:none!important}
      .po-gift:active{transform:scale(.95)}
      .po-gift svg{width:15px;height:15px;flex:none;opacity:.9}
      .po-gift .pg-txt{display:flex;flex-direction:column;align-items:flex-start;gap:1px;line-height:1.05}
      .po-gift .pg-main{font-style:normal;font-weight:900;letter-spacing:.06em;font-size:11px}
      .po-gift .pg-sub{font-style:normal;font-size:8px;font-weight:700;opacity:.72;letter-spacing:.02em}
      .po-gift .pg-dot{position:absolute;top:-2px;right:-2px;width:8px;height:8px;border-radius:50%;
        background:#e3372e;box-shadow:0 0 0 2px #f6f1e6}
      .po-gift.done{filter:none;border-color:#cdbfa6;color:#6b6376;
        background:linear-gradient(120deg,#f1e9da,#fbf6ec 55%,#efe4d2);
        box-shadow:0 10px 20px -18px #00000055,inset 0 1px 0 #fff}
      .po-gift.done .pg-dot{display:none}
      .po-gift.pop{animation:pg-pop .5s ease}
      @keyframes pg-pop{0%{transform:scale(1)}38%{transform:scale(1.14)}100%{transform:scale(1)}}

      /* ===== 2. feat/level-exp-rework 主页等级进度条视觉精修 ===== */
      #homeView .level-row{
        padding:6px 10px;border-radius:14px;background:linear-gradient(180deg,#fffdf8d6,#f5ede0d6);
        border:1px solid #221b2514;box-shadow:0 8px 18px -16px #3a2a1a88,inset 0 1px 0 #fff
      }
      .level-bar{height:11px!important;border-radius:99px!important;background:#221b2518!important;
        box-shadow:inset 0 1px 2px #00000020,0 1px 0 #ffffffaa!important}
      .level-bar>.pk-share{
        border-radius:99px!important;
        background:linear-gradient(90deg,#2d9e64 0%,#63d485 52%,#f4dc86 100%)!important;
        box-shadow:0 0 10px #5fd08066,inset 0 1px 0 #ffffff88!important
      }
      .level-num{font-weight:900!important;color:#221b25}
      .level-num .pk-exp-num{color:#7c6d5c;opacity:.88!important;font-weight:750!important}

      /* ===== 3. 钻石等级 (DR) ===== */
      .rarity-frame.DR{
        --slab:linear-gradient(135deg,#faf9fb 0%,#e4e2e9 45%,#fefdfd 75%,#dedce4 100%);
      }
      .rarity.DR{
        color:#0d2c4d!important;
        background:linear-gradient(120deg,#e4fbff,#7de4ff 40%,#d6b8ff 72%,#ffffff)!important;
        box-shadow:inset 0 0 0 1px #5bc7f2,0 2px 8px -3px #38b6ffaa!important;
        font-weight:900!important;letter-spacing:.06em
      }
      .card.DR .record{
        background:var(--paper-tex,none),linear-gradient(140deg,#f1fdff 0%,#e2f6ff 38%,#f3ebff 74%,#e8fbff 100%)!important
      }
      .card.DR .card-inner:after{
        background-image:linear-gradient(112deg,transparent 26%,#ffffff8c 42%,#ffffff4d 50%,#e7dcf055 58%,transparent 72%)
      }
      .card.DR .card-score{
        background:linear-gradient(110deg,#0284c7,#38bdf8,#818cf8,#c084fc,#0284c7) 0 0/200% 100%!important;
        -webkit-background-clip:text!important;background-clip:text!important;color:transparent!important
      }
      .card-stage.DR .aura{
        background:radial-gradient(circle,#fff9,#e6d9f044 48%,transparent 74%)!important
      }
      .tp-diamond{
        background:linear-gradient(120deg,#dffbff,#84e6ff 48%,#d6c2ff)!important;
        color:#0d2c4d!important;box-shadow:inset 0 0 0 1px #5bc7f288!important
      }
      .ur-splash.dr b{
        font-size:min(40vw,210px);
        background:linear-gradient(130deg,#ffffff,#84ebff 36%,#c9b8ff 70%,#ffffff);
        -webkit-background-clip:text;background-clip:text;color:transparent;
        filter:drop-shadow(0 0 14px #7ce8ff) drop-shadow(0 0 28px #7b6cff) drop-shadow(0 10px 18px #0c2440cc)
      }
      .ur-splash.dr.go u{border-color:#d8faff;box-shadow:0 0 34px #6be4ff,inset 0 0 30px #b99dff;animation:ur-ring 1.3s cubic-bezier(.2,.8,.3,1) .32s both}
      .flash.DR{background:radial-gradient(circle at 50% 45%,#ffffff,#84ebff99 45%,transparent 78%)}
      .card.reveal-5 .card-body{animation:nova-spin 2s cubic-bezier(.14,.8,.2,1) backwards,sway 9s 2s ease-in-out infinite}
      #tierFilter{gap:5px!important}
      #tierFilter button[data-tier="5"]{padding-inline:9px}

      /* ===== 4. 技能卡 / 道具卡卡面详情框 ===== */
      .pk-special-box{
        margin:2.2cqi 0 1cqi;padding:2.6cqi 3.2cqi;border-radius:10px;
        background:linear-gradient(180deg,#ffffffc8,#f4efe4b8);
        border:1px solid #221b251c;text-align:left;line-height:1.55
      }
      .pk-special-box .pk-sb-title{font-size:clamp(9.5px,3.2cqi,11.5px);font-weight:850;letter-spacing:.12em;color:#8a5a1c;margin-bottom:3px}
      .pk-special-box p{margin:0;font-size:clamp(10.5px,3.6cqi,12.5px);color:#2b2230;font-weight:600}
      .pk-special-box .pk-sb-sub{margin-top:4px;font-size:clamp(9.5px,3.1cqi,11px);color:#706579;font-weight:500}

    `;
    document.head.appendChild(st);
  } catch (e){}
  try { upgradeLayoutAndVisuals(); } catch (e){}
  setTimeout(() => { try { upgradeLayoutAndVisuals(); } catch (e){} }, 120);
  setTimeout(() => { try { upgradeLayoutAndVisuals(); } catch (e){} }, 800);
  /*__BATTLE_GUIDE__*/
  const UPDATE_TIP_KEY = 'pokecard-update-tip-build';
  let updateTipAcknowledged = false;
  function showUpdateTip(){
    if (updateTipAcknowledged || screen !== 'home' || dialog.open || !byId('gameBoot').hidden) return;
    try {
      if (localStorage.getItem(UPDATE_TIP_KEY) === APP_BUILD){ updateTipAcknowledged = true; return; }
    } catch {}
    openEvolutionGuide(() => {
      updateTipAcknowledged = true;
      try { localStorage.setItem(UPDATE_TIP_KEY, APP_BUILD); } catch {}
    });
  }
  document.addEventListener('pokecardready',showUpdateTip,{once:true});
  dialog.addEventListener('close',showUpdateTip);
  try {
    const _show = show;
    show = function(target){ _show(target); try { giftRefresh(); } catch (e){} showUpdateTip(); };
  } catch (e){}
  try {  // 升级时（2 级解锁）立刻重新判断要不要显示礼物按钮
    const _renderLevel = renderLevel;
    renderLevel = function(){ const out = _renderLevel.apply(this, arguments); try { giftRefresh(); } catch (e){} return out; };
  } catch (e){}

  /* ---------- 左下角「关于」：换成固定的开源 / 免责声明 ---------- */
  const CONTACT_EMAIL = 'ws1234561959@outlook.com';
  const DISCLAIMER_HTML = `<div class="po-dc">
    <p>本游戏是开源的、非官方的宝可梦主题卡牌收集网页版，仅用于编程学习与技术演示，完全免费、不含任何商业行为。</p>
    <ul>
      <li>与任天堂、GAME FREAK、The Pokémon Company 及其关联公司没有任何隶属或合作关系，未获其授权、赞助或背书。</li>
      <li>宝可梦的名称、形象、精灵图、商标及其它一切相关权利，均归原权利人所有；本项目不主张任何相关权利。</li>
      <li>卡面数值与图鉴资料整理自 PokeAPI 等公开数据源，精灵图取自 PokeAPI/sprites（含 Pokémon HOME 模型），仅供学习交流，请勿用于商业用途。</li>
      <li>游戏存档（卡牌、训练家名称、等级等）只保存在你本机的浏览器里，不会上传；实时对战仅同步阵容与比分。</li>
      <li>若权利人认为本项目的任何内容侵犯了其权益，请通过下方邮箱联系，我们将立即删除相关内容。</li>
    </ul>
    <p class="po-dc-src">联系邮箱<br><a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a></p>
  </div>`;
  showAbout = function(){
    openDialog('免责声明', DISCLAIMER_HTML);
  };
  try {
    const st = document.createElement('style');
    st.textContent = `
      .po-dc{font-size:12.5px;line-height:1.9;color:#4a4050}
      .po-dc h3{margin:0 0 10px;font-size:13.5px;font-weight:900;letter-spacing:.18em;color:#221b25}
      .po-dc p{margin:0}
      .po-dc ul{margin:9px 0 0;padding-left:17px}
      .po-dc li{margin:6px 0}
      .po-dc b{color:#8a5a1c;font-weight:800}
      .po-dc .po-dc-src{margin:13px 0 0;padding:9px 11px;border-radius:10px;
        background:#fff8e6;border:1px solid #e0b35e66;font-size:11.5px;line-height:1.7}
      .po-dc .po-dc-src a{color:#8a5a1c;font-weight:800;text-decoration:none;border-bottom:1px dashed #c08a2a}
    `;
    document.head.appendChild(st);
  } catch (e){}

  // 更新程序校验完新资源后统一切换标签页。
  if (window.isSecureContext && 'serviceWorker' in navigator) {
    const worker = navigator.serviceWorker;
    const firstVisit = !worker.controller;
    worker.register('sw.js', {updateViaCache: 'none'}).then(registration => {
      const notice = byId('gameUpdate');
      let lastCheck = Date.now();
      const checkForUpdate = () => {
        if (document.hidden || !navigator.onLine || Date.now() - lastCheck < 30000) return;
        lastCheck = Date.now();
        registration.update().catch(() => {});
      };
      const watchInstall = () => {
        const installing = registration.installing;
        if (!installing || !worker.controller) return;
        notice.textContent = LANG === 'en' ? 'Updating game…' : LANG === 'zh-Hant' ? '正在更新遊戲…' : '正在更新游戏…';
        notice.hidden = false;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'redundant') notice.hidden = true;
        });
      };
      registration.addEventListener('updatefound', watchInstall);
      watchInstall();
      document.addEventListener('visibilitychange', checkForUpdate);
      window.addEventListener('online', () => { lastCheck = 0; checkForUpdate(); });
      setInterval(checkForUpdate, 5 * 60 * 1000);
      if (firstVisit) worker.ready.then(({active}) => active?.postMessage({type: 'cache-open-page', build: APP_BUILD}));
    }).catch(() => {});
  }

  /*__BATTLE_UI__*/

  if (location.search.indexOf('pokeDebug') >= 0){
    window.__pokeDebug = {
      card(id, vi, nat){
        const p = monCard(id, vi, nat);
        renderPerson(p, 'home', false);
        for (const k in views) views[k].hidden = (k !== 'result');
        screen = 'result';
        return p;
      },
      binder(keys){
        (keys || []).forEach(k => { if (!save.keys.includes(k)) save.keys.push(k); });
        showBinder(); renderBinder();
      },
      draw(key){ return drawFromPack(key || 'master:1').person; },
      dexOrder(mode, limit){
        const field = String(mode).split('-')[0];
        return sortBinderKeys(save.keys.slice(), mode).slice(0, limit || 10).map(key => {
          const meta = binderMeta(key);
          return {key, name: meta.name, value: binderSortValue(key, meta, field)};
        });
      },
      odds6(){
        const grades = PACK_GRADES;
        return Object.values(PACK_CONF).map(conf => {
          const ch = packOdds(conf) || [];
          const row = {};
          grades.forEach((g, i) => { row[g] = +(((ch[i] || 0) * 100).toFixed(4)); });
          return {pack: conf.name, kind: String(Object.keys(PACK_CONF).find(k => PACK_CONF[k] === conf)), type: conf.type || null, versions: pokemonPackPools.get(conf)?.length || 0, row};
        });
      },
      collect(key){ const who = loadPerson(key); collectCard(who, [], true); return {key, enh: save.enhancements}; },
      thumb(key){ return packThumb(key); },
      tierCount(key, n){
        const out = [0,0,0,0,0,0];
        for (let i = 0; i < (n || 1000); i++){ const p = drawFromPack(key).person; out[p.tier]++; }
        return out;
      },
      weights(key){ const c = packConfig(key); return c ? (c.weights ?? packOdds(c)).slice() : null; },
      odds(){ return Object.entries(PACK_CONF).map(([key, conf]) => ({key,name:conf.name,type:TYPE_CN[conf.type] || '',
        chances:listedPackOdds(conf), versions:pokemonPackPools.get(conf)?.length || 0,
        hasDiamond:packOdds(conf)[DIAMOND_TIER] > 0})); },
      pack(key){
        try {
          save.currentPack = key;
          save.packs = save.packs || {};
          save.packs[key] = (save.packs[key] || 1);
          if (typeof prepareNext === 'function') prepareNext();
          if (typeof pack3d !== 'undefined'){ pack3d.packKey = key; if (typeof paintPackTextures === 'function') paintPackTextures(); }
        } catch (e){ console.error(e); }
      },
      batch: batchOpen,
      autoFlip(){ return {on: autoFlipOn, due: Math.round(autoFlipDue), queue: revealQueue.length, can: canAdvanceResult(), tier: viewed ? viewed.tier : -1}; },
      setLevel(n){ try { save.level.lv = n; save.level.charge = 0; levelShown.lv = n; storeSave(); renderLevel(); } catch (e){} },
      drawAndShow(key){ const p = drawFromPack(key || 'master:1').person; renderPerson(p, 'binder'); return p; },
      open(){ try { progress = 1; if (typeof setTear === 'function') setTear(1); finishPack(); } catch (e){ console.error(e); } }
    };
  }
  setTimeout(() => {
    try { if (typeof packThumbs !== 'undefined' && packThumbs.clear) packThumbs.clear(); } catch (err){}
    try { if (typeof paintPackTextures === 'function') paintPackTextures(); } catch (err){}
    try { if (typeof renderMarket === 'function' && screen === 'market') renderMarket(); } catch (err){}
    try { if (typeof renderTray === 'function') renderTray(); } catch (err){}
    try { updateMarketDot(); } catch (err){}
    try { if (typeof renderMarket === 'function' && typeof screen !== 'undefined' && screen === 'market') renderMarket(); } catch (err){}
  }, 60);
 }catch(e){ console.error('[poke patch]', e); }
})();
