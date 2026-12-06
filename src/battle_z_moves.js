  const Z_EFFECT_TURNS = 3;

  function applyZEffect(move, a, d, round, ev){
    const logs = ev.itemTriggers;
    switch (move.zEffect){
      case 'boost':
        changeStats(a,move,round,Z_EFFECT_TURNS,[1,2,3,4,5].map(index=>[index,move.statBoost]),logs,false);
        break;
      case 'paralyze':
        applyStatus(d,{...move,abilitySource:a},round,'paralyze',Z_EFFECT_TURNS,0,logs);
        break;
      case 'terrain':
        setEnvironment(a.world,'terrain','psychic',round+1,Z_EFFECT_TURNS);
        logs.push(skillLog(a,move.name,`精神场地 ${Z_EFFECT_TURNS} 回合`,'boost'));
        break;
      case 'clearTerrain':
        if (a.world.terrain?.some(field=>field.end >= round)){
          clearEnvironment(a.world,'terrain',round);
          logs.push(skillLog(a,move.name,'清除场地','break'));
        }
        break;
    }
  }
