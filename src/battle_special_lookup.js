// Shared by the local equipment UI and the authoritative battle runtime.
const canBattleTransform = card => Boolean(card && !card.formType);
const isMegaCandidate = (card, form) => canBattleTransform(card) && form?.baseId === card.id
  && form.formType === 'mega' && (form.formKey ?? form.key)?.includes('-mega');
const isDynamaxCandidate = (card, form) => canBattleTransform(card) && form?.baseId === card.id
  && form.formType === 'gmax' && (form.formKey ?? form.key)?.endsWith('-gmax');
const megaMoveForm = (card, skill) => canBattleTransform(card) ? skill?.megaForm : undefined;
const specialBattleData = typeof window === 'undefined' ? DATA : window.__POKE_PATCH__;
const isMegaOrGigantamax = dexOnlyForm;
const transformationsByBase = new Map();
for (const form of specialBattleData.special.filter(dexOnlyForm)){
  const group = transformationsByBase.get(form.baseId) ?? [];
  group.push(form);
  transformationsByBase.set(form.baseId,group);
}

function battleFormOptions(card, item, skill){
  const forms = transformationsByBase.get(card.id) ?? [];
  const requiredMega = megaMoveForm(card,skill);
  const mega = requiredMega || item?.effectType === 'megaEvolution'
    ? forms.filter(form=>isMegaCandidate(card,form) && (!requiredMega || form.id === requiredMega)) : [];
  const gmax = !mega.length && item?.effectType === 'battleEvolution'
    ? forms.filter(form=>isDynamaxCandidate(card,form)).sort((a,b)=>b.bst-a.bst || a.id-b.id)[0] : null;
  return {mega,gmax};
}

function battleFormStats(card, form){
  if (form.formType === 'gmax'){
    const stats = card.stats.slice();
    stats[0] *= 2;
    return {...form,base:card.base,stats,types:card.types};
  }
  // Take the original Mega stat changes from the form's era and apply them to this card.
  const original = specialBattleData.statsByGen[form.gen]?.[card.id]?.[0] ?? pokemonSpecies.get(card.id)[3];
  const base = card.base.map((value,i) => i === 0 ? value : Math.max(1,value + form.base[i] - original[i]));
  const stats = battleNatureStats(leveledPokemonStats(base,card.level,card.id,card.gen),card.natureIndex);
  stats[0] = card.stats[0];
  return {...form,base,stats};
}

function preferredMegaForm(forms, key){
  return forms.find(form=>form.key === key)
    ?? forms.find(form=>form.formKey?.endsWith('-mega-x'))
    ?? forms[0];
}

function takeOpeningBattleForms(card, team, itemEffect = card?.item?.effectType, skill = card?.skill){
  if (!canBattleTransform(card)) return [];
  const requiredMega = megaMoveForm(card,skill);
  if (!team.megaUsed && (requiredMega || itemEffect === 'megaEvolution')){
    const forms = card.megaForms.filter(form=>isMegaCandidate(card,form) && (!requiredMega || form.id === requiredMega));
    if (forms.length){
      team.megaUsed = true;
      return [preferredMegaForm(forms,card.megaChoice)];
    }
  }
  if (!team.dynamaxUsed && itemEffect === 'battleEvolution' && isDynamaxCandidate(card,card.evolution)){
    team.dynamaxUsed = true;
    return [card.evolution];
  }
  return [];
}
const zMoveFor = card => !card || isMegaOrGigantamax(card) ? undefined
  : specialBattleData.zMoves.find(move => move.pokemon.includes(card.id));
const battleMechanicItem = item => ['battleEvolution','megaEvolution','zMove'].includes(item?.effectType);
const isBerry = item => Boolean(item?.key?.endsWith('-berry'));

function battleItemRestriction(card, item, skill = card?.skill){
  if (!battleMechanicItem(item)) return '';
  if (isMegaOrGigantamax(card)) return 'Mega 或超极巨化形态无法使用这种道具。';
  switch (item.effectType){
    case 'zMove':
      if (megaMoveForm(card, skill)) return '画龙点睛优先生效，Z之石无效。';
      return zMoveFor(card) ? '' : '这只宝可梦没有可用的专属 Z 招式。';
    case 'megaEvolution':
      if (!canBattleTransform(card)) return '只有常规形态可以 Mega 进化。';
      return card.megaForms?.some(form => isMegaCandidate(card,form)) ? '' : '这只宝可梦没有对应的 Mega 形态。';
    case 'battleEvolution':
      if (!canBattleTransform(card)) return '只有常规形态可以极巨化。';
      return isDynamaxCandidate(card,card.evolution) ? '' : '这只宝可梦没有对应的超极巨化形态。';
  }
}
