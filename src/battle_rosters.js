// The build embeds this adapter, the card data and the simulation in battle-runtime.cjs.
const monById = pokemonSpecies;
const formById = pokemonForms;
const movesById = new Map(DATA.moves.map(move => [move.cardId,move]));
const itemsById = new Map(DATA.items.map(item => [item.cardId,item]));
const itemsBySlug = new Map(DATA.items.map(item => [item.key,item]));
const versionsById = new Map([...DATA.vers,...DATA.specialVers].map(version=>[version.id,version]));
const cardId = key => Number(String(key).split(':')[0]);
const moveInfo = key => movesById.get(cardId(key));
const itemInfo = key => itemsById.get(cardId(key));
const tierFor = bst => bst < 300 ? 0 : bst < 400 ? 1 : bst < 525 ? 2 : bst < 600 ? 3 : 4;

function battleCard(key, level, selection, itemKey, natureIndex, megaChoice){
  if (!key || canonicalPokemonKey(key) !== key) return null;
  const [id,code] = key.split(':').map(Number);
  const variant = formById.get(id), standard = monById.get(id);
  const version = DATA.vers[code / CARD_EDITION_STRIDE];
  const genStats = version && DATA.statsByGen[version.gen]?.[id];
  const base = variant?.stats || genStats?.[0] || standard[3];
  const bst = variant?.bst ?? genStats?.[1] ?? standard[4];
  level = normalizePokemonLevel(level);
  natureIndex = normalizeBattleNature(natureIndex);
  const versions = variant?.versions;
  const versionId = variant ? versions?.[hashStr(String(id)) % versions.length] || DATA.vers[0].id : version.id;
  const edition = versionsById.get(versionId);
  const stats = battleNatureStats(leveledPokemonStats(base,level,id,edition.gen),natureIndex);
  const types = variant?.types || standard[2];
  const learnForm = {id,versionId,types,formType:variant?.formType};
  const item = itemInfo(itemKey);
  const skillKey = firstMatchingSkill(selection,key => canLearn(learnForm,moveInfo(key)));
  const skill = moveInfo(skillKey);
  const {mega,gmax} = battleFormOptions(learnForm,item,skill);
  const card = {id,key,bst,base,stats,versionId,gen:edition.gen,name:variant?.name || standard[1],types,
    ability: abilityFor(DATA.abilities,id,edition),
    tier:dexOnlyForm(variant) ? 5 : tierFor(bst),
    skill,skillKey,item,itemKey:item ? itemKey : '',level,natureIndex,
    formType:variant?.formType,formKey:variant?.key,baseId:variant?.baseId};
  const loadForm = form => battleFormStats(card,battleCard(canonicalMonKey(form.id),level));
  const megaForms = mega.map(loadForm);
  return {...card,evolution:gmax ? loadForm(gmax) : null,megaForms,
    megaChoice:preferredMegaForm(megaForms,megaChoice)?.key ?? ''};
}

function roster(player, cap = TEAM_BST_LIMIT){
  if (!Array.isArray(player.lineup) || player.lineup.length !== 3 || new Set(player.lineup).size !== 3) return null;
  const cards = player.lineup.map((key,i) => battleCard(key,player.pokemonLevels?.[key],
    player.skills?.[i],player.items?.[i],player.natures?.[i],player.megaChoices?.[i]));
  if (cards.some(card => !card || dexOnlyForm(card)) || cards.reduce((total, card) => total + card.bst,0) > cap) return null;
  return cards;
}

const BOT_TEAM_LIMIT = 2000;
const HARD_BOT_TEAM_LIMIT = 2080;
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
  {name:'小林',slots:[[493,63,'life-orb'],[150,94,'twisted-spoon'],[249,143,'sitrus-berry']]},
  {name:'阿彻',slots:[[493,76,'scope-lens'],[250,221,'charcoal'],[384,620,'sharp-beak']]},
  {name:'小满',slots:[[493,434,'life-orb'],[483,430,'metal-coat'],[484,57,'mystic-water']]},
  {name:'晴川',slots:[[493,63,'life-orb'],[487,247,'spell-tag'],[484,434,'mystic-water']]},
  {name:'小岚',slots:[[493,416,'life-orb'],[150,94,'twisted-spoon'],[384,620,'sharp-beak']]},
  {name:'阿澈',slots:[[493,63,'assault-vest'],[249,143,'sharp-beak'],[250,221,'leftovers']]}
];
function prepareBot(preset,index,hard){
  const lineup = preset.slots.map(([id]) => {
    const vi = DATA.vers.findLastIndex(version => DATA.roster[version.dex]?.includes(id));
    const key = canonicalMonKey(id,vi);
    if (!key) throw new Error('Missing bot card: ' + id);
    return key;
  });
  const skills = preset.slots.map(([,preferred], i) => {
    const card = battleCard(lineup[i],0);
    const moves = DATA.moves.filter(move => !move.legacy && canLearn(card,move));
    const chosen = moves.find(move => move.id === preferred) || moves.sort((a,b) =>
      Number(card.types.includes(b.type)) - Number(card.types.includes(a.type)) || b.tier - a.tier || b.power - a.power)[0];
    return chosen ? `${chosen.cardId}:0` : '';
  });
  const items = preset.slots.map((slot) => `${itemsBySlug.get(slot[2])?.cardId || itemsBySlug.get('sitrus-berry').cardId}:0`);
  const bot = {id:`bot-${index}`,index,name:preset.name,lineup,skills,items};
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
  const levels = hard ? [average-spread,average,average+spread] : [1,1,1];
  return {...bot,level,points:0,bot:true,pokemonLevels:Object.fromEntries(bot.lineup.map((key,i)=>[key,levels[(i+index) % 3]]))};
}
