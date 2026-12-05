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
  const effectOf = unit => unit.itemPaused ? undefined : unit.item?.effectType;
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
  const healTeam = (team, amount) => {
    if (!team.hp) return 0;
    const healed = Math.min(team.max - team.hp, amount);
    team.hp += healed;
    return healed;
  };

  const evolvedCard = c => c.evolution ? {...c, ...c.evolution, evolution:c.evolution} : c;
  /*__BATTLE_MOVES__*/
  function combatTeam(mons, level, side){
    const max = hpFor(level, mons.map(evolvedCard));
    const units = mons.map((c, i) => {
      const item = c.item || itemInfo(c.itemKey);
      const card = evolvedCard(c);
      const skill = c.skill || moveInfo(c.skillKey);
      const unit = {c:card,i,side,item,skill,weakness:false,effects:[],readyRound:1,skillHit:false,combo:0,
                    hpStat:card.stats[0] * hpScale(level), boost:null, repeat:0, lastMove:'', guardedOnce:false};
      if (effectOf(unit) === 'paradoxAbilityBoost'){
        let index = 1;
        for (let j = 2; j <= 5; j++) if (c.stats[j] > c.stats[index]) index = j;
        unit.boost = {index, item, value: index === 5 ? 1.5 : itemValue(item, 1.3)};
        unit.item = null;
      }
      return unit;
    });
    const screen = units.find(unit => ['lightClay', 'screenDuration'].includes(effectOf(unit)));
    return {max, hp:max, units, screen, effects:[]};
  }

  function combatStat(unit, index, items, round){
    let value = unit.c.stats[index];
    const add = (item, factor, text, kind) => {
      value *= factor;
      items.push(trigger(unit, item, text, kind));
    };
    if (unit.boost?.index === index){
      add(unit.boost.item, unit.boost.value, `${STAT_CN[index]} ×${unit.boost.value}`, index === 5 ? 'order' : index % 2 ? 'boost' : 'guard');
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
      add(unit.item, factor, `${STAT_CN[index]} ×${factor}`, 'boost');
    }
    if ((index === 4 && effect === 'assaultVest') || ((index === 2 || index === 4) && effect === 'eviolite')){
      const factor = itemValue(unit.item, 1.5);
      add(unit.item, factor, `${STAT_CN[index]} ×${factor}`, 'guard');
    }
    if (index === 5 && (effect === 'choiceSpeedMultiplier' || effect === 'ironBall')){
      const factor = itemValue(unit.item, effect === 'ironBall' ? 0.5 : 1.5);
      add(unit.item, factor, `速度 ×${factor}`, 'order');
    }
    return value * skillStatFactor(unit,index,round);
  }

  function actionOrder(units, teams, firstSide, random, round){
    for (const unit of units){
      // Resolve all stat-changing effects together before anyone takes an action.
      unit.effects = unit.effects.filter(effect => effect.end >= round);
      unit.itemPaused = activeEffects(unit,round).some(effect => effect.suppressItem);
      unit.statTriggers = unit.c.stats.map(() => []);
      unit.roundStats = unit.c.stats.map((base, index) => index === 0
        ? base : combatStat(unit, index, unit.statTriggers[index], round));
      unit.planned = moveForRound(unit,teams[unit.side],round);
      unit.isAttacking = unit.planned?.damageClass !== 'status' && (!unit.planned?.charge || unit.charging?.round === round)
        && !(unit.planned?.id === 676 && teams[unit.side].hp <= teams[unit.side].max * .5)
        && !activeEffects(unit,round).some(effect => HARD_STATUS[effect.status]);
      unit.acted = unit.flinched = false;
    }
    return units.map(unit => {
      const target = units.find(other => other.side !== unit.side && other.i === unit.i);
      const move = unit.planned, conditional = move?.id === 389 || move?.id === 909;
      const speedBonus = conditional && !target?.isAttacking ? 0 : (move?.speedBonus || 0);
      const speed = unit.roundStats[5] * (1 + speedBonus / 100), items = unit.statTriggers[5];
      const effect = effectOf(unit);
      let precedence = 0;
      if (effect === 'actFirstChance' && random() < itemValue(unit.item, 0.2)){
        precedence = 1;
        items.push(trigger(unit, unit.item, '同先制度内优先行动', 'order'));
      } else if (effect === 'actLast'){
        precedence = -1;
        items.push(trigger(unit, unit.item, '同先制度内最后行动', 'order'));
      }
      const last = effect === 'lastAttackBoost';
      if (last) items.push(trigger(unit,unit.item,'最后行动','order'));
      return {unit, items, move, speed, precedence, last, tie: hashStr(String(unit.c.key ?? unit.c.id ?? ''))};
    }).sort((a, b) => Number(a.last)-Number(b.last) || b.precedence - a.precedence || b.speed - a.speed
      || a.tie - b.tie || Number(b.unit.side === firstSide) - Number(a.unit.side === firstSide) || a.unit.i - b.unit.i);
  }

  function chosenAttack(a, d, move, round){
    const types = move ? [move.type] : a.c.types;
    const targetTypes = activeEffects(d,round).some(effect => effect.loseFlying) ? d.c.types.filter(type => type !== 'flying') : d.c.types;
    const groundArmed = effectOf(d) === 'ironBall';
    const airborne = effectOf(d) === 'groundImmunityUntilHit';
    const choices = types.map(type => ({
      type,
      mult: type === 'ground' && airborne ? 0 : typeMultiplier(type,
        type === 'ground' && groundArmed ? targetTypes.filter(t => t !== 'flying') : targetTypes)
    }));
    return choices.reduce((best, pick) => !best || pick.mult > best.mult ? pick : best, null) || {type: '', mult: 1};
  }

  function halfHpBerry(unit, team, items){
    const effect=effectOf(unit);
    const threshold=effect==='healAtFortyHp' ? .4 : effect==='healAtHalfHp' ? .5 : 0;
    if (!team.hp || team.hp > team.max*threshold) return 0;
    const item = unit.item;
    unit.item = null;
    const amount = healTeam(team, fractionOf(team.max, itemValue(item, 0.25)));
    items.push(trigger(unit, item, `回复 ${amount} HP`, 'heal'));
    return amount;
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
      round, side: a.side, i: a.i, di: d.i, atkName: a.c.name, defName: d.c.name, atkType, moveName,
      physical, atk:source.roundStats[attackIndex], def:d.roundStats[defenseIndex], mult, stab, crit:false,
      power:context.power, miss:false,
      theoreticalDamage: 0, itemReduction: 0, defReduction: 0, protection, guarded: false, shieldType: '',
      itemTriggers, recoilDmg: 0, healDmg: 0, reflectDmg: 0, targetHealDmg: 0, dmg: 0
    };
    const record = (unit, text, kind, item = unit.item) => itemTriggers.push(trigger(unit, item, text, kind));
    const result = () => ({...ev, ...health(a.side === 'me' ? {me: attacker, foe: defender} : {me: defender, foe: attacker})});
    const attackEffect = effectOf(a), defendEffect = effectOf(d);
    const moveKey = move ? `skill:${move.id}` : `basic:${atkType}:${physical}`;
    if (context.main){
      a.repeat = a.lastMove === moveKey ? a.repeat + 1 : 0;
      a.lastMove = moveKey;
    }

    if (mult === 0){
      ev.shieldType = 'immune';
      ev.guarded = true;
      if (atkType === 'ground' && defendEffect === 'groundImmunityUntilHit') record(d, '免疫地面属性攻击', 'guard');
      return result();
    }
    const accuracy = (move?.accuracy ?? 100) / 100 * (defendEffect === 'incomingAccuracyMultiplier' ? itemValue(d.item,.9) : 1);
    if (accuracy < 1 && random() >= accuracy){
      ev.miss = true;
      record(d, '闪避攻击', 'miss');
      return result();
    }

    itemTriggers.push(...source.statTriggers[attackIndex], ...d.statTriggers[defenseIndex]);
    const powerFactor = 0.5 + context.power / 160;
    const isFirstHit = !a.attackBonusApplied;
    let damage = ev.atk * mult * powerFactor * (stab ? 1.15 : 1)
      * skillAttackFactor(a,{type:atkType,firstTarget:isFirstHit},round);
    a.attackBonusApplied = true;
    const amplify = factor => {
      damage *= factor;
      record(a, `伤害 ×${factor}`, 'boost');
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
    const skillCrit = Math.max(0,...activeEffects(a,round).map(effect => effect.critBonus || 0)) / 100;
    const critChance = Math.min(1,Math.max(itemCrit,(move?.critChance || 0) / 100) + skillCrit);
    ev.crit = !!move?.fixedCrit || critChance > 0 && random() < critChance;
    if (ev.crit) damage *= 1.5;

    ev.theoreticalDamage = damage;
    let itemDefense = 1;
    let itemGuard = itemTriggers.some(t => t.side === d.side && t.kind === 'guard');
    const mitigate = (unit, factor, text) => {
      itemDefense *= factor;
      itemGuard = true;
      record(unit, text, 'guard');
    };
    if (defender.screen && effectOf(defender.screen) && round <= 5) mitigate(defender.screen, 0.88, '全队减伤 12%');
    if (defendEffect==='firstSuperEffectiveGuard' && mult>1 && !d.guardedOnce){
      mitigate(d,itemValue(d.item,.5),'首次效果绝佳伤害减半');
      d.guardedOnce=true;
    }
    if (defendEffect === 'typeResistMultiplier' && d.item.effectTypeFilter === atkType && (mult > 1 || atkType === 'normal')){
      mitigate(d, itemValue(d.item, 0.5), '减半该属性伤害');
      d.item = null;
    }
    if (FIRST_HIT_GUARDS[defendEffect] && !d.guardedOnce){
      mitigate(d, 0.9, `${FIRST_HIT_GUARDS[defendEffect]} · 首次受击减伤 10%`);
      d.guardedOnce = true;
      if (defendEffect === 'clearNegativeStages') d.item = null;
    }

    ev.itemReduction = 1 - itemDefense;
    const defenseFactor = defenseMultiplier(ev.def);
    ev.defReduction = 1 - defenseFactor;
    const afterItem = damage * itemDefense;
    const afterDefense = afterItem * defenseFactor;
    const {factor,shield,guard} = skillGuard(d,defender,move,atkType,physical,context.area,round);
    const finalDamage = afterDefense * (1 - protection / PROTECTION_SCALE) * factor;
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
      if (sash || band){
        hit = defender.hp - 1;
        record(d, '承受致命一击，保留 1 HP', 'guard');
        itemGuard = true;
        if (sash) d.item = null;
      }
    }
    ev.guarded = itemGuard || 1 - defenseFactor * itemDefense >= 0.30 || mult <= 0.5;
    ev.shieldType = itemGuard ? 'item' : mult <= 0.5 ? 'resist' : ev.guarded ? 'guard' : '';
    ev.dmg = damageTeam(defender, hit);

    if (defendEffect === 'groundImmunityUntilHit'){
      record(d, '气球破裂', 'break');
      d.item = null;
    }
    if (defendEffect === 'weaknessPolicy' && mult > 1 && defender.hp){
      record(d, '攻击和特攻 ×1.5', 'boost');
      d.weakness = true;
      d.item = null;
    }
    ev.targetHealDmg = halfHpBerries(defender, itemTriggers);

    if (ev.dmg > 0){
      const recoil = Number(move?.recoil) || 0;
      if (recoil > 0) ev.recoilDmg = damageTeam(attacker, fractionOf(ev.dmg, recoil / 100));
      if (attackEffect === 'lifeOrb'){
        const lost = damageTeam(attacker, fractionOf(attacker.max, 0.05));
        ev.recoilDmg += lost;
        if (lost) record(a, `损失 ${lost} HP`, 'recoil');
      }
      if (attackEffect === 'healDamageFraction' || attackEffect === 'drainHealMultiplier'){
        const fraction = attackEffect === 'healDamageFraction' ? itemValue(a.item, 0.125) : 0.1;
        ev.healDmg = healTeam(attacker, fractionOf(ev.dmg, fraction));
        if (ev.healDmg) record(a, `回复 ${ev.healDmg} HP`, 'heal');
      }
      if (move?.drain && !(move.id === 73 && d.c.types.includes('grass'))){
        ev.healDmg += applySkillHeal(attacker,a,a,percentOf(ev.dmg,move.drain),round);
      }
      if (guard?.reflect){
        const amount = Math.min(percentOf(ev.dmg,30),percentOf(a.hpStat,8));
        ev.reflectDmg += damageTeam(attacker,amount);
      }
      if (physical && defendEffect === 'contactDamageFraction'){
        ev.reflectDmg += damageTeam(attacker, fractionOf(attacker.max, itemValue(d.item, 1 / 6)));
        if (ev.reflectDmg) record(d, `反伤 ${ev.reflectDmg} HP`, 'reflect');
      }
      if (defendEffect === 'reflectDamage'){
        ev.reflectDmg += damageTeam(attacker,fractionOf(ev.dmg,itemValue(d.item,.2)));
        if (ev.reflectDmg) record(d,`反伤 ${ev.reflectDmg} HP`,'reflect');
      }
      if (physical && defendEffect === 'stickyBarb' && !a.item && attacker.hp){
        record(d, `转移给 ${a.c.name}`, 'transfer');
        a.item = d.item;
        d.item = null;
      }
      if (attackEffect === 'flinchChance' && defender.hp && random() < itemValue(a.item, 0.1)){
        applyStatus(d,a.item,round,'flinch',1,0,itemTriggers);
      }
    }
    if (defender.hp){
      if (move) applySecondary(move,{a,d,round,...context,power:context.totalPower,random,logs:itemTriggers,attacker,ev});
      const poison = activeEffects(a,round).find(effect => effect.poisonOnHit && !effect.used);
      if (poison){ poison.used = true; applyStatus(d,{name:poison.source},round,'poison',2,4,itemTriggers); }
    }
    ev.healDmg += halfHpBerries(attacker, itemTriggers);
    return result();
  }

  function endRound(round, units, teams){
    const events = [];
    for (const unit of units){
      const team = teams[unit.side];
      if (!team.hp) continue;
      const item = unit.item, effect = effectOf(unit);
      const itemTriggers = [];
      let dmg = settleAilments(unit,team,round,itemTriggers), healDmg = 0;
      if (effect === 'healMaxHpFraction' || (effect === 'blackSludge' && unit.c.types.includes('poison'))){
        healDmg = healTeam(team, fractionOf(team.max, itemValue(item, 0.08)));
        if (healDmg) itemTriggers.push(trigger(unit, item, `回合结束回复 ${healDmg} HP`, 'heal'));
      } else if (effect === 'blackSludge' || effect === 'stickyBarb'){
        const lost = damageTeam(team, fractionOf(team.max, effect === 'blackSludge' ? 1 / 8 : itemValue(item, 1 / 8)));
        dmg += lost;
        if (lost) itemTriggers.push(trigger(unit, item, `回合结束损失 ${lost} HP`, 'recoil'));
      }
      if (dmg) healDmg += halfHpBerries(team, itemTriggers);
      if (itemTriggers.length) events.push({round, side: unit.side, i: unit.i, dmg, healDmg, itemTriggers, ...health(teams)});
    }
    return events;
  }

  function simulate(myMons, foeMons, myLevel, foeLevel, firstSide = 'me', seed){
    const teams = {me:combatTeam(myMons,myLevel,'me'), foe:combatTeam(foeMons,foeLevel,'foe'), delayed:[]};
    const secondSide = firstSide === 'foe' ? 'me' : 'foe';
    firstSide = secondSide === 'foe' ? 'me' : 'foe';
    const units = [...teams[firstSide].units, ...teams[secondSide].units];
    const signature = side => teams[side].units.map(({c, skill, item, boost}) =>
      [c.key || c.id || c.name, skill?.id, c.itemKey || item?.key || item?.id || boost?.item?.key, c.enhancement]);
    const random = seededRandom(hashStr(JSON.stringify([seed ?? 0, signature(firstSide), signature(secondSide)])));
    const protection = {me: levelProtection(foeLevel, myLevel), foe: levelProtection(myLevel, foeLevel)};
    const start = {me: teams.me.max, foe: teams.foe.max};
    const rounds = [], turnEndEvents = [];
    const alive = () => teams.me.hp > 0 && teams.foe.hp > 0;

    for (let round = 1; round <= MAX_ROUND && alive(); round++){
      for (const team of [teams.me,teams.foe]) team.effects = team.effects.filter(effect => effect.end >= round);
      const order = actionOrder(units, teams, firstSide, random, round);
      const events = [];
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
      rounds.push({n: round, events, turnEndEvents: endEvents, order: order.map(({unit}) => ({side: unit.side, i: unit.i})),
                   last: round === MAX_ROUND});
    }
    const {meHp, foeHp} = health(teams);
    const result = meHp > 0 && foeHp === 0 ? 'win' : foeHp > 0 && meHp === 0 ? 'lose' : 'draw';
    return {rounds, turnEndEvents, meHp, foeHp, start, result, roundsPlayed: rounds.length};
  }

