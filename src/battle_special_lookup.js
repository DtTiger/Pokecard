// Shared by the local equipment UI and the authoritative battle runtime.
const isMegaCandidate = (card, form) => !card.formType && form?.baseId === card.id
  && form.formType === 'mega' && form.key.includes('-mega');
const isDynamaxCandidate = (card, form) => !card.formType && form?.baseId === card.id
  && form.formType === 'gmax' && form.key.endsWith('-gmax');
const compareTransformCards = (a,b) => b.enhancement - a.enhancement || b.bst - a.bst || a.id - b.id
  || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

function highestMegaForms(cards){
  const sorted = cards.sort(compareTransformCards);
  const highest = sorted[0]?.enhancement;
  const seen = new Set();
  return sorted.filter(card => {
    if (card.enhancement !== highest || seen.has(card.id)) return false;
    seen.add(card.id);
    return true;
  });
}
const specialBattleData = typeof window === 'undefined' ? DATA : window.__POKE_PATCH__;
const zMoveFor = card => specialBattleData.zMoves.find(move => move.pokemon.includes(card.id));
