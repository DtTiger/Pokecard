// Shared by the equipment picker and the trusted roster validator.
function canLearn(card, move){
  if (!card || !move) return false;
  const version = card.versionId || card.ver?.id;
  const group = LEARNSETS.versions[version];
  return group !== undefined && !!LEARNSETS.groups[group]?.[card.id]?.includes(move.id);
}

function firstMatchingSkill(selection, allowed){
  const choices = Array.isArray(selection) ? selection : [selection];
  return choices.find(key => typeof key === 'string' && key && allowed(key)) || '';
}
