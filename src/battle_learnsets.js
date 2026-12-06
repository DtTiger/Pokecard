// Shared by the equipment picker and the trusted roster validator.
function canLearn(card, move){
  return !!(card && move && (move.pokemon ? move.pokemon.includes(card.id)
    : move.customTerrain ? card.types?.includes(move.type) : LEARNSETS.byPokemon[card.id]?.includes(move.id)));
}

function firstMatchingSkill(selection, allowed){
  const choices = Array.isArray(selection) ? selection : [selection];
  return choices.find(key => typeof key === 'string' && key && allowed(key)) || '';
}
