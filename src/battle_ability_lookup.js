// Both the card display and the authoritative roster resolve the same printed ability.
function abilityFor(catalog, id, version){
  if (!version || version.gen < 3 || ['lgp','lge','pla','za'].includes(version.id)) return null;
  const entry = catalog.forms[id];
  return catalog.rules[Array.isArray(entry) ? entry[version.gen - 3] : entry] ?? null;
}
