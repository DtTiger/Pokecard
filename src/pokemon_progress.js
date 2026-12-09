// The historical card code used 25 nature slots per edition. Keep that stride for save migration.
const CARD_EDITION_STRIDE = 25;
const MAX_POKEMON_LEVEL = 100;
const DEX_LEVEL = 1;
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

const duplicatePokemonExperience = trainerLevel => Math.ceil(80 * DEX_LEVEL * (100 + trainerLevel) / 100);
const capPokemonExperience = (id, value) => Math.min(pokemonExperienceTable(id)[MAX_POKEMON_LEVEL - 1], value);

function leveledPokemonStats(base, level, id){
  // Shedinja always has one HP. Redistribute its unrounded share before rounding each stat.
  const fixedHp = (pokemonForms.get(id)?.baseId ?? id) === 292;
  const upgrades = normalizePokemonLevel(level) - 1;
  return base.map((value,index) => fixedHp && index === 0 ? value : value + upgrades * Math.ceil(
    fixedHp ? (value * 5 + base[0]) * 2 / 500 : value * 2 / 100
  ));
}
