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

const BOT_TEAM_LIMIT = 1850;
const BOT_LEVEL_OFFSETS = [0, 3, 5, 10];
const BOT_PRESETS = [
  {name:'小刚', slots:[[150,94,'life-orb'],[984,89,'leftovers'],[445,434,'sitrus-berry']]},
  {name:'夏伯', slots:[[383,619,'soft-sand'],[994,53,'charcoal'],[149,200,'sitrus-berry']]},
  {name:'小霞', slots:[[382,323,'mystic-water'],[991,58,'never-melt-ice'],[376,418,'sitrus-berry']]},
  {name:'娜姿', slots:[[483,874,'metal-coat'],[987,247,'spell-tag'],[248,444,'hard-stone']]},
  {name:'马志士', slots:[[995,85,'hard-stone'],[644,435,'magnet'],[635,817,'sitrus-berry']]},
  {name:'莉佳', slots:[[716,601,'leftovers'],[986,412,'miracle-seed'],[373,566,'scope-lens']]},
  {name:'阿桔', slots:[[804,482,'life-orb'],[792,825,'spell-tag'],[887,784,'sitrus-berry']]},
  {name:'坂木', slots:[[888,442,'metal-coat'],[990,89,'soft-sand'],[998,824,'never-melt-ice']]},
  {name:'阿渡', slots:[[1007,370,'black-belt'],[706,406,'leftovers'],[983,874,'sitrus-berry']]},
  {name:'科拿', slots:[[646,824,'never-melt-ice'],[800,473,'twisted-spoon'],[134,676,'sitrus-berry']]}
];
function prepareBot(preset,index){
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
  const cards = roster(bot,BOT_TEAM_LIMIT);
  if (!cards || cards.some(card=>!card.skill || !card.item)) throw new Error(`Invalid preset: ${preset.name}`);
  return bot;
}
const preparedBots = BOT_PRESETS.map(prepareBot);

function createBot(level,playerAverage,seed,previousIndex){
  const random = seededRandom(seed);
  const pool = preparedBots.filter(bot => bot.index !== previousIndex);
  const bot = pool[Math.floor(random() * pool.length)];
  const offsets = BOT_LEVEL_OFFSETS.filter(offset => playerAverage + offset <= MAX_POKEMON_LEVEL);
  const average = playerAverage + offsets[Math.floor(random() * offsets.length)];
  const maxSpread = Math.min(10,average - 1,MAX_POKEMON_LEVEL - average);
  const spread = Math.floor(random() * (maxSpread + 1));
  const levels = [average - spread,average,average + spread];
  const shift = Math.floor(random() * levels.length);
  const pokemonLevels = Object.fromEntries(bot.lineup.map((key,i) => [key,levels[(i + shift) % levels.length]]));
  const opponent = {...bot,level,points:0,bot:true,pokemonLevels};
  return {...opponent,cards:roster(opponent,BOT_TEAM_LIMIT)};
}
