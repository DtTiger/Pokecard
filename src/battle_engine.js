  /* ---- 战斗模拟 ---- */
  function seededRandom(seed){
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let roll = Math.imul(state ^ (state >>> 15), state | 1);
      roll ^= roll + Math.imul(roll ^ (roll >>> 7), roll | 61);
      return ((roll ^ (roll >>> 14)) >>> 0) / 4294967296;
    };
  }
  const fractionOf = (hp, fraction) => Math.max(1, Math.floor(hp * fraction));
  const effectOf = unit => unit.exhausted
    || battleMechanicItem(unit.item) && (unit.megaForm || unit.dynamaxUntil !== undefined)
    || abilityId(unit,unit.world?.round ?? 1) === 103 && !battleMechanicItem(unit.item)
    ? undefined : unit.item?.effectType;
  const itemValue = (item, fallback) => {
    const value = Number(item?.effectValue);
    return item?.effectValue != null && Number.isFinite(value) ? value : fallback;
  };
  const trigger = (unit, item, text, kind) => ({side: unit.side, who: unit.c.name, name: item.name, text, kind});
  const health = teams => ({meHp: teams.me.hp, foeHp: teams.foe.hp});
  const damageTeam = (team, amount) => {
    const dealt = Math.min(team.hp, amount);
    team.hp -= dealt;
    return dealt;
  };
  const chargeGuard = unit => unit.charging?.move.chargeGuard ? 25 : 0;
  const sharedGuard = (team,round) => activeEffects(team,round)
    .filter(effect=>effect.oneGuard && !effect.used)
    .sort((a,b)=>b.oneGuard-a.oneGuard)[0];
  function damageUnit(unit,team,amount,round,logs){
    if (amount <= 0 || !team.hp) return 0;
    const guard = sharedGuard(team,round);
    if (guard){
      guard.used = true;
      logs.push(skillLog(unit,guard.source,`首次伤害降低 ${guard.oneGuard}%`,'guard'));
    }
    const factor = (1-chargeGuard(unit)/100)*(1-(guard?.oneGuard ?? 0)/100);
    return damageTeam(team,Math.max(1,Math.floor(amount*factor+1e-9)));
  }
  const healTeam = (team, amount) => {
    if (!team.hp) return 0;
    const healed = Math.min(team.max - team.hp, amount);
    team.hp += healed;
    return healed;
  };

  /*__BATTLE_MOVES__*/
  /*__BATTLE_DYNAMAX__*/
  /*__BATTLE_Z_MOVES__*/
  /*__BATTLE_FIELD__*/
  /*__BATTLE_ABILITIES__*/
  function combatTeam(mons, level, side){
    const max = hpFor(level, mons);
    const scale = hpScale(level);
    const units = mons.map((c, i) => {
      const skill = c.skill || moveInfo(c.skillKey);
      const heldItem = c.item || itemInfo(c.itemKey);
      const item = battleItemRestriction(c,heldItem,skill) ? null : heldItem;
      const unit = {c,baseCard:c,i,side,item,skill,weakness:false,effects:[],readyRound:1,maxReadyRound:1,skillHit:false,combo:0,
                    hpStat:battleHpStat(c) * scale, repeat:0, lastMove:'', guardedOnce:false,
                    abilityCounts:{}, abilityState:{}};
      return unit;
    });
    for (const unit of units){
      const move = effectOf(unit) === 'zMove' && zMoveFor(unit.c);
      if (!move) continue;
      unit.zMove = {target:'foe',tier:5,zMove:true,...move};
      break;
    }
    return {max, hp:max, scale, units, effects:[]};
  }

  function formChanges(round, units, teams, random){
    const events = [];
    for (const unit of units){
      const team = teams[unit.side], base = unit.baseCard;
      const canTransform = round === 1 && canBattleTransform(base) && !unit.megaForm && unit.dynamaxUntil === undefined;
      const skillMega = megaMoveForm(base,unit.skill);
      const megaForms = canTransform && !team.megaUsed && (skillMega || effectOf(unit) === 'megaEvolution')
        ? base.megaForms?.filter(form => isMegaCandidate(base,form) && (!skillMega || form.id === skillMega)) : [];
      const mega = Boolean(megaForms?.length);
      const dynamax = !mega && canTransform && !team.dynamaxUsed && effectOf(unit) === 'battleEvolution'
        && isDynamaxCandidate(base,base.evolution);
      if (!dynamax && !mega && unit.dynamaxUntil !== round - 1) continue;
      const previousMax = team.max;
      let form;
      if (dynamax){
        form = base.evolution;
        team.dynamaxUsed = true;
        unit.dynamaxUntil = round + DYNAMAX_TURNS - 1;
        unit.c = {...base,name:form.name,formKey:form.formKey,types:form.types,stats:form.stats,base:form.base};
        unit.hpStat = form.stats[0] * 2 * team.scale;
      } else if (mega){
        form = megaForms[megaForms.length === 1 ? 0 : Math.floor(random() * megaForms.length)];
        team.megaUsed = true;
        unit.megaForm = form;
        unit.c = {...base,id:form.id,baseId:base.id,name:form.name,formKey:form.formKey,
          formType:form.formType,types:form.types,stats:form.stats,base:form.base,ability:form.ability};
        unit.hpStat = battleHpStat(unit.c) * team.scale;
      } else {
        unit.dynamaxUntil = undefined;
        unit.abilityState.justReverted = round;
        unit.c = base;
        unit.hpStat = battleHpStat(base) * team.scale;
      }
      team.max = Math.max(1,Math.round(team.units.reduce((sum,member)=>sum + member.hpStat,0)));
      team.hp = form ? Math.max(1,team.hp + team.max - previousMax)
        : Math.max(1,Math.round(team.hp * team.max / previousMax));
      const name = unit.c.name;
      events.push({round,side:unit.side,i:unit.i,itemTriggers:[],...health(teams),
        maxHp:{me:teams.me.max,foe:teams.foe.max},
        form:{active:!!form,name,key:form?.key || '',level:unit.c.level,type:mega ? 'mega' : 'gmax',
          remaining:dynamax ? DYNAMAX_TURNS : 0}});
    }
    return events;
  }

  function combatStat(unit, index, items, round, ignoreStages = false){
    let value = unit.c.stats[index];
    const add = (item, factor, text, kind) => {
      value *= factor;
      items.push(trigger(unit, item, text, kind));
    };
    if (boosterStat(unit) === index){
      const boost = index === 5 ? 1.5 : itemValue(unit.item,1.3);
      add(unit.item,boost,`${STAT_CN[index]}为 ${percent(boost)}`,index === 5 ? 'order' : index % 2 ? 'boost' : 'guard');
    }
    if (unit.weakness && (index === 1 || index === 3)) value *= 1.5;
    const effect = effectOf(unit);
    const openingStat = {firstAttack:1,firstSpecial:3,firstDefense:2,firstSpecialDefense:4,firstSpeed:5};
    if (round === 1 && openingStat[effect] === index) add(unit.item,itemValue(unit.item,1),`${STAT_CN[index]} 首轮提高`,index === 5 ? 'order' : index % 2 ? 'boost' : 'guard');
    if ((index === 1 && (effect === 'attackMultiplier' || effect === 'lifeOrb'))
        || (index === 3 && (effect === 'specialAttackMultiplier' || effect === 'lifeOrb'))
        || ((index === 1 || index === 3) && effect === 'lastAttackBoost')){
      add(unit.item,itemValue(unit.item,1),`${STAT_CN[index]} 提高`,'boost');
    }
    if (effect === 'roundAttackGrowth' && round>1 && (index===1 || index===3)){
      add(unit.item,1+(round-1)*itemValue(unit.item,.05),`${STAT_CN[index]} 累计提高 ${(round-1)*5}%`,'boost');
    }
    if (effect === 'slowDefenseBoost'){
      if (index===2 || index===4) add(unit.item,itemValue(unit.item,1.4),`${STAT_CN[index]} 提高40%`,'guard');
      if (index===5) add(unit.item,.8,'速度降低20%','order');
    }
    if ((index === 1 && effect === 'choiceAttackMultiplier') || (index === 3 && effect === 'choiceSpAttackMultiplier')){
      const factor = itemValue(unit.item, 1.5);
      add(unit.item, factor, `${STAT_CN[index]}为 ${percent(factor)}`, 'boost');
    }
    if ((index === 4 && effect === 'assaultVest') || ((index === 2 || index === 4) && effect === 'eviolite')){
      const factor = itemValue(unit.item, 1.5);
      add(unit.item, factor, `${STAT_CN[index]}为 ${percent(factor)}`, 'guard');
    }
    if (index === 5 && (effect === 'choiceSpeedMultiplier' || effect === 'ironBall')){
      const factor = itemValue(unit.item, effect === 'ironBall' ? 0.5 : 1.5);
      add(unit.item, factor, `速度为 ${percent(factor)}`, 'order');
    }
    return value * (ignoreStages ? 1 : skillStatFactor(unit,index,round))
      * abilityStatFactor(unit,index,round) * environmentStatFactor(unit,index,round);
  }

  function refreshCombatStats(unit,round){
    unit.statTriggers = unit.c.stats.map(()=>[]);
    unit.roundStats = unit.c.stats.map((base,index)=>index===0 ? base : combatStat(unit,index,unit.statTriggers[index],round));
  }

  function actionOrder(units, teams, firstSide, random, round){
    for (const unit of units){
      // Resolve all stat-changing effects together before anyone takes an action.
      unit.effects = unit.effects.filter(effect => effect.end >= round);
      refreshCombatStats(unit,round);
      unit.planned = moveForRound(unit,teams[unit.side],round);
      unit.isAttacking = unit.planned?.damageClass !== 'status' && (!unit.planned?.charge || unit.charging?.round === round)
        && !(unit.planned?.id === 676 && teams[unit.side].hp <= teams[unit.side].max * .5)
        && !unit.exhausted && !abilityActionBlocked(unit,round)
        && !activeEffects(unit,round).some(effect => HARD_STATUS[effect.status]);
      unit.acted = false;
    }
    return units.map(unit => {
      const target = units.find(other => other.side !== unit.side && other.i === unit.i);
      const move = unit.planned, conditional = move?.id === 389 || move?.id === 909;
      const speedBonus = conditional && !target?.isAttacking ? 0 : (move?.speedBonus || 0);
      const speed = unit.roundStats[5] * (1 + speedBonus / 100) * abilitySpeedFactor(unit,target,move,round,random);
      const items = unit.statTriggers[5];
      const effect = effectOf(unit);
      let precedence = 0;
      if (effect === 'actFirstChance' && random() < itemValue(unit.item, 0.2)){
        precedence = 1;
        items.push(trigger(unit, unit.item, '优先行动', 'order'));
      } else if (effect === 'actLast'){
        precedence = -1;
        items.push(trigger(unit, unit.item, '延后行动', 'order'));
      }
      const last = effect === 'lastAttackBoost' || abilityMovesLast(unit,move,round);
      if (effect === 'lastAttackBoost') items.push(trigger(unit,unit.item,'最后行动','order'));
      else if (last) items.push(abilityLog(unit,round,'最后行动','order'));
      return {unit, items, move, speed, precedence, last, tie: hashStr(String(unit.c.key ?? unit.c.id ?? ''))};
    }).sort((a, b) => Number(a.last)-Number(b.last) || b.precedence - a.precedence || b.speed - a.speed
      || a.tie - b.tie || Number(b.unit.side === firstSide) - Number(a.unit.side === firstSide) || a.unit.i - b.unit.i);
  }

  function chosenAttack(a, d, move, round){
    const types = abilityAttackTypes(a,move,round);
    const effects = activeEffects(d,round);
    const targetTypes = effects.some(effect => effect.loseFlying) ? d.c.types.filter(type => type !== 'flying') : d.c.types;
    const gravity = effects.some(effect=>effect.gravity);
    const groundArmed = effectOf(d) === 'ironBall' || gravity;
    const airborne = effectOf(d) === 'groundImmunityUntilHit' && !gravity;
    const choices = types.map(type => {
      let against = type === 'ground' && groundArmed ? targetTypes.filter(t => t !== 'flying') : targetTypes;
      if (['normal','fighting'].includes(type) && [113,299].includes(abilityId(a,round))) against = against.filter(t=>t !== 'ghost');
      return {type,mult:type === 'ground' && airborne ? 0 : typeMultiplier(type,against)};
    });
    return choices.reduce((best, pick) => !best || pick.mult > best.mult ? pick : best, null) || {type: '', mult: 1};
  }

  function halfHpBerry(unit, team, items, atEnd = false){
    const effect=effectOf(unit);
    const round = unit.world?.round ?? 1;
    const ability = abilityId(unit,round);
    const baseThreshold = effect === 'healAtFortyHp' ? 40 : effect === 'healAtHalfHp' ? 50 : 0;
    const threshold = baseThreshold && (baseThreshold + (ability === 82 ? 15 : 0)) / 100;
    if (!team.hp || team.hp > team.max*threshold) return 0;
    if (unit.abilityState.fruitReady > round || unit.abilityState.fruitDeferred === round && !atEnd) return 0;
    const blocker = opponentTeam(unit)?.units.find(other=>[127,266,267].includes(abilityId(other,round)));
    if (blocker && !atEnd && abilityUse(blocker,'unnerve')){
      unit.abilityState.fruitDeferred = round;
      return 0;
    }
    const item = unit.item;
    consumeBerry(unit);
    const amount = healTeam(team, fractionOf(unit.hpStat, itemValue(item, 0.25) * (ability === 247 ? 1.25 : 1)))
      + (ability === 167 && abilityUse(unit,'cheekPouch') ? healTeam(team,percentOf(unit.hpStat,8)) : 0);
    items.push({...trigger(unit, item, `回复 ${amount} HP · 树果已消耗`, 'heal'), consumed:true,i:unit.i});
    afterAbilityBerry(unit,round,amount);
    return amount;
  }

  function clearHeldItem(unit,round){
    const item = unit.item;
    unit.abilityState.itemOwner = null;
    unit.abilityState.itemExpires = null;
    unit.abilityState.virtualFruit = false;
    unit.item = null;
    if (unit.roundStats) refreshCombatStats(unit,round);
    return item;
  }

  function consumeBerry(unit){
    const owner = unit.abilityState.itemOwner ?? unit;
    if (unit.item?.key === 'sitrus-berry' && !unit.abilityState.virtualFruit){
      owner.consumedBerry = owner.c.itemKey || `${unit.item.cardId}:0`;
    }
    unit.abilityState.lastFruit = unit.item;
    clearHeldItem(unit,unit.world?.round ?? 1);
  }

  function halfHpBerries(team, items){
    return team.units.reduce((total, unit) => total + halfHpBerry(unit, team, items), 0);
  }

  const FIRST_HIT_GUARDS = {
    clearNegativeStages: '香草护佑',
    opponentStatDropImmunity: '稳住能力',
    entryHazardImmunity: '防护入场',
    powderAndWeatherImmunity: '防尘护佑'
  };

  function attackEvent(round, act, d, attacker, defender, protection, random, context){
    const a = act.unit;
    const move = act.move;
    const itemTriggers = act.items.slice();
    const physical = move ? move.damageClass === 'physical' :
      a.roundStats[1] * defenseMultiplier(d.roundStats[2]) >= a.roundStats[3] * defenseMultiplier(d.roundStats[4]);
    const attackIndex = move?.id === 776 ? 2 : physical ? 1 : 3;
    const defenseIndex = physical || move?.id === 473 ? 2 : 4;
    const source = move?.id === 492 ? d : a;
    const {type: atkType, mult} = chosenAttack(a, d, move, round);
    const stab = !!move && a.c.types.includes(atkType);
    const moveName = move?.name || (physical ? '普通攻击' : '普通特攻');
    const ev = {
      round, side: a.side, defSide: d.side, i: a.i, di: d.i, atkName: a.c.name, defName: d.c.name, atkType, moveName,
      physical, atk:abilityId(d,round) === 109 && source === a ? combatStat(a,attackIndex,[],round,true) : source.roundStats[attackIndex],
      def:abilityId(a,round) === 109 ? combatStat(d,defenseIndex,[],round,true) : d.roundStats[defenseIndex], mult, stab, crit:false,
      power:context.power,
      theoreticalDamage: 0, itemReduction: 0, defReduction: 0, protection, guarded: false, shieldType: '',
      itemTriggers, recoilDmg: 0, healDmg: 0, reflectDmg: 0, targetHealDmg: 0, dmg: 0
    };
    const record = (unit, text, kind, item = unit.item) => itemTriggers.push(trigger(unit, item, text, kind));
    const result = () => ({...ev, ...health(context.teams)});
    const attackEffect = effectOf(a), defendEffect = effectOf(d);
    const heldByDefender = d.item;
    const moveKey = move ? `skill:${move.id}` : `basic:${atkType}:${physical}`;
    if (context.main){
      a.repeat = a.lastMove === moveKey ? a.repeat + 1 : 0;
      a.lastMove = moveKey;
    }

    const ability = attackAbilities(a,d,move,atkType,mult,physical,round,context,random,itemTriggers);
    if (ability.immune || mult === 0 || (move && weatherBlocksDamage(a.world,atkType,round))){
      ev.targetHealDmg = ability.absorbed ?? 0;
      ev.shieldType = 'immune';
      ev.guarded = true;
      if (atkType === 'ground' && defendEffect === 'groundImmunityUntilHit') record(d, '免疫地面属性攻击', 'guard');
      return result();
    }
    itemTriggers.push(...source.statTriggers[attackIndex], ...d.statTriggers[defenseIndex]);
    const powerFactor = 0.5 + context.power / 100;
    const isFirstHit = !a.attackBonusApplied;
    let damage = ev.atk * mult * powerFactor * (stab ? 1.15 : 1)
      * skillAttackFactor(a,{type:atkType,firstTarget:isFirstHit},round)
      * environmentDamageFactor(a,d,atkType,round) * ability.attack;
    a.attackBonusApplied = true;
    const amplify = factor => {
      damage *= factor;
      record(a, `伤害为 ${percent(factor)}`, 'boost');
    };
    switch (attackEffect){
      case 'physicalDamageMultiplier': if (physical) amplify(itemValue(a.item, 1.1)); break;
      case 'specialDamageMultiplier': if (!physical) amplify(itemValue(a.item, 1.1)); break;
      case 'typeDamageMultiplier': if (a.item.effectTypeFilter === atkType) amplify(itemValue(a.item, 1.2)); break;
      case 'superEffectiveDamageMultiplier': if (mult > 1) amplify(itemValue(a.item, 1.2)); break;
      case 'repeatMoveDamageStep':
        if (a.repeat) amplify(Math.min(2, Number((1 + a.repeat * itemValue(a.item, 0.2)).toFixed(4))));
        break;
    }
    const stage = Math.max(0, Math.min(3, Math.floor(itemValue(a.item, 1))));
    const itemCrit = attackEffect === 'criticalStage' ? [1 / 24, 1 / 8, 1 / 2, 1][stage] : 0;
    const skillCrit = activeEffects(a,round).reduce((sum,effect) => sum + (effect.critBonus || 0),0) / 100;
    const moveCrit = !move?.critMainOnly || context.main ? (move?.critChance || 0) / 100 : 0;
    const critTotal = move?.currentHpFraction ? 0 : .05 + itemCrit + moveCrit + skillCrit + ability.crit;
    const critChance = Math.min(1,critTotal);
    const critReduction = defendEffect === 'incomingCritReduction' && !move?.bypassCritGuard
      ? itemValue(d.item,.1) : 0;
    const adjustedCrit = Math.max(0,Math.min(1,critTotal - critReduction));
    const critRoll = !move?.fixedCrit && critChance > 0 && adjustedCrit < 1 ? random() : 0;
    const wouldCrit = !!move?.fixedCrit || critRoll < adjustedCrit;
    ev.crit = !ability.critImmune && wouldCrit;
    if (ability.critImmune && wouldCrit) itemTriggers.push(abilityLog(d,round,'阻止本次暴击','guard'));
    else if (!ev.crit && critReduction && critRoll < critChance) record(d, '阻止本次暴击', 'guard');
    if (ev.crit){
      damage *= 1.5;
      if (abilityId(a,round) === 97) damage *= 1.10;
    }

    if (move?.currentHpFraction) damage = defender.hp * move.currentHpFraction;
    damage *= context.damageMultiplier;
    ev.theoreticalDamage = damage;
    let itemDefense = 1;
    let itemGuard = itemTriggers.some(t => t.side === d.side && t.kind === 'guard');
    const mitigate = (unit, factor, text) => {
      itemDefense *= factor;
      itemGuard = true;
      record(unit, text, 'guard');
    };
    const screen = round <= 5 && defender.units.find(unit=>['lightClay','screenDuration'].includes(effectOf(unit)));
    if (screen) mitigate(screen,0.88,'全队减伤 12%');
    if (defendEffect==='firstSuperEffectiveGuard' && mult>1 && !d.guardedOnce){
      mitigate(d,itemValue(d.item,.5),'首次效果绝佳伤害减半');
      d.guardedOnce=true;
    }
    if (defendEffect === 'typeResistMultiplier' && d.item.effectTypeFilter === atkType && (mult > 1 || atkType === 'normal')){
      mitigate(d, itemValue(d.item, 0.5), '减半该属性伤害');
      consumeBerry(d);
    }
    const firstHitGuard = FIRST_HIT_GUARDS[defendEffect] && !d.guardedOnce;
    if (firstHitGuard){
      mitigate(d, 0.9, `${FIRST_HIT_GUARDS[defendEffect]} · 首次受击减伤 10%`);
      d.guardedOnce = true;
    }

    ev.itemReduction = 1 - itemDefense;
    const defenseFactor = move?.currentHpFraction ? 1 : defenseMultiplier(ev.def);
    ev.defReduction = 1 - defenseFactor;
    const afterItem = damage * itemDefense;
    const afterDefense = afterItem * defenseFactor;
    const {factor,shield,guard} = skillGuard(d,defender,move,atkType,physical,context.area,round);
    const guardFactor = ability.avoidGuard ? 1 - (1-factor)*(ability.id === 308 ? .4 : .5) : factor;
    const finalDamage = afterDefense * (1 - protection / PROTECTION_SCALE) * guardFactor * ability.guard;
    // Keep floating-point noise from turning a mathematically integral hit into one point less.
    let hit = finalDamage > 0 ? Math.max(1, Math.floor(finalDamage + 1e-9)) : 0;
    if (guard && hit){
      guard.used = true;
      itemTriggers.push(skillLog(d,guard.source,`抵挡 ${guard.oneGuard}% 的直接伤害`,'guard'));
    }
    if (shield && hit){
      const absorbed = Math.min(hit,shield.shield);
      shield.shield -= absorbed;
      hit -= absorbed;
      itemTriggers.push(skillLog(d,shield.source,`吸收 ${absorbed} HP`,'guard'));
    }
    if (move?.id === 206) hit = Math.min(hit,Math.max(0,defender.hp-1));
    if (hit >= defender.hp){
      const sash = defendEffect === 'surviveAtFullHp' && defender.hp === defender.max;
      const band = defendEffect === 'surviveLethalHitChance' && random() < itemValue(d.item, 0.1);
      const sturdy = !sash && !band && !suppressesTargetAbility(a,d,round,move) && abilitySturdy(d,defender,round,itemTriggers);
      if (sash || band || sturdy){
        hit = defender.hp - 1;
        if (!sturdy) record(d, '承受致命一击，保留 1 HP', 'guard');
        itemGuard = true;
        if (sash) clearHeldItem(d,round);
      }
    }
    ev.guarded = itemGuard || 1 - defenseFactor * itemDefense >= 0.30 || mult <= 0.5;
    ev.shieldType = itemGuard ? 'item' : mult <= 0.5 ? 'resist' : ev.guarded ? 'guard' : '';
    ev.dmg = damageTeam(defender, hit);

    const resolveSecondary = () => {
      if (!move || ability.suppressSecondary) return;
      const prepared = {...move,abilitySource:a,ignoreAbility:suppressesTargetAbility(a,d,round,move)};
      applySecondary(prepared,{a,d,round,...context,power:context.totalPower,random,logs:itemTriggers,attacker,ev});
    };
    if (defender.hp && moveInterferesWithItem(move)) resolveSecondary();
    const retainedItem = d.item && d.item === heldByDefender ? defendEffect : undefined;
    if (retainedItem === 'groundImmunityUntilHit'){
      record(d, '气球破裂', 'break');
      clearHeldItem(d,round);
    }
    if (retainedItem === 'clearNegativeStages' && firstHitGuard) clearHeldItem(d,round);
    if (retainedItem === 'weaknessPolicy' && mult > 1 && defender.hp){
      record(d, '攻击和特攻提高 50%', 'boost');
      d.weakness = true;
      clearHeldItem(d,round);
    }
    ev.targetHealDmg = halfHpBerries(defender, itemTriggers);

    if (ev.dmg > 0){
      const recoil = [69,98].includes(abilityId(a,round)) ? 0 : Number(move?.recoil) || 0;
      if (recoil > 0) ev.recoilDmg = damageTeam(attacker, fractionOf(ev.dmg, recoil / 100));
      if (attackEffect === 'lifeOrb' && !context.castState.lifeOrbRecoil){
        context.castState.lifeOrbRecoil = true;
        const lost = damageTeam(attacker, fractionOf(attacker.max, 0.05));
        ev.recoilDmg += lost;
        if (lost) record(a, `损失 ${lost} HP`, 'recoil');
      }
      if (attackEffect === 'healDamageFraction' || attackEffect === 'drainHealMultiplier'){
        const fraction = attackEffect === 'healDamageFraction' ? itemValue(a.item, 0.10) : 0.1;
        const healed = healTeam(attacker, fractionOf(ev.dmg, fraction));
        ev.healDmg += healed;
        if (healed) record(a, `回复 ${healed} HP`, 'heal');
      }
      if (move?.drain){
        const amount = percentOf(ev.dmg,move.drain);
        if (ability.target === 64) ev.recoilDmg += damageUnit(a,attacker,Math.min(amount,percentOf(d.hpStat,15)),round,itemTriggers);
        else ev.healDmg += applySkillHeal(attacker,a,a,amount,round);
      }
      if (move?.leech && defender.hp && !d.c.types.includes('grass')){
        addEffect(d, move, round, move.leech.turns, {leech:{caster:a, damage:ev.dmg, heal:move.leech.heal}});
        itemTriggers.push(skillLog(d,move.name,`被播种 ${move.leech.turns} 回合`,'recoil'));
      }
      if (guard?.reflect){
        const amount = Math.min(percentOf(ev.dmg,30),percentOf(a.hpStat,8));
        ev.reflectDmg += damageUnit(a,attacker,amount,round,itemTriggers);
      }
      if (ability.contact && retainedItem === 'contactDamageFraction'){
        const reflected = damageUnit(a,attacker,fractionOf(attacker.max,itemValue(heldByDefender,1/6)),round,itemTriggers);
        ev.reflectDmg += reflected;
        if (reflected) record(d, `反击伤害 ${reflected} HP`, 'reflect',heldByDefender);
      }
      if (retainedItem === 'reflectDamage'){
        const reflected = damageUnit(a,attacker,fractionOf(ev.dmg,itemValue(heldByDefender,.2)),round,itemTriggers);
        ev.reflectDmg += reflected;
        if (reflected) record(d,`反击伤害 ${reflected} HP`,'reflect',heldByDefender);
      }
      if (physical && retainedItem === 'stickyBarb' && d.item === heldByDefender && !a.item && attacker.hp){
        record(d, `转移给 ${a.c.name}`, 'transfer');
        moveAbilityItem(d,a,undefined,round);
      }
      if (attackEffect === 'flinchChance' && defender.hp && random() < itemValue(a.item, 0.1)){
        applyStatus(d,{...a.item,abilitySource:a},round,'flinch',1,0,itemTriggers);
      }
    }
    if (defender.hp){
      if (!moveInterferesWithItem(move)) resolveSecondary();
      const poison = activeEffects(a,round).find(effect => effect.poisonOnHit && !effect.used);
      if (poison){ poison.used = true; applyStatus(d,{name:poison.source},round,'poison',2,5,itemTriggers); }
    }
    abilityAfterHit(a,d,move,attacker,defender,round,context,ev,ability,random);
    ev.healDmg += halfHpBerries(attacker, itemTriggers);
    return result();
  }

  function endRound(round, units, teams){
    const events = [];
    for (const unit of units){
      const team = teams[unit.side];
      if (!team.hp || unit.exhausted) continue;
      const item = unit.item, effect = effectOf(unit);
      const itemTriggers = [];
      let dmg = settleAilments(unit,team,round,itemTriggers), healDmg = 0;
      if (effect === 'healHolderHpFraction' || (effect === 'blackSludge' && unit.c.types.includes('poison'))){
        const hp = effect === 'healHolderHpFraction' ? unit.hpStat : team.max;
        healDmg = healTeam(team, fractionOf(hp, itemValue(item, 0.08)));
        if (healDmg) itemTriggers.push(trigger(unit, item, `回合结束回复 ${healDmg} HP`, 'heal'));
      } else if (effect === 'blackSludge' || effect === 'stickyBarb'){
        const lost = damageTeam(team, fractionOf(team.max, effect === 'blackSludge' ? 1 / 8 : itemValue(item, 1 / 8)));
        dmg += lost;
        if (lost) itemTriggers.push(trigger(unit, item, `回合结束损失 ${lost} HP`, 'recoil'));
      }
      const fieldHp = team.hp;
      finishEnvironmentRound(round,unit,team,itemTriggers);
      finishAbilityRound(round,unit,team,itemTriggers);
      if (team.hp < fieldHp) dmg += fieldHp - team.hp;
      if (team.hp > fieldHp) healDmg += team.hp - fieldHp;
      if (dmg) healDmg += halfHpBerries(team, itemTriggers);
      if (unit.abilityState.fruitDeferred === round) healDmg += halfHpBerry(unit,team,itemTriggers,true);
      if (itemTriggers.length) events.push({round, side: unit.side, i: unit.i, dmg, healDmg, itemTriggers, ...health(teams)});
    }
    for (const target of units){
      const team = teams[target.side];
      if (!team.hp || target.exhausted || abilityId(target,round) === 98) continue;
      const seed = activeEffects(target,round).filter(effect => effect.leech)
        .sort((a,b) => b.leech.damage - a.leech.damage || b.end - a.end)[0];
      if (!seed) continue;
      const {caster,damage,heal} = seed.leech;
      const itemTriggers = [];
      const dmg = damageUnit(target,team,damage,round,itemTriggers);
      itemTriggers.push(skillLog(target,seed.source,`损失 ${dmg} HP`,'recoil'));
      const targetHealDmg = halfHpBerries(team,itemTriggers);
      events.push({round,side:target.side,i:target.i,dmg,healDmg:targetHealDmg,itemTriggers,...health(teams)});
      const healDmg = applySkillHeal(teams[caster.side],caster,caster,percentOf(dmg,heal),round);
      if (healDmg) events.push({round,side:caster.side,i:caster.i,healDmg,dmg:0,
        itemTriggers:[skillLog(caster,seed.source,`回复 ${healDmg} HP`,'heal')], ...health(teams)});
    }
    return events;
  }

  function simulate(myMons, foeMons, myLevel, foeLevel, firstSide = 'me', seed){
    const teams = {me:combatTeam(myMons,myLevel,'me'), foe:combatTeam(foeMons,foeLevel,'foe'), delayed:[]};
    const secondSide = firstSide === 'foe' ? 'me' : 'foe';
    firstSide = secondSide === 'foe' ? 'me' : 'foe';
    const units = [...teams[firstSide].units, ...teams[secondSide].units];
    teams.units = units;
    for (const unit of units) unit.world = teams;
    const signature = side => teams[side].units.map(({c, skill, item}) => {
      const key = item ? c.itemKey || item.key || item.id : undefined;
      return [c.key || c.id || c.name, skill?.id, key, c.level];
    });
    const random = seededRandom(hashStr(JSON.stringify([seed ?? 0, signature(firstSide), signature(secondSide)])));
    teams.random = random;
    const protection = {me: levelProtection(foeLevel, myLevel), foe: levelProtection(myLevel, foeLevel)};
    const start = {me: teams.me.max, foe: teams.foe.max};
    const rounds = [], turnEndEvents = [];
    const alive = () => teams.me.hp > 0 && teams.foe.hp > 0;

    for (let round = 1; round <= MAX_ROUND && alive(); round++){
      teams.round = round;
      for (const team of [teams.me,teams.foe]) team.effects = team.effects.filter(effect => effect.end >= round);
      const forms = formChanges(round,units,teams,random);
      const opening = beginAbilityRound(round,units,teams,random);
      const order = actionOrder(units, teams, firstSide, random, round);
      const statuses = units.flatMap(unit=>{
        const effects = [...new Set(activeEffects(unit,round).flatMap(effect=>effect.status ? [effect.status] :
          ['leech','taunt','seal','torment','healBlock'].filter(status=>effect[status])))];
        return effects.length ? [{side:unit.side,i:unit.i,effects}] : [];
      });
      const events = opening;
      for (const event of teams.delayed.filter(entry => entry.at === round)){
        if (!alive()) break;
        events.push(...performTurn(round,{unit:event.a,move:event.move},event.d,teams,protection,random,true));
      }
      teams.delayed = teams.delayed.filter(event => event.at > round);
      for (const act of alive() ? order : []){
        const a = act.unit;
        const targetSide = a.side === 'me' ? 'foe' : 'me';
        const defender = teams[targetSide];
        const d = defender.units[a.i % defender.units.length];
        if (!d) continue;
        a.acted = true;
        events.push(...performTurn(round,act,d,teams,protection,random,false));
        if (!alive()) break;
      }
      const endEvents = alive() ? endRound(round, units, teams) : [];
      turnEndEvents.push(...endEvents);
      rounds.push({n: round, events, turnEndEvents: endEvents, ...(forms.length ? {forms} : {}),
                   ...(statuses.length ? {statuses} : {}), order: order.map(({unit}) => ({side: unit.side, i: unit.i})),
                   last: round === MAX_ROUND});
    }
    const {meHp, foeHp} = health(teams);
    const result = meHp > 0 && foeHp === 0 ? 'win' : foeHp > 0 && meHp === 0 ? 'lose' : 'draw';
    const consumedItems = {};
    for (const side of ['me','foe']) consumedItems[side] = teams[side].units.flatMap(unit=>
      unit.consumedBerry ? [{i:unit.i,key:unit.consumedBerry,cardKey:unit.baseCard.key}] : []);
    return {rounds, turnEndEvents, meHp, foeHp, start, max:{me:teams.me.max,foe:teams.foe.max},consumedItems,result,roundsPlayed: rounds.length};
  }

