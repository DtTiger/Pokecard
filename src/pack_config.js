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
  candy:   {name:'神奇糖果', ball:'candy', kind:'candy', weights:[0,50,30,15,5,1], labels:['技能','道具']},
  big:     {name:'大型组合包', englishName:'Big Pack', ball:'gsBlue', shelf:'blue', slots:[3,3,3,3,3,4,'mixed'], shelfWeight:60},
  huge:    {name:'豪华组合包', englishName:'Huge Pack', ball:'gsGold', shelf:'purple', slots:[3,3,3,3,3,3,4,4,'mixed','mixed'], shelfWeight:20},
  megaPack:{name:'超大组合包', englishName:'Mega Pack', ball:'gsViolet', shelf:'gold', slots:[3,3,3,3,3,3,3,4,4,4,4,'mixed','mixed','mixed','mixed'], shelfWeight:15},
  selected:{name:'精选组合包', englishName:'Select Pack', ball:'gsGreen', shelf:'gold', slots:['selected','selected','selected'], shelfWeight:5}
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
const specialShelfPacks = Object.keys(PACK_CONF).filter(key => PACK_CONF[key].slots);
const COMBO_REFRESH_INTERVAL = 8 * 60 * 60 * 1000;
const COMBO_EPOCH = Date.UTC(1970, 0, 1, 2); // 10:00 Beijing time. Adjacent slots start at 02:00 and 18:00.
const comboShelfSlot = now => Math.floor((now - COMBO_EPOCH) / COMBO_REFRESH_INTERVAL);
const comboShelfEnd = slot => COMBO_EPOCH + (slot + 1) * COMBO_REFRESH_INTERVAL;
const comboPackKey = kind => `${kind}:${PACK_CONF[kind].slots.length}`;
const COMBO_LOGIN_GIFT_DAY = '2026-12-08';
const COMBO_LOGIN_GIFT_START = Date.parse(COMBO_LOGIN_GIFT_DAY + 'T00:00:00+08:00');
const COMBO_LOGIN_GIFT_END = COMBO_LOGIN_GIFT_START + 24 * 60 * 60 * 1000;
const takeShelfPack = pool => pool.splice(Math.floor(Math.random() * pool.length), 1)[0] + ':1';
const pokemonShelfValid = offers => {
  const kinds = offers.map(key => key.split(':')[0]);
  return kinds.slice(0, 4).every(kind => typeBallPacks.includes(kind)) &&
    ['ultra', 'beast', 'master', ...specialShelfPacks].includes(kinds[4]) &&
    ['ultra', 'candy'].includes(kinds[5]);
};

function rollPokemonShelf(comboClaimed){
  // 前 4 个槽位：必定为属性球，无放回随机抽取 4 个
  const balls = typeBallPacks.slice();
  const offers = Array.from({length: 4}, () => takeShelfPack(balls));
  const eligible = comboClaimed && specialShelfPacks.filter(kind => !comboClaimed.includes(kind));
  if (eligible?.length && Math.random() < .25){
    const kind = weighted(eligible.map(kind => [PACK_CONF[kind].shelfWeight, kind]), Math.random);
    offers.push(comboPackKey(kind));
  } else {
    const r = Math.random();
    offers.push(r < .75 ? 'ultra:1' : r < .95 ? 'beast:1' : 'master:1');
  }
  offers.push('candy:1');
  return offers;
}
