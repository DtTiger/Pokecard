const PACK_CONF = {
  base:      {name:'精灵球', ball:'poke',   weights:[1000,500,100,10,1], labels:['N','R','SR','SSR','UR']},
  poke:      {name:'精灵球', ball:'poke',   weights:[1000,500,100,10,1], labels:['N','R','SR','SSR','UR']},
  great:     {name:'超级球', ball:'great',  weights:[0,83,15.5,1.3,0.2], labels:['R','SR']},
  ultra:     {name:'高级球', ball:'ultra',  weights:[0,0,89,10,1], labels:['SR','SSR']},
  beast:     {name:'究极球', ball:'beast',  weights:[0,0,0,95.5,4.5], labels:['SSR','UR']},
  master:    {name:'大师球', ball:'master', weights:[0,0,0,0,100], labels:['UR']},
  gold:      {name:'黄金大师球', ball:'master', weights:[0,0,0,0,100], labels:['UR']},
  goldFamous:{name:'黄金大师球', ball:'master', weights:[0,0,0,0,100], labels:['UR']},
  repeat:  {name:'重复球', ball:'repeat',  type:'normal'},
  lure:    {name:'诱饵球', ball:'lure',    type:'fire'},
  dive:    {name:'潜水球', ball:'dive',    type:'water'},
  fast:    {name:'速度球', ball:'fast',    type:'electric'},
  friend:  {name:'友友球', ball:'friend',  type:'grass'},
  premier: {name:'纪念球', ball:'premier', type:'ice'},
  level:   {name:'等级球', ball:'level',   type:'fighting'},
  heal:    {name:'治愈球', ball:'heal',    type:'poison'},
  safari:  {name:'狩猎球', ball:'safari',  type:'ground'},
  quick:   {name:'快速球', ball:'quick',   type:'flying'},
  dream:   {name:'梦境球', ball:'dream',   type:'psychic'},
  nest:    {name:'巢穴球', ball:'nest',    type:'bug'},
  timer:   {name:'计时球', ball:'timer',   type:'rock'},
  dusk:    {name:'黑暗球', ball:'dusk',    type:'ghost'},
  luxury:  {name:'豪华球', ball:'luxury',  type:'dragon'},
  moon:    {name:'月亮球', ball:'moon',    type:'dark'},
  heavy:   {name:'沉重球', ball:'heavy',   type:'steel'},
  love:    {name:'甜蜜球', ball:'love',    type:'fairy'},
  candy:   {name:'神奇糖果', ball:'candy', kind:'candy', weights:[0,50,30,15,5], labels:['技能','道具']},
  big:     {name:'大型组合包', englishName:'Big Pack', ball:'gsBlue', shelf:'blue', slots:[3,3,3,3,3,4,'mixed'], shelfWeight:60},
  huge:    {name:'豪华组合包', englishName:'Huge Pack', ball:'gsGold', shelf:'purple', slots:[3,3,3,3,3,3,4,4,'mixed','mixed'], shelfWeight:20},
  megaPack:{name:'超大组合包', englishName:'Mega Pack', ball:'gsViolet', shelf:'gold', slots:[3,3,3,3,3,3,3,4,4,4,4,'mixed','mixed','mixed','mixed'], shelfWeight:15},
  selected:{name:'精选组合包', englishName:'Selected', ball:'gsGreen', shelf:'gold', slots:['selected','selected','selected'], shelfWeight:5}
};

// Display aliases share an inventory slot without altering saved pack sizes or queued cards.
function packStockGroup(key){
  const kind = String(key).split(':')[0];
  if (kind === 'poke') return 'base';
  if (kind === 'gold') return 'goldFamous';
  return kind;
}

// 18 种属性球
const typeBallPacks = Object.keys(PACK_CONF).filter(k => Boolean(PACK_CONF[k].type));
const specialShelfPacks = Object.keys(PACK_CONF).filter(key => PACK_CONF[key].shelfWeight);
const COMBO_REFRESH_TARGET = 8;
const takeShelfPack = pool => pool.splice(Math.floor(Math.random() * pool.length), 1)[0] + ':1';

function awardComboRefresh(market, packs, previousSlot, currentSlot){
  if (!Number.isSafeInteger(previousSlot) || currentSlot <= Math.max(previousSlot, market.comboRewardSlot ?? 0)) return false;
  market.comboRewardSlot = currentSlot;
  market.comboRefreshes = ((market.comboRefreshes ?? 0) + 1) % COMBO_REFRESH_TARGET;
  if (market.comboRefreshes !== 0) return false;
  for (const kind of specialShelfPacks){
    const key = `${kind}:${PACK_CONF[kind].slots.length}`;
    packs[key] = (packs[key] ?? 0) + 1;
  }
  return true;
}

function rollPokemonShelf(market, today, specialUnlocked){
  if (market.specialDay !== today){
    market.specialDay = today;
    market.specialShown = [];
  }
  // 前 4 个槽位：必定为属性球，无放回随机抽取 4 个
  const balls = typeBallPacks.slice();
  const offers = Array.from({length: 4}, () => takeShelfPack(balls));
  const eligible = specialShelfPacks.filter(key => !market.specialShown.includes(key));
  if (specialUnlocked && eligible.length && Math.random() < .25){
    const kind = weighted(eligible.map(key => [PACK_CONF[key].shelfWeight, key]), Math.random);
    market.specialShown.push(kind);
    offers.push(kind + ':' + PACK_CONF[kind].slots.length);
  } else {
    const r = Math.random();
    offers.push(r < .75 ? 'ultra:1' : r < .95 ? 'beast:1' : 'master:1');
  }
  // 第 6 个槽位：75% ultra / 25% candy
  offers.push(Math.random() < .75 ? 'ultra:1' : 'candy:1');
  return offers;
}
