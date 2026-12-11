  const HARD_STATUS = {freeze:'冰冻', sleep:'睡眠', confuse:'混乱', paralyze:'麻痹', flinch:'畏缩', charm:'着迷', recover:'休息'};
  const STATUS_NAMES = {...HARD_STATUS, burn:'灼伤', poison:'中毒', toxic:'剧毒', bind:'束缚', curse:'诅咒', nightmare:'恶梦', yawn:'瞌睡'};
  const TOXIC_EFFECT = {turns:3, damage:5, increase:2};
  const activeEffects = (unit, round) => unit.effects.filter(effect => effect.start <= round && round <= effect.end);
  const ailment = (unit, round, ...names) => activeEffects(unit, round).some(effect => names.includes(effect.status));
  const skillLog = (unit, name, text, kind) => ({side:unit.side, who:unit.c.name, name, text, kind});
  const cooldownFor = power => Math.floor((power + 1e-9) / 60);
  const percentOf = (hp, pct) => hp > 0 && pct > 0 ? fractionOf(hp, pct / 100) : 0;
  const grounded = (unit,round) => activeEffects(unit,round).some(effect=>effect.gravity)
    || effectOf(unit) === 'ironBall' || effectOf(unit) !== 'groundImmunityUntilHit'
    && ![26,312].includes(abilityId(unit,round))
    && (!unit.c.types.includes('flying') || activeEffects(unit,round).some(effect => effect.loseFlying));

  function addEffect(unit, move, round, turns, effect){
    const record = {...effect, source:move.name, start:round + 1, end:round + turns};
    unit.effects.push(record);
    return record;
  }

  function applyStatus(unit, move, round, status, turns, amount = 0, logs = [], {self = false, maxControlRoll, reflected = false, increase = 0,
    fromFoe = !self && move.abilitySource?.side !== unit.side} = {}){
    const preventsAction = status !== 'recover' && Object.hasOwn(HARD_STATUS,status);
    if (status !== 'recover' && (fieldBlocksStatus(unit,status,round)
        || abilityBlocksStatus(unit,status,round,{move,self,logs}))) return false;
    if (preventsAction && maxControlRoll){
      turns = 1;
      if (unit.receivedControl && maxControlRoll() >= .35){
        logs.push(skillLog(unit,move.name,`抵抗${STATUS_NAMES[status]}`,'guard'));
        return false;
      }
    } else if (!fromFoe || abilityId(move.abilitySource,round) !== 151){
      for (const guard of activeEffects(unit, round)){
        if (guard.statusImmunity?.includes(status)) return false;
        if (!self && guard.controlWard && preventsAction){
          guard.controlWard = false;
          logs.push(skillLog(unit, guard.source, `抵消${STATUS_NAMES[status]}`, 'guard'));
          return false;
        }
      }
    }
    addEffect(unit, move, round, turns, {status, amount, increase, fromFoe, pendingActionBlock:preventsAction});
    if (preventsAction && !self) unit.receivedControl = true;
    logs.push({...skillLog(unit, move.name, `${STATUS_NAMES[status]} ${turns} 回合`, HARD_STATUS[status] ? 'flinch' : 'recoil'),i:unit.i,status});
    if (!self && !reflected && abilityId(unit,round) === 28 && move.abilitySource
        && ['burn','poison','toxic','paralyze'].includes(status) && abilityUse(unit,'synchronize')){
      applyStatus(move.abilitySource,{name:'同步',damageClass:'status'},round,status,status === 'paralyze' ? 1 : 2,
        status === 'paralyze' ? 0 : 4,logs,{reflected:true});
    }
    return true;
  }

  function blockActionWithStatus(unit, round){
    const effects = activeEffects(unit,round).filter(effect => Object.hasOwn(HARD_STATUS,effect.status));
    const recovery = effects.find(effect => effect.status === 'recover');
    if (recovery){
      // A move's forced recovery already costs this turn. Keep unused control for the next one.
      for (const effect of effects){
        if (effect.pendingActionBlock && effect.end === round) effect.end++;
      }
      return recovery;
    }
    for (const effect of effects) effect.pendingActionBlock = false;
    return effects.sort((a,b) => b.end-a.end)[0];
  }

  function applyToxic(unit, move, round, logs){
    const {turns, damage, increase} = TOXIC_EFFECT;
    return applyStatus(unit, move, round, 'toxic', turns, damage, logs, {increase});
  }

  function changeStats(unit, move, round, turns, changes, logs, hostile = true){
    changes = abilityStatChange(unit,move,round,turns,changes,logs,hostile);
    if (!changes.length) return;
    if (changes.some(([, value]) => value < 0)){
      const effect = effectOf(unit);
      if (hostile && effect === 'opponentStatDropImmunity' || effect === 'clearNegativeStages'){
        logs.push(trigger(unit, unit.item, '抵消能力下降', 'guard'));
        if (effect === 'clearNegativeStages') clearHeldItem(unit,round);
        return;
      }
    }
    addEffect(unit, move, round, turns, {stats:changes, positive:changes[0][1] > 0});
    reactAbilityStats(unit,round,changes);
    const text = changes.map(([stat,value]) => `${STAT_CN[stat]} ${value > 0 ? '+' : '−'}${Math.round(Math.abs(value))}%`).join('、');
    logs.push(skillLog(unit, move.name, text, changes[0][1] > 0 ? 'boost' : 'guard'));
  }

  function skillStatFactor(unit, index, round){
    const changes = activeEffects(unit, round).flatMap(effect => effect.stats || [])
      .filter(([stat]) => stat === index).map(([,value]) => value);
    return (1 + Math.max(0, ...changes) / 100) * (1 + Math.min(0, ...changes) / 100);
  }

  function applySkillHeal(team, source, target, amount, round){
    const block = Math.max(0, ...activeEffects(source, round).map(effect => effect.healBlock || 0),
      ...activeEffects(target, round).map(effect => effect.healBlock || 0));
    return healTeam(team, Math.floor(amount * (100 - block) / 100));
  }

  function dispel(unit, round){
    const effect = unit.effects.filter(e => e.positive && e.end >= round).sort((a,b) => b.end - a.end)[0];
    if (effect) unit.effects.splice(unit.effects.indexOf(effect), 1);
  }

  function effectChance(power, hard){
    power += 1e-9;
    const tier = power < 60 ? 0 : power < 80 ? 1 : power < 100 ? 2 : power < 120 ? 3 : 4;
    return (hard ? [20,15,10,5,3] : [30,25,20,15,10])[tier] / 100;
  }


  const moveInterferesWithItem = move => move?.secondary?.knockOff || move?.secondary?.stealItem || move?.secondary?.eatBerry;

  function applySecondary(move, context){
    const {a,d,round,main,first,power,random,logs,attacker,ev} = context;
    const effect = move.secondary;
    if (!effect || (!main && !effect.allTargets)) return;
    if (move.id === 252 && !first || move.id === 403 && a.roundStats[5] <= d.roundStats[5]
        || move.id === 556 && d.acted || move.id === 914 && !d.effects.some(e => e.start === round + 1
          && (e.stats ?? e.abilityStats)?.some(([,value]) => value > 0))) return;
    const originalChance = effect.chance == null ? effectChance(power,effect.hard) : effect.chance / 100;
    const chance = abilityId(a,round) === 32 && !move.maxMove ? Math.min(.75,originalChance+.10) : originalChance;
    if (random() >= chance) return;
    const target = effect.self ? a : d;
    if (effect.randomStatus){
      const status = effect.randomStatus[Math.floor(random() * effect.randomStatus.length)];
      const dot = HARD_STATUS[status] ? 0 : 5;
      applyStatus(d, move, round, status, dot ? 2 : 1, dot, logs);
    }
    if (effect.status === 'toxic') applyToxic(target, move, round, logs);
    else if (effect.status) applyStatus(target, move, round, effect.status, effect.turns, effect.dot, logs,{self:effect.self});
    if (effect.stats) changeStats(target, move, round, effect.turns, effect.stats, logs,!effect.self);
    if (effect.healBlock) addEffect(d, move, round, effect.turns, {healBlock:effect.healBlock});
    if (effect.dispel) dispel(d, round);
    if (!ev.dmg || a.side === d.side) return;
    if (effect.knockOff && canInterfereWithItem(a,d,round,logs)){
      const item = clearHeldItem(d,round);
      logs.push(trigger(d,item,'道具被打掉，本场战斗失效','break'));
    }
    if (effect.stealItem && !a.item && transferableAbilityItem(d) && canInterfereWithItem(a,d,round,logs)){
      stealHeldItem(a,d,round,logs);
    }
    if (effect.eatBerry && isBerry(d.item) && canInterfereWithItem(a,d,round,logs)){
      const berry = d.item;
      consumeBerry(d);
      logs.push({...trigger(d,berry,'树果已被消耗','break'),consumed:true,i:d.i});
      ev.healDmg += applySkillHeal(attacker, a, a, percentOf(ev.dmg, effect.eatBerry), round);
    }
  }

  function moveHitCount(move,a,round,random){
    if (!move.randomHits) return move.hits || 1;
    if (abilityId(a,round) === 92) return 4;
    if (effectOf(a) === 'multiHitMinimum') return 4 + Math.floor(random()*2);
    const [min,max] = move.randomHits;
    return min + Math.floor(random()*(max-min+1));
  }

  function targetPower(move, a, d, team, round, hits){
    let power = (move.power || 0) * hits;
    switch (move.id){
      case 57: if (d.charging?.move.id === 291) power *= 1.2; break;
      case 67: if (abilityWeight(d,round) >= abilityWeight(a,round) * 1.25) power = 110;
        else if (abilityWeight(d,round) > abilityWeight(a,round)) power = 80; break;
      case 205: case 210: power *= 1 + Math.min(2, a.combo) * .5; break;
      case 263: if (ailment(a, round, 'burn', 'poison', 'toxic', 'paralyze')) power = 100; break;
      case 282: if (removableHeldItem(d)) power *= 1.5; break;
      case 323: power = Math.max(60, 130 * team.hp / team.max); break;
      case 360: if (a.roundStats[5] <= d.roundStats[5] * .5) power = 115; else if (a.roundStats[5] <= d.roundStats[5] * .75) power = 85; break;
      case 371: if (d.acted) power = 90; break;
      case 474: if (ailment(d, round, 'poison', 'toxic')) power = 110; break;
      case 484: if (abilityWeight(a,round) >= abilityWeight(d,round) * 1.5) power = 120;
        else if (abilityWeight(a,round) >= abilityWeight(d,round) * 1.25) power = 90; break;
      case 506: if (abilityId(d,round) === 213 || ailment(d, round, 'burn', 'poison', 'toxic', ...Object.keys(HARD_STATUS))) power = 110; break;
      case 512: if (!a.item) power = 100; break;
    }
    return Math.round(power * 2) / 2;
  }

  function skillAttackFactor(a, options, round){
    const {type, firstTarget} = options;
    let bonus = 0;
    for (const effect of activeEffects(a, round)){
      if (!effect.attack || (effect.attackType && effect.attackType !== type) || (effect.used && !effect.usedThisCast)) continue;
      bonus = Math.max(bonus, effect.attack);
      if (effect.oneHit && firstTarget){ effect.used = true; effect.usedThisCast = true; }
    }
    return 1 + bonus / 100;
  }

  function skillGuard(d, team, move, type, physical, area, round){
    if (move?.id === 566 || move?.maxEffect === 'pierce') return {factor:1, shield:null, guard:null};
    const guards = activeEffects(d, round).filter(effect => effect.guard
      && (!effect.guardType || effect.guardType === type) && (!effect.guardClass || effect.guardClass === (physical ? 'physical' : 'special'))
      && (!effect.area || area) && !(move?.id === 280 && effect.guardClass === 'physical'));
    const shared = activeEffects(team, round);
    const guard = sharedGuard(team,round);
    const shield = shared.filter(e => e.shield > 0).sort((a,b) => b.shield - a.shield)[0];
    const charge = chargeGuard(d);
    const factor = (1 - Math.max(charge, 0, ...guards.map(e => e.guard)) / 100) * (1 - (guard?.oneGuard || 0) / 100);
    return {factor, shield, guard};
  }

  function applyUtility(move, a, d, attacker, round, ev){
    const {itemTriggers:logs} = ev;
    if (move.terrain){
      setEnvironment(a.world,'terrain',move.terrain,round+1,move.terrainTurns);
      return;
    }
    if (WEATHER_MOVES[move.id]){
      setEnvironment(a.world,'weather',WEATHER_MOVES[move.id],round+1,move.id === 883 ? 3 : 4,
        move.id === 883 ? .15 : .25, move.id === 201 ? SAND_MOVE_DAMAGE : undefined);
      return;
    }
    const add = (unit, turns, effect) => addEffect(unit, move, round, turns, effect);
    const team = (turns, effect, filter = () => true) => attacker.units.filter(filter)
      .forEach(unit => add(unit, turns, {...effect, positive:true}));
    const typed = type => unit => unit.c.types.includes(type);
    const onGround = unit => grounded(unit,round);
    const stats = (changes, turns, targets = attacker.units) => targets.forEach(unit => changeStats(unit, move, round, turns, changes, logs));
    const heal = (target, pct) => { ev.healDmg += applySkillHeal(attacker, a, target, percentOf(target.hpStat, pct), round); };
    const status = (target, value, turns, amount) => applyStatus(target, move, round, value, turns, amount, logs,{self:target === a});
    const teamGuard = (guard, turns, effect = {}, filter) => team(turns, {guard,...effect}, filter);
    switch (move.id){
      case 14: stats([[1,15]],3); break;
      case 47: case 79: case 95: status(d,'sleep',1); break;
      case 86: status(d,'paralyze',1); break;
      case 92: applyToxic(d,move,round,logs); break;
      case 97: case 397: stats([[5,15]],2); break;
      case 105: heal(a,35); break;
      case 109: case 186: status(d,'confuse',1); break;
      case 113: teamGuard(20,5,{guardClass:'special'}); break;
      case 115: teamGuard(20,5,{guardClass:'physical'}); break;
      case 694:
        if (weatherAt(a.world,round) === 'snow') teamGuard(20,5);
        else ev.actionText += ' · 需要雪天';
        break;
      case 116: team(3,{critBonus:15}); break;
      case 156:
        if (attacker.hp >= attacker.max || activeEffects(a,round).some(e=>e.healBlock)
            || !status(a,'sleep',2)){
          ev.actionText += ' · 未能入睡';
          break;
        }
        heal(a,50);
        a.effects = a.effects.filter(e => !e.status || e.status === 'sleep' && e.start === round+1
          || ['recover','yawn','curse','nightmare'].includes(e.status));
        break;
      case 164:
        if (attacker.hp <= percentOf(a.hpStat,12)){
          ev.actionText += ' · 血量不足';
          break;
        }
        ev.recoilDmg = damageTeam(attacker,percentOf(a.hpStat,12));
        add(attacker,2,{shield:percentOf(a.hpStat,22)});
        break;
      case 171: if (abilityId(d,round) === 213 || ailment(d,round,'sleep')) status(d,'nightmare',1,16); break;
      case 174: ev.recoilDmg = damageTeam(attacker,percentOf(a.hpStat,12)); status(d,'curse',2,9); break;
      case 182: case 197: case 596: add(attacker,1,{oneGuard:move.id === 182 ? 40 : move.id === 197 ? 35 : 25, reflect:move.id === 596}); break;
      case 191: team(3,{attack:15,attackType:'ground'},onGround); break;
      case 204: stats([[1,-15]],2,[d]); break;
      case 219: team(3,{statusImmunity:['burn','poison','toxic'],controlWard:true}); break;
      case 236: case 355: heal(a,30); if (move.id === 355) add(a,1,{loseFlying:true}); break;
      case 261: status(d,'burn',3,6); break;
      case 268: team(1,{attack:30,attackType:'electric',oneHit:true}); stats([[4,10]],1); break;
      case 269: add(d,1,{taunt:true}); break;
      case 270: team(1,{attack:20,oneHit:true}); break;
      case 281: status(d,'yawn',1); break;
      case 319: stats([[4,-15]],2,[d]); break;
      case 334: stats([[2,15]],3); break;
      case 339: stats([[1,10],[2,10]],3); break;
      case 349: stats([[1,10],[5,10]],3); break;
      case 366: stats([[5,25]],3); break;
      case 377: add(d,3,{healBlock:50}); break;
      case 390: team(3,{poisonOnHit:true}); break;
      case 417: stats([[3,15]],3); break;
      case 432: dispel(d,round); stats([[5,-10]],1,[d]); break;
      case 469: teamGuard(25,3,{area:true}); break;
      case 483: team(5,{attack:15,attackType:'bug',guard:20},typed('bug')); break;
      case 601: stats([[3,15],[4,15]],3); break;
      case 608: stats([[1,-10]],2,[d]); break;
      case 676: heal(d,15); break;
      case 913: team(3,{critBonus:10},unit=>!unit.c.types.includes('dragon')); team(3,{critBonus:15},typed('dragon')); break;
    }
  }

  const maxMoveReady = (unit,round) => round <= unit.dynamaxUntil && round >= unit.maxReadyRound
    && Object.hasOwn(GMAX_MOVES,unit.c.formKey);

  function moveForRound(unit, team, round){
    const effects = activeEffects(unit,round);
    const taunted = effects.some(effect => effect.taunt);
    if (maxMoveReady(unit,round)){
      const max = maxMoveFor(unit);
      return taunted && max.damageClass === 'status' ? null : max;
    }
    if (unit.charging?.round === round) return unit.charging.move;
    if (unit.locked?.round === round) return unit.locked.move;
    if (abilityId(unit,round) === 54 && unit.abilityState.loafRound === round) return null;
    const z = unit.zMove;
    if (z && !unit.zUsed && effectOf(unit) === 'zMove' && !(taunted && z.damageClass === 'status')){
      return z.strongerDamageClass && unit.roundStats[1] > unit.roundStats[3] ? {...z,damageClass:'physical'} : z;
    }
    if (abilityId(unit,round) === 255 && unit.abilityState.lockedSkill === 0) return null;
    const move = unit.skill;
    if (!move || unit.delayedHit || round < unit.readyRound || move.id === 252 && round !== 1) return null;
    if (effects.some(effect=>effect.seal || effect.torment && unit.lastMove === `skill:${move.id}`)) return null;
    if (taunted && move.damageClass === 'status' || team.hp === team.max && [105,156,236,355].includes(move.id)) return null;
    return move;
  }

  function settleAilments(unit, team, round, logs){
    const ticks = new Map();
    for (const effect of activeEffects(unit, round)){
      if (effect.status === 'yawn') applyStatus(unit, {name:effect.source}, round, 'sleep', 1, 0, logs,{fromFoe:effect.fromFoe});
      if (!effect.amount) continue;
      const pct = effect.amount + effect.increase * (round - effect.start);
      const group = effect.status === 'toxic' ? 'poison' : effect.status;
      const hpStat = effect.hpStat ??= unit.hpStat;
      const damage = percentOf(hpStat,pct);
      const strongest = ticks.get(group);
      if (!strongest || damage > strongest.damage || (damage === strongest.damage && pct > strongest.pct)){
        ticks.set(group, {...effect,pct,damage});
      }
    }
    let damage = 0;
    for (const effect of ticks.values()){
      const ability = abilityId(unit,round);
      if (ability === 98) continue;
      if (ability === 90 && ['poison','toxic'].includes(effect.status)){
        const healed = applySkillHeal(team,unit,unit,percentOf(unit.hpStat,Math.min(5,effect.pct)),round);
        if (healed) logs.push(abilityLog(unit,round,`回复 ${healed} HP`,'heal'));
        continue;
      }
      const amount = ability === 85 && effect.status === 'burn' ? percentOf(effect.hpStat,effect.pct * .5) : effect.damage;
      const dealt = damageUnit(unit,team,amount,round,logs);
      if (dealt) logs.push({...skillLog(unit,effect.source,`${STATUS_NAMES[effect.status]}损失 ${dealt} HP`,'recoil'),i:unit.i,status:effect.status});
      damage += dealt;
      if (!team.hp) break;
    }
    return damage;
  }

  function skillEvent(round, a, d, move, teams, kind, text){
    return {round, side:a.side, i:a.i, di:d.i, atkName:a.c.name, defName:d.c.name, moveName:move?.name || '',
      utility:true, actionText:text, dmg:0, healDmg:0, recoilDmg:0, itemTriggers:[], ...health(teams), ...kind};
  }

  function performTurn(round, act, d, teams, protection, random, delayed){
    const a = act.unit;
    if (a.exhausted && !delayed) return [];
    const attacker = teams[a.side], defender = teams[d.side];
    let move = act.move;
    if (!delayed && maxMoveReady(a,round)){
      // Finish an equipped move after a ready Max Move, without dropping its pending phase.
      if (a.charging?.round === round) a.charging.round++;
      if (a.locked?.round === round) a.locked.round++;
    }
    const forcedCharge = !delayed && a.charging?.round === round, forcedRepeat = !delayed && a.locked?.round === round;
    const blockedByAbility = !delayed && abilityActionBlocked(a,round,move);
    const blockingStatus = !delayed && !blockedByAbility && blockActionWithStatus(a,round);
    const blocked = blockedByAbility || blockingStatus?.status;
    if (forcedCharge) a.charging = null;
    if (forcedRepeat) a.locked = null;
    if (delayed) a.delayedHit = false;
    if (blocked){
      a.combo = 0;
      if (blockingStatus?.fromFoe) a.abilityState.controlBlockedRound = round;
      const ev = skillEvent(round,a,d,move,teams,{status:blocked},`${HARD_STATUS[blocked]}，本回合无法行动`);
      if (forcedCharge || forcedRepeat){
        const confused = forcedRepeat && move.id === 200 && applyStatus(a,move,round,'confuse',1,0,ev.itemTriggers,{self:true});
        a.readyRound = round + (confused ? 1 : move.cooldown ?? cooldownFor(move.power)) + 1;
      }
      return [ev];
    }
    if (!delayed && a.skill?.id === 210 && move?.id !== 210) a.combo = 0;
    if (move?.zMove) a.zUsed = true;
    const cast = move && !forcedCharge && !forcedRepeat && !delayed
      ? {castMoveId:move.id,...(move.tier >= 3 ? {castTier:move.tier,castType:move.type} : {})} : {};

    const sunny = [76,669].includes(move?.id) && (isSunny(weatherAt(a.world,round)) || abilityId(a,round) === 310);
    if (move?.charge && !forcedCharge && !delayed && !sunny){
      a.charging = {round:round+1, move};
      return [skillEvent(round,a,d,move,teams,cast,`${move.name} · 蓄力`)];
    }
    if (move?.id === 248 && !delayed){
      teams.delayed.push({at:round+2,a,d,move});
      a.delayedHit = true;
      return [skillEvent(round,a,d,move,teams,cast,`${move.name} · 将在第 ${round+2} 回合开始结算`)];
    }
    const failed = abilityBeforeMove(a,d,move,round)
      || (move?.id === 252 && round !== 1 ? '仅首回合可使用' : '')
      || ([389,909].includes(move?.id) && (d.acted || !d.isAttacking) ? '对手没有待执行的攻击' : '');
    if (failed){
      if (move?.maxMove) a.maxReadyRound = round + move.cooldown + 1;
      else if (move && !move.zMove) a.readyRound = round + (move.cooldown ?? cooldownFor(move.power)) + 1;
      return [skillEvent(round,a,d,move,teams,cast,`${move?.name ?? '行动'} · ${failed}`)];
    }
    const redirected = abilityRedirect(a,d,move,round);
    const healAlly = move?.id === 676 && attacker.hp <= attacker.max * .5;
    if (move?.damageClass === 'status' || healAlly){
      const healTarget = healAlly && adjacentAllies(a).sort((x,y)=>y.hpStat-x.hpStat)[0];
      d = healAlly ? healTarget ?? a : redirected;
      const ev = skillEvent(round,a,d,move,teams,cast,move.name);
      const foeTarget = move.target === 'foe';
      if (move.maxMove) a.maxReadyRound = round + move.cooldown + 1;
      else if (!move.zMove) a.readyRound = round + move.cooldown + 1;
      if (foeTarget && move.id === 86 && chosenAttack(a,d,move,round).mult === 0){
        ev.actionText += ' · 属性免疫';
        return [ev];
      }
      if (move.maxMove) applyMaxEffect(move,a,d,attacker,defender,round,ev,random);
      else if (move.zMove) applyZEffect(move,a,d,round,ev);
      else if (healAlly && !healTarget) ev.actionText += ' · 无相邻队友';
      else if (!abilityBlocksUtility(a,d,move,round,ev)){
        const prepared = {...move,abilitySource:a,ignoreAbility:suppressesTargetAbility(a,d,round,move)};
        applyUtility(prepared,a,d,attacker,round,ev);
      }
      if (battleContinues(teams)) abilityAfterMove(a,d,move,round,ev,random);
      Object.assign(ev,health(teams));
      if (ev.healDmg) ev.actionText += ` · 回复 ${ev.healDmg} HP`;
      if (ev.recoilDmg) ev.actionText += ` · 损失 ${ev.recoilDmg} HP`;
      return [ev];
    }

    const targets = [redirected];
    if (move?.friendlyArea){
      targets.push(...defender.units.filter(unit=>unit!==redirected),...attacker.units.filter(unit=>unit!==a));
    } else if (move?.extraTargets){
      targets.push(...defender.units.filter(unit => unit !== d && (move.target === 'all' || Math.abs(unit.i - d.i) === 1)).slice(0,move.extraTargets));
    }
    const hits = move ? moveHitCount(move,a,round,random) : 1;
    const powers = targets.map(target => move ? targetPower(move,a,target,attacker,round,hits) : 0);
    // The existing extra-target power weights determine cooldown and secondary-effect odds.
    const totalPower = powers.reduce((sum,power,i) => sum + power * (i ? move.extraPower : 1),0)
      * (move?.fixedCrit ? 1.5 : 1);
    const extraDamageMultiplier = move?.target === 'all' ? 0.50 : 0.30;
    const continues = move?.id === 200 && !forcedRepeat;
    if (continues) a.locked = {round:round+1,move};
    else if (move?.maxMove) a.maxReadyRound = round + move.cooldown + 1;
    else if (move && !move.zMove) a.readyRound = round + (move.id === 210 ? move.cooldown : cooldownFor(totalPower)) + 1;
    act.items = act.items || [];
    const events = [];
    for (const effect of a.effects) effect.usedThisCast = false;
    a.attackBonusApplied = false;
    const first = move && !a.skillHit;
    const castState = {lifeOrbRecoil:false};
    for (let i=0; i<targets.length; i++){
      if (!battleContinues(teams)) break;
      const target = targets[i];
      const ev = attackEvent(round,act,target,attacker,teams[target.side],target.side === a.side ? 0 : protection[target.side],random,
        {power:powers[i],totalPower,damageMultiplier:i ? extraDamageMultiplier : 1,main:i===0,area:targets.length>1,first,teams,castState});
      if (!events.length) Object.assign(ev,cast);
      events.push(ev);
    }
    const last = events.at(-1);
    if (last && move){
      const connected = events.some(ev => ev.shieldType !== 'immune');
      if (connected){
        if (move.maxMove && defender.hp && attacker.hp) applyMaxEffect(move,a,d,attacker,defender,round,last,random);
        if (move.zMove && defender.hp && attacker.hp) applyZEffect(move,a,redirected,round,last);
        if (!move.maxMove && !move.zMove) a.skillHit = true;
        if (move.selfDrop) changeStats(a,move,round,move.selfDrop.turns,move.selfDrop.stats,last.itemTriggers,false);
      }
      const recovery = move.recover ? 'recover' : forcedRepeat && move.id === 200 ? 'confuse' : '';
      if (recovery && applyStatus(a,move,round,recovery,1,0,last.itemTriggers,{self:true})) a.readyRound = round + 2;
      if (move.hpCost) last.recoilDmg += damageTeam(attacker, percentOf(a.hpStat,move.hpCost));
      if (move.selfFaint){
        a.exhausted = true;
        last.itemTriggers.push(skillLog(a,move.name,'自身倒下，退出剩余回合的行动','recoil'));
      }
      if (move.id === 205 && connected && a.combo < 2) a.locked = {round:round+1,move};
      if (move.id === 205 && (!connected || a.combo === 2)) a.combo = -1;
      if (move.id === 205 || move.id === 210) a.combo = connected ? a.combo+1 : 0;
      Object.assign(last,health(teams));
    }
    if (last && battleContinues(teams)) abilityAfterMove(a,d,move,round,last,random);
    return events;
  }
