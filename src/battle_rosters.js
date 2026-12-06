// The build embeds this adapter, the card data and the simulation in battle-runtime.cjs.
const monById = new Map(DATA.mon.map(mon => [mon[0],mon]));
const formById = new Map(DATA.special.map(form => [form.id,form]));
const movesById = new Map(DATA.moves.map(move => [move.cardId,move]));
const itemsById = new Map(DATA.items.map(item => [item.cardId,item]));
const itemsBySlug = new Map(DATA.items.map(item => [item.key,item]));
const versionsById = new Map([...DATA.vers,...DATA.specialVers].map(version=>[version.id,version]));
const cardId = key => Number(String(key).split(':')[0]);
const moveInfo = key => movesById.get(cardId(key));
const itemInfo = key => itemsById.get(cardId(key));
const tierFor = bst => bst < 300 ? 0 : bst < 400 ? 1 : bst < 525 ? 2 : bst < 600 ? 3 : 4;

function battleCard(key, enhancement, selection, itemKey, evolutionKey, megaKeys, levels = {}){
  if (typeof key !== 'string' || !/^\d{1,5}:\d{1,4}$/.test(key)) return null;
  const [id,code] = key.split(':').map(Number);
  const variant = formById.get(id), standard = monById.get(id);
  const vi = Math.floor(code / NAT_COUNT), version = DATA.vers[vi];
  if (!variant && (!standard || !version)) return null;
  const nature = natureAt(code % NAT_COUNT);
  const genStats = version && DATA.statsByGen[version.gen]?.[id];
  const base = variant?.stats || genStats?.[0] || standard[3];
  const bst = variant?.bst ?? genStats?.[1] ?? standard[4];
  // Alternate forms use the legacy version index for the deterministic enhancement seed.
  const legacyVersions = {mega:['x','y','or','as'],gmax:['sword','shield'],ultra:['us','um']}[variant?.formType] ?? variant?.versions;
  const legacyId = legacyVersions?.[hashStr(String(id)) % legacyVersions.length];
  const savedVi = variant ? Math.max(0, [...DATA.vers,...DATA.specialVers].findIndex(ver => ver.id === legacyId)) : vi;
  const stats = enhancedStats(base,nature,enhancement,`${id}:${savedVi * NAT_COUNT + nature.idx}`);
  const formVersions = variant?.versions?.length ? variant.versions : legacyVersions;
  const versionId = variant ? formVersions?.[hashStr(String(id)) % formVersions.length] || DATA.vers[0].id : version.id;
  const learnForm = {id,versionId,types:variant?.types || standard[2]};
  const item = itemInfo(itemKey);
  const skillKey = firstMatchingSkill(selection,key => canLearn(learnForm,moveInfo(key)));
  const skill = moveInfo(skillKey);
  let evolution = null;
  const mon = {id,formType:variant?.formType};
  if (item?.effectType === 'battleEvolution' && isDynamaxCandidate(mon,formById.get(cardId(evolutionKey)))){
    evolution = battleCard(evolutionKey,levels[evolutionKey] ?? 0);
  }
  const megaChoices = !variant && (skill?.megaForm || item?.effectType === 'megaEvolution') ? megaKeys ?? [] : [];
  const megaForms = highestMegaForms(megaChoices.flatMap(key => {
    const formId = cardId(key);
    const form = formById.get(formId);
    if (!isMegaCandidate(mon,form) || skill?.megaForm && formId !== skill.megaForm) return [];
    const card = battleCard(key,levels[key] ?? 0);
    return card ? [card] : [];
  }));
  if (!variant && skill?.megaForm && !megaForms.length) megaForms.push(battleCard(`${skill.megaForm}:${nature.idx}`,enhancement));
  return {id,key,bst,base,stats,versionId,name:variant?.name || standard[1],types:variant?.types || standard[2],
    ability: variant || version.gen >= standard[5] ? abilityFor(DATA.abilities,id,versionsById.get(versionId)) : null,
    tier:variant && ['mega','gmax','ultra'].includes(variant.formType) ? 5 : tierFor(bst),
    skill,skillKey,item,itemKey:item ? itemKey : '',evolution,megaForms,enhancement,
    formType:variant?.formType,formKey:variant?.key,baseId:variant?.baseId};
}

function roster(player, cap = 1800){
  if (!Array.isArray(player.lineup) || player.lineup.length !== 3 || new Set(player.lineup).size !== 3) return null;
  const cards = player.lineup.map((key,i) => battleCard(key,player.enhancements?.[key] || 0,
    player.skills?.[i],player.items?.[i],player.evolutions?.[i],player.megaKeys?.[i],player.enhancements ?? {}));
  if (cards.some(card => !card || (card.item?.effectType === 'battleEvolution' && !card.evolution))
      || cards.reduce((total, card) => total + card.bst,0) > cap) return null;
  if (cards.some(card => card.item?.effectType === 'megaEvolution' && !card.megaForms.length
      || card.item?.effectType === 'zMove' && !zMoveFor(card))) return null;
  return cards;
}

