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
  const ROSTER = P.roster || {};
  const TYPE_CN = {normal:'一般',fire:'火',water:'水',electric:'电',grass:'草',ice:'冰',fighting:'格斗',poison:'毒',ground:'地面',flying:'飞行',psychic:'超能力',bug:'虫',rock:'岩石',ghost:'幽灵',dragon:'龙',dark:'恶',steel:'钢',fairy:'妖精'};
  const REGION = {kanto:'关都',"original-johto":'城都',hoenn:'丰缘',"original-sinnoh":'神奥',"extended-sinnoh":'神奥',"updated-johto":'城都',"original-unova":'合众',"updated-unova":'合众',kalos:'卡洛斯',"updated-hoenn":'丰缘',"original-alola":'阿罗拉',"updated-alola":'阿罗拉',galar:'伽勒尔',hisui:'洗翠',paldea:'帕底亚'};

  const MON_BY_ID = new Map(MON.map(m => [m[0], m]));
  const ROSTER_SET = {};
  for (const k in ROSTER) ROSTER_SET[k] = new Set(ROSTER[k]);
  const RARITY_BANDS = [300, 400, 525, 600];
  const tierOf = bst => bst < 300 ? 0 : bst < 400 ? 1 : bst < 525 ? 2 : bst < 600 ? 3 : 4;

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
  function natureText(nat){
    return nat.up < 0 ? '无修正' : `${STAT_CN[nat.up]} +10%　${STAT_CN[nat.down]} -10%`;
  }

  /* 每个版本、每个稀有度的真实池子 */
  const VPOOL = VERS.map(v => {
    const set = ROSTER_SET[v.dex] || new Set();
    const buckets = [[], [], [], [], []];
    for (const m of MON) if (set.has(m[0])) buckets[tierOf(m[4])].push(m[0]);
    return buckets;
  });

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
    love:    {top:'#f08ab0', bottom:'#f4f1ea', accent:'#ffffff', deco:'heart'}
  };
  /* 属性池：某版本里属于该属性的宝可梦 */
  const TYPE_POOL = VERS.map(v => {
    const set = ROSTER_SET[v.dex] || new Set();
    const byType = {};
    for (const m of MON){
      if (!set.has(m[0])) continue;
      for (const t of m[2]) (byType[t] || (byType[t] = [])).push(m[0]);
    }
    return byType;
  });
  /* 每版本 × 属性 × 稀有度的细分池子 */
  const TPOOL_T = VERS.map((v, vi) => {
    const out = {};
    for (const t in TYPE_POOL[vi]){
      const buckets = [[], [], [], [], []];
      for (const id of TYPE_POOL[vi][t]){
        const m = MON_BY_ID.get(id);
        if (m) buckets[tierOf(m[4])].push(id);
      }
      out[t] = buckets;
    }
    return out;
  });
  /* 属性球的稀有度构成 = 该属性池的真实分布（也直接用于包面标记） */
  for (const key in PACK_CONF){
    const conf = PACK_CONF[key];
    if (!conf.type) continue;
    const counts = [0, 0, 0, 0, 0];
    for (const byType of TYPE_POOL){
      const arr = byType[conf.type] || [];
      for (const id of arr){
        const m = MON_BY_ID.get(id);
        if (m) counts[tierOf(m[4])]++;
      }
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
    let best = 0;
    for (let i = 1; i < 5; i++) if (conf.weights[i] > conf.weights[best]) best = i;
    conf.labels = counts.map((c, i) => c > 0 ? ['N','R','SR','SSR','UR'][i] : null).filter(Boolean);
    conf.mark = `${TYPE_CN[conf.type]}属性 · ${['N','R','SR','SSR','UR'][best]} ${Math.round(conf.weights[best])}%`;
  }
  for (const key in PACK_CONF){
    const conf = PACK_CONF[key];
    const prev = PACK_KINDS[key] || {};
    PACK_KINDS[key] = Object.assign({}, prev, {
      name: conf.name, weights: conf.weights.slice(), groups: null,
      filter: null, lon: null, sky: null, shelf: null, famous: false, ball: conf.ball
    });
  }

  function pickTier(weights, vi){
    const pool = VPOOL[vi];
    let sum = 0;
    for (let t = 0; t < 5; t++) if (pool[t].length) sum += weights[t] || 0;
    if (!sum) return -1;
    let x = Math.random() * sum, acc = 0;
    for (let t = 0; t < 5; t++){
      if (!pool[t].length) continue;
      acc += weights[t] || 0;
      if (x <= acc) return t;
    }
    for (let t = 4; t >= 0; t--) if (pool[t].length) return t;
    return -1;
  }

  function monCard(id, vi, natIdx, level){
    const m = MON_BY_ID.get(id) || MON[0];
    const ver = VERS[vi] || VERS[0];
    const nat = natIdx == null ? natureOf(m[0], vi) : natureAt(natIdx);
    const code = vi * NAT_COUNT + nat.idx;
    const enhancement = enhancementLevel(level ?? save.enhancements[m[0] + ':' + code]);
    const stats = natureStats(m[3], nat).map(score => score + enhancement);
    const attributes = stats.map((score, i) => ({
      name: STAT_CN[i], score, base: m[3][i],
      rank: Math.round(score * 37), scoreRank: Math.round(score * 37),
      tier: score >= 120 ? 2 : score >= 90 ? 1 : 0,
      up: nat.up === i, down: nat.down === i
    }));
    return {
      id: m[0], name: m[1], female: false,
      birth: ver.year, month: 0, birthMonth: 0, year: ver.year,
      age: code, life: 720, remaining: Math.max(0, 720 - m[4]), maxAge: 720, bst: m[4],
      nation: '第' + m[5] + '世代', place: REGION[ver.dex] || '未知', era: ver.name, role: '',
      wish: null, wishKind: null, wishId: 0,
      attributes, tags: [], x: 0, score: m[4], tier: tierOf(m[4]),
      art: 'modern', profile: 'pokemon', historical: null,
      __mon: { id: m[0], name: m[1], types: m[2], base: m[3], stats, bst: m[4], gen: m[5],
               flag: m[6], ver, vi, nat: nat.idx, nature: nat.name, up: nat.up, down: nat.down, enhancement }
    };
  }

  /* ---------- 卡图 ---------- */
  const artCache = new Map();
  const versionArt = Object.fromEntries(
    Object.entries(P.art || {}).map(([set, ids]) => [set, new Set(ids)])
  );
  function artPath(mon){
    const set = mon.ver?.set;
    const folder = versionArt[set]?.has(mon.id) ? set : 'default';
    return `art/${folder}/${mon.id}.webp`;
  }
  function loadArt(mon, cb){
    const src = artPath(mon), fb = `art/default/${mon.id}.webp`;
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

  /* ---------- 抽卡 ---------- */
  const _drawFromPack = drawFromPack;
  drawFromPack = function(key, state, lv){
    try {
      const k = String(key).split(':')[0];
      const conf = PACK_CONF[k] || PACK_CONF.base;
      if (conf.type){
        let vi = Math.floor(Math.random() * VERS.length);
        for (let n = 0; n < 20 && !(TYPE_POOL[vi][conf.type] || []).length; n++) vi = Math.floor(Math.random() * VERS.length);
        if (!(TYPE_POOL[vi][conf.type] || []).length){
          vi = TYPE_POOL.findIndex(t => (t[conf.type] || []).length);
          if (vi < 0) vi = 0;
        }
        const buckets = (TPOOL_T[vi] || {})[conf.type] || [[], [], [], [], []];
        const w = conf.weights.slice();
        let lost = 0;
        for (let i = 0; i < 5; i++) if (!buckets[i].length){ lost += w[i] || 0; w[i] = 0; }
        if (lost > 0){
          const sink = buckets[2].length ? 2 : buckets[1].length ? 1 : buckets[0].length ? 0 : 3;
          w[sink] += lost;
        }
        let sum = w.reduce((a, b) => a + b, 0);
        let tier = -1;
        if (sum > 0){
          let x = Math.random() * sum, acc = 0;
          for (let i = 0; i < 5; i++){
            if (!buckets[i].length) continue;
            acc += w[i] || 0;
            if (x <= acc){ tier = i; break; }
          }
        }
        if (tier < 0){
          for (let i = 4; i >= 0; i--) if (buckets[i].length){ tier = i; break; }
        }
        if (tier < 0) tier = 0;
        // 再加一道压制：SSR/UR 有 30% 概率落到 SR，进一步压低头部
        if (tier >= 3 && Math.random() < .3) tier = 2;
        const pool = buckets[tier].length ? buckets[tier] : TYPE_POOL[vi][conf.type];
        const id = pool[Math.floor(Math.random() * pool.length)];
        return { person: monCard(id, vi, Math.floor(Math.random() * NAT_COUNT)), queue: [] };
      }
      let vi = Math.floor(Math.random() * VERS.length);
      let t = pickTier(conf.weights, vi);
      if (t < 0){ vi = 0; t = 0; }
      const pool = VPOOL[vi][t];
      const id = pool[Math.floor(Math.random() * pool.length)];
      return { person: monCard(id, vi, Math.floor(Math.random() * NAT_COUNT)), queue: [] };
    } catch (err){ return _drawFromPack(key, state, lv); }
  };
  drawPerson = function(){ return monCard(MON[Math.floor(Math.random() * MON.length)], Math.floor(Math.random() * VERS.length), Math.floor(Math.random() * NAT_COUNT)); };
  function pokemonFromKey(key, level){
    const parts = String(key).split(':');
    const id = Number(parts[0]), code = Number(parts[1]);
    if (!isFinite(id)) return monCard(MON[0][0], 0, 0, level);
    const vi = Math.floor((isFinite(code) ? code : 0) / NAT_COUNT);
    const nat = (isFinite(code) ? code : 0) % NAT_COUNT;
    return monCard(id, Math.max(0, Math.min(VERS.length - 1, vi)), nat, level);
  }
  loadPerson = key => pokemonFromKey(key);

  /* 强化规则：抽到「同版本 + 同一种宝可梦」的重复卡时，从已有的同款里随机挑一张 +1
     （性格不同也算同款；例如已有 5 只「红版超梦」，再抽到红版超梦就随机强化其中一只） */
  const splitKey = key => {
    const [id, code] = String(key).split(':').map(Number);
    return {id: id || 0, vi: Math.floor((code || 0) / NAT_COUNT)};
  };
  const collectOriginal = collectCard;
  collectCard = function(who, queue, received){
    const key = personKey(who);
    const mine = splitKey(key);
    // 抽之前就持有的「同版本 + 同一种宝可梦」（性格不同也算同款）
    const pool = save.keys.filter(k => {
      const p = splitKey(k);
      return p.id === mine.id && p.vi === mine.vi;
    });
    const first = collectOriginal(who, queue);
    if (!received || !who.__mon || !pool.length) return first;
    const target = pool[Math.floor(Math.random() * pool.length)];
    const nextLevel = Math.min(MAX_ENHANCEMENT, enhancementLevel(save.enhancements[target]) + 1);
    save.enhancements[target] = nextLevel;
    if (target === key){
      const upgraded = pokemonFromKey(key, nextLevel);
      who.attributes = upgraded.attributes;
      who.__mon = upgraded.__mon;
    } else {
      try {
        const p = loadPerson(target);
        pokeToast(`强化 +${nextLevel}：${p.name}（${p.__mon.nature}）`);
      } catch (e){}
    }
    return first;
  };

  /* 人物专属的“戏剧/命运”事件不再触发（那套依赖历史人物数据） */
  advanceDrama = function(state){ return {left: state.left, targets: state.targets, queue: state.queue}; };

  /* 迁移旧货架，保留同一轮已生成的奖励及领取状态。 */
  const shelfPackSet = new Set(pokemonShelfPacks);
  const readMarket = marketState;
  marketState = function(now){
    const state = readMarket(now);
    const packType = key => String(key).split(':')[0];
    const validOffer = key => key === MARKET_FREE || shelfPackSet.has(packType(key));
    if (state.offers.every(validOffer)) return state;
    const used = new Set(state.offers.map(packType));
    const pool = pokemonShelfPacks.filter(key => !used.has(key));
    state.offers = state.offers.map(key => validOffer(key) ? key : takeShelfPack(pool));
    storeSave();
    return state;
  };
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
  const _renderMarket = renderMarket;
  renderMarket = function(){
    const out = _renderMarket.apply(this, arguments);
    try { paintClaimBar(); } catch (e){}
    return out;
  };
  try {
    const st = document.createElement('style');
    st.textContent = `
      #freeTimer{display:flex;flex-direction:column;gap:4px}
      #freeTimer .pk-claim-bar{display:block;height:4px;border-radius:3px;background:#ffffff26;position:relative;overflow:hidden}
      #freeTimer .pk-claim-bar:after{content:"";position:absolute;left:0;top:0;bottom:0;width:calc(var(--p,0) * 100%);
        border-radius:3px;background:linear-gradient(90deg,#f0b83c,#ffe9a6);transition:width .3s}
    `;
    document.head.appendChild(st);
  } catch (e){}
  // 原版把「等级门槛」写回 goldClaimLevel，这里换成经验进度字段
  const _claimGoldPack = claimGoldPack;
  claimGoldPack = function(button, state){
    const keep = state.goldClaimLevel;
    _claimGoldPack(button, state);
    state.goldClaimExp = Number.isFinite(state.goldClaimLevel) ? state.goldClaimLevel : claimExp(state) + CLAIM_EXP;
    state.goldClaimLevel = keep;
    storeSave();
    try { paintClaimBar(state); } catch (e){}   // 原版用的是等级文案，这里改成经验进度
  };

  /* ---------- 卡面文字：把人物档案换成宝可梦资料 ---------- */
  const _renderPerson = renderPerson;
  renderPerson = function(p, source, animate){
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
    if (!p || !p.__mon) return;
    const mon = p.__mon, card = byId('personCard');
    if (!card) return;
    addEnhancementBadge(byId('personName'), mon.enhancement);
    const serial = card.querySelector('.serial');
    if (serial) serial.textContent = `NO. ${String(mon.id).padStart(4, '0')} · ${mon.ver.name}`;
    const origin = card.querySelector('.origin');
    if (origin) origin.innerHTML = `第${mon.gen}世代 · ${REGION[mon.ver.dex] || ''}图鉴<br>${mon.ver.name} · ${mon.ver.year} 年`;
    const life = card.querySelector('dl.life');
    if (life) life.innerHTML = `
      <div><dt>种族值</dt><dd><strong>${mon.bst}</strong></dd></div>
      <div><dt>属性</dt><dd>${mon.types.map(t => TYPE_CN[t] || t).join(' / ')}</dd></div>
      <div><dt>版本</dt><dd>${mon.ver.name}</dd></div>`;
    const line = card.querySelector('.life-line');
    if (line){
      // 这条进度条原来是“已度过的寿命”，现在种族值已经有两个位置显示，直接让给性格条
      line.style.display = 'none';
    }
    const wish = card.querySelector('.wish');
    if (wish) wish.remove();
    const heading = card.querySelector('.tags-heading strong');
    if (heading) heading.textContent = '属性';
    const row = card.querySelector('.tag-row') || card.querySelector('.no-rare');
    if (row){
      const chips = mon.types.map(t => `<span class="tp-chip" style="--tc:${TYPE_COLOR[t] || '#999'}">${TYPE_CN[t] || t}</span>`).join('')
        + (mon.flag === 'L' ? '<span class="tp-chip tp-legend">传说</span>' : mon.flag === 'M' ? '<span class="tp-chip tp-legend">幻之宝可梦</span>' : '');
      row.outerHTML = `<div class="tag-row">${chips}</div>`;
    }
    const score = card.querySelector('.card-score');
    if (score) score.textContent = mon.bst;
    /* 性格条 + 雷达图上的增减箭头 */
    const radar = card.querySelector('.attributes');
    if (radar){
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
  const TYPE_COLOR = {normal:'#a8a878',fire:'#f08030',water:'#6890f0',electric:'#f8d030',grass:'#78c850',ice:'#98d8d8',fighting:'#c03028',poison:'#a040a0',ground:'#e0c068',flying:'#a890f0',psychic:'#f85888',bug:'#a8b820',rock:'#b8a038',ghost:'#705898',dragon:'#7038f8',dark:'#705848',steel:'#b8b8d0',fairy:'#ee99ac'};

  /* ---------- 点雷达图看单项：换成宝可梦口径（种族值 / 实际能力 / 全图鉴排名） ---------- */
  const STAT_ORDER = STAT_CN.map((_, i) => MON.map(m => m[3][i]).sort((a, b) => b - a));
  function statRank(i, base){ return 1 + STAT_ORDER[i].filter(v => v > base).length; }
  const _attributeDetails = attributeDetails;
  attributeDetails = function(index){
    const p = viewed, mon = p && p.__mon;
    if (!mon || !p.attributes || !p.attributes[index]) return _attributeDetails(index);
    const item = p.attributes[index], base = mon.base[index], actual = item.score;
    const why = mon.up === index ? `性格「${mon.nature}」+10%`
      : mon.down === index ? `性格「${mon.nature}」-10%`
      : (index === 0 ? 'HP 不受性格影响' : '性格无影响');
    openDialog(item.name,
      `<p><b>种族值</b>　${base}　<span style="opacity:.62">（${mon.name} · ${mon.ver.name}）</span></p>` +
      `<p><b>实际能力</b>　${actual}　<span style="opacity:.62">${why} · 强化 +${mon.enhancement}</span></p>` +
      `<p><b>全图鉴排名</b>　第 ${statRank(index, base)} 名 / ${MON.length} 种</p>` +
      `<p style="opacity:.72">性格只改能力值，不改种族值；一只宝可梦只会有一项 +10%、一项 -10%，五项性格无任何修正。</p>`);
  };

  /* 供战斗模块复用同一套性格/能力值 */
  window.__pokeMon = {
    STAT_CN, NATURES, natureOf, natureStats, natureText, statRank, artPath,
    info: (key, level) => pokemonFromKey(key, level).__mon
  };

  /* ---------- 图鉴：按编号查找 + 排序 ---------- */
  let dexNum = '';
  const BINDER_SORTS = [
    ['dex', '编号（默认）'],
    ['tier-desc', '等级 高→低'],
    ['tier-asc', '等级 低→高'],
    ['bst-desc', '种族值 高→低'],
    ['bst-asc', '种族值 低→高']
  ];
  const SORT_TIP = {
    dex: '',
    'tier-desc': '按等级：UR → N，同档按编号',
    'tier-asc': '按等级：N → UR，同档按编号',
    'bst-desc': '按种族值：从高到低',
    'bst-asc': '按种族值：从低到高'
  };
  let binderSort = 'dex';
  try {
    const savedSort = localStorage.getItem('poke-binder-sort');
    if (BINDER_SORTS.some(([id]) => id === savedSort)) binderSort = savedSort;
  } catch (e){}

  /* 卡键 → 排序元数据（不经过 loadPerson，一千张也不会卡） */
  const SORT_META = new Map();
  function sortMeta(key){
    let m = SORT_META.get(key);
    if (m) return m;
    const [id, code] = String(key).split(':').map(Number);
    const mon = MON_BY_ID.get(id);
    const bst = mon ? mon[4] : 0;
    m = {id: id || 0, code: code || 0, bst, tier: mon ? tierOf(bst) : 0};
    SORT_META.set(key, m);
    return m;
  }
  function sortBinderKeys(keys, mode){
    const asc = mode.endsWith('asc');
    const byTier = mode.startsWith('tier');
    return keys.slice().sort((a, b) => {
      const ma = sortMeta(a), mb = sortMeta(b);
      if (byTier){
        const t = (ma.tier - mb.tier) * (asc ? 1 : -1);
        if (t) return t;
        return ma.id - mb.id || ma.code - mb.code;     // 同档按编号
      }
      const d = (ma.bst - mb.bst) * (asc ? 1 : -1);
      return d || ma.id - mb.id || ma.code - mb.code;
    });
  }
  function installDexSearch(){
    const view = byId('binderView');
    if (!view || view.querySelector('#poDexSearch')) return;
    const host = byId('tierFilter');
    if (!host) return;
    const box = document.createElement('div');
    box.className = 'po-dex-search notr';
    box.innerHTML = `<input id="poDexSearch" type="search" inputmode="numeric" autocomplete="off" placeholder="按编号查找，例如 6 / 150" maxlength="4"><button type="button" id="poDexClear">清除</button>`;
    const tools = document.createElement('label');
    tools.className = 'po-dex-sort notr';
    tools.innerHTML = `<span>排序</span><select id="poDexSort" aria-label="图鉴排序方式">${
      BINDER_SORTS.map(([id, label]) => `<option value="${id}">${label}</option>`).join('')
    }</select>`;
    host.insertAdjacentElement('afterend', box);
    box.insertAdjacentElement('afterend', tools);
    const input = box.querySelector('#poDexSearch');
    input.addEventListener('input', () => {
      dexNum = input.value.replace(/\D/g, '').slice(0, 4);
      try { binderPage = 0; } catch (e){}
      renderBinder();
    });
    box.querySelector('#poDexClear').addEventListener('click', () => {
      input.value = ''; dexNum = '';
      try { binderPage = 0; } catch (e){}
      renderBinder();
    });
    const select = tools.querySelector('#poDexSort');
    select.value = binderSort;
    select.addEventListener('change', () => {
      binderSort = BINDER_SORTS.some(([id]) => id === select.value) ? select.value : 'dex';
      try { localStorage.setItem('poke-binder-sort', binderSort); } catch (e){}
      try { binderPage = 0; } catch (e){}
      renderBinder();
      const vp = document.querySelector('#frame>main');
      if (vp) vp.scrollTop = 0;
    });
  }

  const _renderBinder = renderBinder;
  renderBinder = function(){
    try { installDexSearch(); } catch (e){}
    const kept = save.keys;
    let keys = kept;
    if (dexNum) keys = keys.filter(k => String(k).split(':')[0] === String(Number(dexNum)));
    // 原版是「取最后一页再倒序」，所以排序结果整体倒过来放，第 1 页才是排序后的第一格
    if (binderSort !== 'dex') keys = sortBinderKeys(keys, binderSort).reverse();
    if (keys === kept){ _renderBinder(); _renderBinderDecorate(); return; }
    const shownCount = keys.length;
    save.keys = keys;
    try { _renderBinder(); } finally { save.keys = kept; }
    _renderBinderDecorate();
    try { updateBinderCount(); } catch (e){}
    const cnt = byId('binderCount');
    if (cnt){
      const bits = [];
      if (dexNum) bits.push(`筛选 No.${String(Number(dexNum)).padStart(4, '0')}：${shownCount} 张`);
      if (SORT_TIP[binderSort]) bits.push(SORT_TIP[binderSort]);
      if (bits.length) cnt.textContent += '　' + bits.join('　');
    }
    const list = byId('binderList');
    if (list && !list.querySelector('.binder-card')){
      list.innerHTML = `<p class="empty">${dexNum
        ? `还没有 No.${String(Number(dexNum)).padStart(4, '0')} 的卡`
        : '这里还没有卡'}</p>`;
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
        if (!p.__mon) return;
        addEnhancementBadge(cell.querySelector('.binder-meta strong'), p.__mon.enhancement);
        small.textContent = `种族值 ${p.__mon.bst} · ${p.__mon.nature}`;
        cell.title = `${p.__mon.name} · ${p.__mon.ver.name} · 性格${p.__mon.nature}（${natureText(p.__mon)}）`;
        const ser = cell.querySelector('.serial');
        if (ser) ser.textContent = `NO. ${String(p.__mon.id).padStart(4, '0')} · ${p.__mon.ver.name}`;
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
    const title = conf.name;
    const n = [...title].length;
    const size = n <= 4 ? 14 : n <= 5 ? 12 : n <= 6 ? 10.6 : 9.4;
    ctx.textAlign = 'center';
    ctx.font = `800 ${size}px Archive,"PingFang SC","Microsoft YaHei",sans-serif`;
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillText(title, 52, plateY + 16.4);
    ctx.fillStyle = '#fff'; ctx.fillText(title, 52, plateY + 15.6);
    // 池子标记（小尺寸缩略图不画，避免糊成一团）
    if (canvas.width < 260){ ctx.textAlign = 'left'; return; }
    const pool = conf.weights.map((w, i) => w ? ['N', 'R', 'SR', 'SSR', 'UR'][i] : null).filter(Boolean);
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
  function drawBall(ctx, cx, cy, r, kind){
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
    /* 图鉴 · 按编号查找 + 排序 */
    .po-dex-search{display:flex;gap:8px;margin:10px 0 0}
    .po-dex-search input{flex:1;min-width:0;height:38px;border-radius:10px;border:1px solid #221b2524;background:#fffdf8;
      padding:0 12px;font:600 12.5px var(--sans);color:#221b25;letter-spacing:.04em;box-sizing:border-box}
    .po-dex-search input::placeholder{color:#9b95ab;font-weight:500;letter-spacing:.02em}
    .po-dex-search button{height:38px;padding:0 14px;border-radius:10px;border:1px solid #221b2524;background:#ffffffb0;
      font:800 11.5px var(--sans);color:#5c5566;flex:none}
    .po-dex-sort{display:flex;align-items:center;gap:8px;margin:8px 0 0}
    .po-dex-sort span{font:800 11px var(--sans);letter-spacing:.16em;color:#8d8499;flex:none}
    .po-dex-sort select{flex:1;min-width:0;height:36px;border-radius:10px;border:1px solid #221b2524;background:#fffdf8;
      padding:0 10px;font:700 12.5px var(--sans);color:#221b25;letter-spacing:.04em;box-sizing:border-box;
      -webkit-appearance:none;appearance:none;
      background-image:linear-gradient(45deg,transparent 50%,#6b6376 50%),linear-gradient(135deg,#6b6376 50%,transparent 50%);
      background-position:calc(100% - 16px) 15px,calc(100% - 11px) 15px;background-size:5px 5px,5px 5px;background-repeat:no-repeat}`;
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

  /* ---------- 语言：只保留 简体 / 繁体 / English，检测到其它语言一律回落中文 ---------- */
  const PK_LANGS = new Set(['zh', 'zh-Hant', 'en']);
  const _setLang = setLang;
  setLang = function(code, save){
    return _setLang(PK_LANGS.has(code) ? code : 'zh', save);
  };

  /* ---------- 等级：累计经验制 + 压缩到 150 级 + 长条进度 ---------- */
  const LV_MAX = 150;              // 压缩后的等级上限
  const EX_CAP = 10780;            // 满级所需累计经验（旧 999 级约 9980，留 8% 余量）
  const EX_POW = 0.6;              // 压缩指数：越大越"保低段"
  const LEVEL_STEP_EXP = 10;       // 每 10 点经验 1 个宝箱（与改造前频率一致）
  // 第 L 级从「round 结果正好等于 L」的第一点经验开始（用 L-0.5 对齐，避免四舍五入错位）
  const expForLv = L => L <= 1 ? 0
    : Math.ceil(EX_CAP * Math.pow(Math.min(LV_MAX, L - 0.5) / LV_MAX, 1 / EX_POW));
  const lvForExp = E => Math.max(1, Math.min(LV_MAX, Math.round(LV_MAX * Math.pow(Math.max(0, E) / EX_CAP, EX_POW))));

  function levelState(){
    if (!save.level) save.level = {lv: 1, charge: 0, tints: []};
    const L = save.level;
    if (!Number.isFinite(L.expTotal)) L.expTotal = Math.max(0, ((L.lv || 1) - 1) * 10 + (L.charge || 0));
    if (!Number.isFinite(L.chestsGiven)) L.chestsGiven = Math.floor(L.expTotal / LEVEL_STEP_EXP);
    return L;
  }
  function levelProgress(){
    const L = levelState();
    const lv = Math.max(1, Math.min(LV_MAX, L.lv || 1));
    const lo = expForLv(lv), hi = expForLv(Math.min(LV_MAX, lv + 1));
    const need = Math.max(1, hi - lo);
    const cur = Math.max(0, Math.min(need, L.expTotal - lo));
    return {lv, lo, hi, need, cur, ratio: lv >= LV_MAX ? 1 : Math.max(0, Math.min(1, cur / need)), capped: lv >= LV_MAX};
  }
  function shareBar(){
    let el = levelBar.querySelector('.pk-share');
    if (!el){
      el = document.createElement('i');
      el.className = 'pk-share';
      levelBar.appendChild(el);
    }
    return el;
  }
  function paintLevelLabel(){
    const p = levelProgress();
    const tail = p.capped ? '已满级' : `${p.cur} / ${p.need}`;
    levelNum.innerHTML = `${p.lv} 级<small class="pk-exp-num">${tail}</small>`;
    try { shareBar().style.setProperty('--p', (p.ratio * 100).toFixed(2) + '%'); } catch (e){}
    levelBar.title = p.capped ? '已满级' : `经验 ${p.cur} / ${p.need}（下一级）`;
  }
  function syncLevel(tier){
    const L = levelState();
    const before = L.lv || 1;
    L.lv = lvForExp(L.expTotal);                       // 压缩后的等级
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
  addCharge = function(tiers){                    // 关掉原有的逐格气泡动画，直接结算 + 刷新长条
    for (const tier of tiers) gainExp(tier);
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
      .level-bar>.pk-share{opacity:1!important;width:var(--p,0%);background:linear-gradient(90deg,#3fa86a,#8fe07a 60%,#ffe9a6);
        border-radius:6px;transition:width .45s cubic-bezier(.3,.9,.3,1);box-shadow:0 0 8px #8fe07a55}
      .level-num{line-height:1.05}
      .level-num .pk-exp-num{display:block;font-size:9px;font-weight:650;letter-spacing:.02em;opacity:.62;
        font-variant-numeric:tabular-nums;transform:translateY(1px)}
    `;
    document.head.appendChild(st);
  } catch (e){}
  try { syncLevel(); storeSave(); } catch (e){}   // 旧档迁移（999 级 → 压缩后的等级）并立刻重绘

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
      t.style.cssText = 'position:fixed;left:50%;bottom:104px;transform:translate(-50%,8px);z-index:60;padding:9px 16px;border-radius:12px;background:#16151feb;border:1px solid #ffffff24;color:#f2eadb;font:600 12px/1.4 "PingFang SC",system-ui,sans-serif;letter-spacing:.04em;opacity:0;transition:.22s;pointer-events:none;white-space:nowrap;box-shadow:0 10px 24px -12px #000';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    requestAnimationFrame(() => { t.style.opacity = '1'; t.style.transform = 'translate(-50%,0)'; });
    clearTimeout(t._timer);
    t._timer = setTimeout(() => { t.style.opacity = '0'; t.style.transform = 'translate(-50%,8px)'; }, 1900);
  }
  const BATCH_MIN_PACKS = 5;
  const pokemonPackType = key => PACK_CONF[key.split(':')[0]]?.name;
  function batchOpen(){
    if (opening || swapping || chestBusy || dialog.open || screen !== 'home' || !hasPack()) return false;
    const current = save.currentPack;
    const type = pokemonPackType(current);
    if (!type) return false;
    const packs = Object.entries(save.packs).filter(([key, count]) => count > 0 && pokemonPackType(key) === type);
    const count = packs.reduce((sum, [, stock]) => sum + stock, 0);
    if (count < BATCH_MIN_PACKS){ pokeToast('同类型至少有 5 包才能批量开'); return false; }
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
    const wrap = byId('packWrap') || byId('pouch');
    if (!wrap) return;
    let timer = 0, sx = 0, sy = 0;
    const clear = () => { clearTimeout(timer); timer = 0; };
    wrap.addEventListener('pointerdown', ev => {
      if (opening || swapping || chestBusy || dialog.open || screen !== 'home' || !ev.isPrimary || ev.button !== 0) return;
      const current = save.currentPack;
      if (!hasPack() || !pokemonPackType(current)) return;
      sx = ev.clientX; sy = ev.clientY;
      clear();
      timer = setTimeout(() => {
        timer = 0;
        if (opening || swapping || chestBusy || dialog.open || current !== save.currentPack) return;
        recoverPackInput();
        clickBlocked = true;
        if (batchOpen()) navigator.vibrate?.(12);
      }, 520);
    }, true);
    wrap.addEventListener('pointermove', ev => {
      if (timer && (Math.abs(ev.clientX - sx) > 10 || Math.abs(ev.clientY - sy) > 10)) clear();
    }, true);
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => wrap.addEventListener(t, clear, true));
    wrap.addEventListener('contextmenu', ev => ev.preventDefault());
    try {
      const home = byId('homeView'), stageBox = home && home.querySelector('.stage');
      if (stageBox && !byId('batchHint')){
        const hint = document.createElement('p');
        hint.id = 'batchHint';
        hint.textContent = '同类型满 5 包，长按全部开启';
        hint.style.cssText = 'margin:0 0 6px;text-align:center;font-size:10px;letter-spacing:.16em;color:#8d8499;opacity:.9';
        stageBox.insertAdjacentElement('afterend', hint);
      }
    } catch (e){}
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
    const s = {tiers:[0,0,0,0,0], species:new Set(), versions:new Set(), gens:new Set(), types:new Set(),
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
        save.keys = save.keys.map(k => {
          const [i, a] = String(k).split(':').map(Number);
          if (!(i >= 1 && i <= 1025) || !isFinite(a)) return k;
          if (a < VERS.length) return i + ':' + (a * NAT_COUNT + hashStr(i + '@' + a) % NAT_COUNT);
          return k;
        });
        try { localStorage.setItem('poke-key-v2', '1'); } catch (e){}
      }
      save.keys = save.keys.filter(k => {
        const [i, a] = String(k).split(':').map(Number);
        return i >= 1 && i <= 1025 && a >= 0 && Math.floor(a / NAT_COUNT) < VERS.length;
      });
    }
    if (pending && !pending.__mon){ pending = null; }
    if (save && save.pending && (!pending)) save.pending = null;
    if (typeof prepareNext === 'function' && !opening) prepareNext();
  } catch (err){}

  /* ---------- 每日礼物：右下角，2 级后每天可领 1 次（3 个高级球卡包） ---------- */
  const GIFT_KEY = 'poke-daily-gift-v1';
  const GIFT_PACK = 'ultra:1', GIFT_NUM = 3, GIFT_MIN_LEVEL = 2;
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
      btn.className = 'po-gift notr';
      btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11.2h16V20a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M3 7.6h18v3.6H3z"/><path d="M12 7.6V21"/><path d="M12 7.6S10.7 3 8.4 3a2.3 2.3 0 0 0 0 4.6z"/><path d="M12 7.6S13.3 3 15.6 3a2.3 2.3 0 0 1 0 4.6z"/></svg><span class="pg-txt"><b class="pg-main">每日礼物</b><i class="pg-sub">高级球 ×3</i></span><span class="pg-dot" aria-hidden="true"></span>`;
      btn.addEventListener('click', claimGift);
      // 底栏右下角那一格（.home-foot 的第 3 列本来就是空的），不会压到卡包栏
      const foot = document.querySelector('#sharedDock .home-foot');
      (foot || document.body).appendChild(btn);
    }
    giftRefresh();
  }
  try {
    const st = document.createElement('style');
    st.textContent = `
      .po-gift{grid-column:3;grid-row:1;justify-self:end;position:relative;
        display:none;align-items:center;gap:6px;height:30px;padding:0 11px 0 7px;box-sizing:border-box;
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
      /* 批量自动翻卡时，卡面入场动画压到 0.34s，跟着自动节奏走 */
      /* SSR / UR 的入场与庆祝动画保持原速，不做加速 */
      @keyframes pg-pop{0%{transform:scale(1)}38%{transform:scale(1.14)}100%{transform:scale(1)}}
    `;
    document.head.appendChild(st);
  } catch (e){}
  try { installGift(); } catch (e){}
  try {
    const _show = show;
    show = function(target){ _show(target); try { giftRefresh(); } catch (e){} };
  } catch (e){}
  try {  // 升级时（2 级解锁）立刻重新判断要不要显示礼物按钮
    const _renderLevel = renderLevel;
    renderLevel = function(){ const out = _renderLevel.apply(this, arguments); try { giftRefresh(); } catch (e){} return out; };
  } catch (e){}

  /* ---------- 左下角「关于」：换成固定的开源 / 免责声明 ---------- */
  const REPO_URL = 'https://github.com/DtTiger/Pokecard';
  const DISCLAIMER_HTML = `<div class="po-dc notr">
    <p>本游戏是<b>开源的、非官方</b>的宝可梦主题卡牌收集网页版，仅用于编程学习与技术演示，<b>完全免费、不含任何商业行为</b>。</p>
    <ul>
      <li>与任天堂、GAME FREAK、The Pokémon Company 及其关联公司<b>没有任何隶属或合作关系</b>，未获其授权、赞助或背书。</li>
      <li>宝可梦的名称、形象、精灵图、商标及其它一切相关权利，均归原权利人所有；本项目不主张任何相关权利。</li>
      <li>卡面数值与图鉴资料整理自 PokeAPI 等公开数据源，精灵图取自 PokeAPI/sprites（含 Pokémon HOME 模型），仅供学习交流，<b>请勿用于商业用途</b>。</li>
      <li>游戏存档（卡牌、训练家名称、等级等）只保存在你本机的浏览器里，不会上传；实时对战仅同步阵容与比分。</li>
      <li>若权利人认为本项目的任何内容侵犯了其权益，请通过下方仓库地址联系，我们将立即删除相关内容。</li>
    </ul>
    <p class="po-dc-src">源代码以开源方式发布，欢迎学习与二次开发：<br>
      <a href="${REPO_URL}" target="_blank" rel="noopener noreferrer">${REPO_URL.replace('https://', '')}</a></p>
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
      collect(key){ const who = loadPerson(key); collectCard(who, [], true); return {key, enh: save.enhancements}; },
      thumb(key){ return packThumb(key); },
      tierCount(key, n){
        const out = [0,0,0,0,0];
        for (let i = 0; i < (n || 1000); i++){ const p = drawFromPack(key).person; out[p.tier]++; }
        return out;
      },
      weights(key){ const c = PACK_CONF[String(key).split(':')[0]]; return c ? c.weights.slice() : null; },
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
      drawAndShow(key){ const p = drawFromPack(key || 'master:1').person; this.card(p.id, p.__mon.vi, p.__mon.nat); return p; },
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
