  const TERRAIN_BOOST = {electric:.25,grass:.30,psychic:.15,fairy:0};
  const STRONG_WEATHER = new Set(['heavyRain','harshSun','strongWind']);
  const WEATHER_MOVES = {201:'sand',240:'rain',241:'sun',883:'snow'};
  const SAND_MOVE_DAMAGE = 3;

  function environmentAt(world, name, round){
    return world?.[name]?.findLast(effect=>effect.start <= round && effect.end >= round);
  }

  function weatherSuppressed(world, round){
    return world?.units.some(unit=>[13,76].includes(abilityId(unit,round)));
  }

  function weatherAt(world, round){
    return weatherSuppressed(world,round) ? undefined : environmentAt(world,'weather',round)?.type;
  }

  function setEnvironment(world, name, type, start, turns, power, turnDamage){
    const previous = environmentAt(world,name,start);
    if (name === 'weather' && STRONG_WEATHER.has(previous?.type) && !STRONG_WEATHER.has(type)){
      start = previous.end + 1;
    }
    const history = (world[name] ?? []).filter(effect=>effect.start < start);
    if (history.at(-1)?.end >= start) history.at(-1).end = start - 1;
    world[name] = [...history, {type,start,end:start+turns-1,power,turnDamage}];
  }

  function clearEnvironment(world, name, round){
    world[name] = (world[name] ?? []).filter(effect=>effect.start < round)
      .map(effect=>({...effect,end:Math.min(effect.end,round-1)}));
  }

  function fieldBlocksStatus(unit, status, round){
    if (!grounded(unit,round)) return false;
    const field = environmentAt(unit.world,'terrain',round)?.type;
    return field === 'electric' && status === 'sleep'
      || field === 'fairy' && ['sleep','freeze','paralyze','burn','poison','toxic','confuse'].includes(status);
  }

  function weatherBlocksDamage(world, type, round){
    const weather = weatherAt(world,round);
    return weather === 'heavyRain' && type === 'fire' || weather === 'harshSun' && type === 'water';
  }

  function environmentDamageFactor(a,d,type,round){
    const weather = weatherAt(a.world,round);
    const field = environmentAt(a.world,'terrain',round);
    let factor = 1;
    if (weather){
      const boost = environmentAt(a.world,'weather',round)?.power ?? .10;
      if (['rain','heavyRain'].includes(weather)) factor *= type === 'water' ? 1 + boost : type === 'fire' ? .9 : 1;
      if (['sun','harshSun'].includes(weather)) factor *= type === 'fire' ? 1 + boost : type === 'water' ? .9 : 1;
      if (weather === 'snow' && type === 'ice') factor *= 1 + boost;
    }
    if (field?.type === type && (!Object.hasOwn(TERRAIN_BOOST,type) || grounded(a,round))){
      factor *= 1 + (field.power ?? TERRAIN_BOOST[type] ?? .15);
    }
    if (field?.type === 'fairy' && type === 'dragon' && grounded(d,round)) factor *= .85;
    return factor;
  }

  function environmentStatFactor(unit,index,round){
    const weather = weatherAt(unit.world,round);
    if (weather === 'snow' && index === 2 && unit.c.types.includes('ice')) return 1.1;
    if (weather === 'sand' && index === 4 && unit.c.types.includes('rock')) return 1.2;
    return 1;
  }

  function finishEnvironmentRound(round,unit,team,logs){
    if (!team.hp || unit.exhausted) return;
    const weather = weatherAt(unit.world,round);
    if (weather === 'sand' && !unit.c.types.some(type=>['rock','ground','steel'].includes(type))
        && ![8,76,98,142,146,159].includes(abilityId(unit,round))){
      const sand = environmentAt(unit.world,'weather',round);
      const hpByUnit = sand.hpByUnit ??= new Map();
      if (!hpByUnit.has(unit)) hpByUnit.set(unit,unit.hpStat);
      const loss = damageUnit(unit,team,percentOf(hpByUnit.get(unit),sand.turnDamage ?? 2),round,logs);
      if (loss) logs.push(skillLog(unit,'沙暴',`损失 ${loss} HP`,'recoil'));
    }
    if (environmentAt(unit.world,'terrain',round)?.type === 'grass' && grounded(unit,round) && team.hp){
      const healed = applySkillHeal(team,unit,unit,percentOf(unit.hpStat,3),round);
      if (healed) logs.push(skillLog(unit,'青草场地',`回复 ${healed} HP`,'heal'));
    }
  }