const BOT_TEAM_LIMIT = 2000;
const HARD_BOT_TEAM_LIMIT = 2200;
const BOT_PRESETS = [
  {name:'小林', slots:[[150,94,'life-orb'],[249,143,'leftovers'],[445,434,'sitrus-berry']]},
  {name:'阿彻', slots:[[383,619,'soft-sand'],[250,257,'leftovers'],[149,200,'sitrus-berry']]},
  {name:'小满', slots:[[382,323,'mystic-water'],[384,200,'sharp-beak'],[376,418,'sitrus-berry']]},
  {name:'晴川', slots:[[483,874,'metal-coat'],[484,57,'leftovers'],[248,444,'hard-stone']]},
  {name:'小岚', slots:[[643,315,'charcoal'],[644,435,'magnet'],[635,817,'sitrus-berry']]},
  {name:'子墨', slots:[[716,601,'leftovers'],[717,280,'sitrus-berry'],[373,566,'scope-lens']]},
  {name:'阿澈', slots:[[791,430,'metal-coat'],[792,825,'spell-tag'],[887,784,'sitrus-berry']]},
  {name:'晓月', slots:[[888,442,'metal-coat'],[889,776,'black-belt'],[998,824,'never-melt-ice']]},
  {name:'千夜', slots:[[1007,370,'black-belt'],[1008,85,'magnet'],[983,874,'leftovers']]},
  {name:'霜见', slots:[[646,824,'never-melt-ice'],[800,473,'twisted-spoon'],[134,676,'sitrus-berry']]}
];
const HARD_BOT_PRESETS = [
  {name:'小林',slots:[[493,63,'life-orb'],[10043,370,'leftovers'],[10049,444,'sitrus-berry']]},
  {name:'阿彻',slots:[[493,76,'scope-lens'],[10044,473,'assault-vest'],[10076,418,'sitrus-berry']]},
  {name:'小满',slots:[[493,434,'life-orb'],[10079,245,'sharp-beak'],[10062,94,'leftovers']]},
  {name:'晴川',slots:[[493,63,'life-orb'],[10079,200,'sharp-beak'],[10325,434,'sitrus-berry']]},
  {name:'小岚',slots:[[493,416,'life-orb'],[10044,248,'leftovers'],[10319,85,'magnet']]},
  {name:'阿澈',slots:[[493,63,'assault-vest'],[10079,19,'sharp-beak'],[10089,434,'leftovers']]}
];
function prepareBot(preset,index,hard){
  const lineup = preset.slots.map(([id],slot) => {
    if (formById.has(id)) return `${id}:${(index * 3 + slot) % NAT_COUNT}`;
    const vi = DATA.vers.findIndex(version => version.id === LEARNSETS.latestVersion[id]);
    if (vi < 0) throw new Error(`Missing card version for ${id}`);
    return `${id}:${vi * NAT_COUNT + (index * 3 + slot) % NAT_COUNT}`;
  });
  const skills = preset.slots.map(([,preferred], i) => {
    const card = battleCard(lineup[i],0);
    const moves = DATA.moves.filter(move => !move.legacy && canLearn(card,move));
    const chosen = moves.find(move => move.id === preferred) || moves.sort((a,b) =>
      Number(card.types.includes(b.type)) - Number(card.types.includes(a.type)) || b.tier - a.tier || b.power - a.power)[0];
    return chosen ? `${chosen.cardId}:0` : '';
  });
  const items = preset.slots.map((slot) => `${itemsBySlug.get(slot[2])?.cardId || itemsBySlug.get('sitrus-berry').cardId}:0`);
  const bot = {id:`bot-${index}`,index,name:preset.name,lineup,skills,items,evolutions:['','','']};
  const cards = roster(bot,hard ? HARD_BOT_TEAM_LIMIT : BOT_TEAM_LIMIT);
  if (!cards || cards.some(card=>!card.skill || !card.item)
      || (hard && cards.reduce((sum,card)=>sum + card.bst,0) !== HARD_BOT_TEAM_LIMIT)) throw new Error(`Invalid preset: ${preset.name}`);
  return bot;
}
const preparedBots = BOT_PRESETS.map((preset,index)=>prepareBot(preset,index,false));
const preparedHardBots = HARD_BOT_PRESETS.map((preset,index)=>prepareBot(preset,index + preparedBots.length,true));

function createBot(level,hard,seed,previousIndex){
  const pool = hard ? preparedHardBots : preparedBots;
  let index = seed % pool.length;
  if (pool[index].index === previousIndex) index = (index + 1) % pool.length;
  const bot = pool[index];
  const average = hard ? 10 + Math.floor(seed / pool.length) % 41 : 0;
  const spread = Math.min(5,average - 10,50 - average);
  const levels = hard ? [average-spread,average,average+spread] : [0,0,0];
  return {...bot,level,points:0,bot:true,enhancements:Object.fromEntries(bot.lineup.map((key,i)=>[key,levels[(i+index) % 3]]))};
}
