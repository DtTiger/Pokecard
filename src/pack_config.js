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
  candy:   {name:'神奇糖果', ball:'candy', kind:'candy', weights:[0,50,30,15,5], labels:['道具']}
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
// 所有合法货架包：属性球 + ultra / beast / master / candy
const pokemonShelfPacks = [...typeBallPacks, 'ultra', 'beast', 'master', 'candy'];
const takeShelfPack = pool => pool.splice(Math.floor(Math.random() * pool.length), 1)[0] + ':1';

function rollPokemonShelf(){
  // 前 4 个槽位：必定为属性球，无放回随机抽取 4 个
  const balls = typeBallPacks.slice();
  const offers = Array.from({length: 4}, () => takeShelfPack(balls));
  // 第 5 个槽位：75% ultra / 20% beast / 5% master
  const r4 = Math.random();
  offers.push(r4 < .75 ? 'ultra:1' : r4 < .95 ? 'beast:1' : 'master:1');
  // 第 6 个槽位：75% ultra / 25% candy
  offers.push(Math.random() < .75 ? 'ultra:1' : 'candy:1');
  return offers;
}
