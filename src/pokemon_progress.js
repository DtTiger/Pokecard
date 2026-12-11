// The historical card code used 25 nature slots per edition. Keep that stride for save migration.
const CARD_EDITION_STRIDE = 25;
const MAX_POKEMON_LEVEL = 100;
const BATTLE_NATURES = [
  ['勤奋', -1, -1], ['坦率', -1, -1], ['害羞', -1, -1], ['浮躁', -1, -1], ['认真', -1, -1],
  ['孤独', 1, 2], ['固执', 1, 3], ['顽皮', 1, 4], ['勇敢', 1, 5],
  ['大胆', 2, 1], ['淘气', 2, 3], ['乐天', 2, 4], ['悠闲', 2, 5],
  ['内敛', 3, 1], ['马虎', 3, 2], ['慢吞吞', 3, 4], ['冷静', 3, 5],
  ['温和', 4, 1], ['温顺', 4, 2], ['慎重', 4, 3], ['自大', 4, 5],
  ['胆小', 5, 1], ['急躁', 5, 2], ['开朗', 5, 3], ['天真', 5, 4]
];
const DEFAULT_BATTLE_NATURE = 0;
const normalizeBattleNature = index => Number.isInteger(index) && index >= 0 && index < BATTLE_NATURES.length
  ? index : DEFAULT_BATTLE_NATURE;

function battleNatureStats(stats, index){
  const [,up,down] = BATTLE_NATURES[normalizeBattleNature(index)];
  return stats.map((value,stat) => stat === up ? Math.floor(value * 110 / 100)
    : stat === down ? Math.floor(value * 90 / 100) : value);
}
function hashStr(str){
  let value = 2166136261;
  for (let i = 0; i < str.length; i++) value = Math.imul(value ^ str.charCodeAt(i),16777619);
  return value >>> 0;
}
const pokemonData = typeof window === 'undefined' ? DATA : window.__POKE_PATCH__;
const pokemonSpecies = new Map(pokemonData.mon.map(mon => [mon[0], mon]));
const pokemonForms = new Map(pokemonData.special.map(form => [form.id, form]));
const dexOnlyForm = form => form?.formType === 'mega' || form?.formType === 'gmax';

const canonicalEditions = new Map();
pokemonData.vers.forEach((edition, index) => {
  for (const id of pokemonData.roster[edition.dex] ?? []){
    const key = `${id}:${edition.gen}`;
    if (!canonicalEditions.has(key)) canonicalEditions.set(key,index);
  }
});
const firstEditionByGeneration = new Map();
pokemonData.vers.forEach((edition,index) => {
  if (!firstEditionByGeneration.has(edition.gen)) firstEditionByGeneration.set(edition.gen,index);
});

function canonicalMonKey(id, editionIndex){
  if (pokemonForms.has(id)) return `${id}:0`;
  const edition = pokemonData.vers[editionIndex];
  if (!edition || !pokemonSpecies.has(id)) return '';
  const index = canonicalEditions.get(`${id}:${edition.gen}`) ?? firstEditionByGeneration.get(edition.gen);
  return `${id}:${index * CARD_EDITION_STRIDE}`;
}

function canonicalPokemonKey(key, legacyEdition = false){
  if (typeof key !== 'string' || !/^\d{1,5}:\d{1,4}$/.test(key)) return '';
  const [id, code] = key.split(':').map(Number);
  return canonicalMonKey(id,legacyEdition && code < pokemonData.vers.length ? code : Math.floor(code / CARD_EDITION_STRIDE));
}

function normalizePokemonLevel(level){
  return Number.isInteger(level) && level >= 1 && level <= MAX_POKEMON_LEVEL ? level : 1;
}

function pokemonExperienceTable(id){
  return pokemonData.experience[pokemonSpecies.get(pokemonForms.get(id)?.baseId ?? id)?.[7]];
}

function pokemonLevelFor(id, experience){
  const thresholds = pokemonExperienceTable(id);
  let low = 1, high = MAX_POKEMON_LEVEL;
  while (low < high){
    const middle = Math.ceil((low + high) / 2);
    if (thresholds[middle - 1] <= experience) low = middle;
    else high = middle - 1;
  }
  return low;
}

function pokemonExperienceToNextLevel(id, experience){
  const level = pokemonLevelFor(id,experience);
  return level < MAX_POKEMON_LEVEL ? pokemonExperienceTable(id)[level] - experience : 0;
}

const DEX_LEVEL_BONUSES = [[100,9],[80,6],[60,4],[40,3],[20,2]];

function generationDexLevel(collected,total){
  const milestone = total > 0 && DEX_LEVEL_BONUSES.find(([percent]) => collected >= Math.floor(total * percent / 100));
  return 1 + (milestone?.[1] ?? 0);
}

const duplicatePokemonExperience = (trainerLevel,dexLevel = 1) => Math.ceil(80 * dexLevel * (100 + trainerLevel) / 100);
const capPokemonExperience = (id, value) => Math.min(pokemonExperienceTable(id)[MAX_POKEMON_LEVEL - 1], value);

function leveledPokemonStats(base, level, id, generation){
  const form = pokemonForms.get(id);
  const fixedHp = (form?.baseId ?? id) === 292;
  const gen = form?.versions?.length ? generation : (form?.gen ?? generation);
  const lv = normalizePokemonLevel(level);
  // The original games' maximum DV/IV and training add 93 or 94 at Lv.100.
  const trainingBonus = gen <= 2 ? 93 : 94;
  return base.map((value,index) => {
    if (fixedHp && index === 0) return 1;
    const final = 2 * value + trainingBonus + (index === 0 ? 110 : 5);
    // Start at the base stat and round the accumulated growth, so Lv.100 hits the target.
    return value + Math.floor((lv - 1) * (final - value) / (MAX_POKEMON_LEVEL - 1));
  });
}

const DUPLICATE_EXPERIENCE_MULTIPLIERS = [1, 1.2, 1.5, 2, 3];
function duplicatePokemonReward(trainerLevel, tier, dexLevel){
  const multiplier = DUPLICATE_EXPERIENCE_MULTIPLIERS[tier];
  const variation = 0.9 + Math.random() * 0.2;
  return Math.ceil(duplicatePokemonExperience(trainerLevel,dexLevel) * multiplier * variation);
}
