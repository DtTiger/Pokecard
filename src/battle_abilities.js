  const abilityData = typeof window === 'undefined' ? DATA : window.__POKE_PATCH__;
  const GREATER_STATS = [1,2,3,4,5];
  const STATIC_ABILITIES = new Set([25,36,59,121,136,149,150,152,161,168,176,197,208,209,210,211,213,222,223,225,231,236,241,248,250,251,253,254,256,258,268,278,279,281,282,284,285,286,287,304,305,306]);
  const BREAKER = new Set([104,163,164]);
  const UNBREAKABLE = new Set([230,231,232]);
  const STATUS_IMMUNITY = {
    7:['paralyze'],12:['charm'],15:['sleep'],17:['poison','toxic'],20:['confuse'],39:['flinch'],
    40:['freeze'],41:['burn'],72:['sleep'],199:['burn'],270:['burn'],
  };
  const ATTACK_BY_TYPE = {200:['steel',.15],262:['electric',.15],263:['dragon',.15],
    276:['rock',.15],313:['fire',.18]};
  const START_WEATHER = {2:'rain',45:'sand',70:'sun',117:'snow',189:'heavyRain',190:'harshSun',191:'strongWind',288:'sun'};
  const START_FIELD = {226:'electric',227:'psychic',228:'fairy',229:'grass',289:'electric'};
  const CONVERT_NORMAL = {174:'ice',182:'fairy',184:'flying',206:'electric',309:'dragon'};
  const WIND_SKILLS = new Set([16,18,59,196,201,239,257,314,318,366,403,432,466,542,572,573,584,619,846,848]);
  const SLICING_SKILLS = new Set([15,75,152,163,210,314,332,348,400,403,404,427,440,533,534,548,669,671,781,830,845,869,891]);
  const EXPLOSIVE_SKILLS = new Set([120,153,720,802]);
  const HARD_ABILITY_STATUSES = ['freeze','sleep','confuse','paralyze','flinch','charm'];
  const negativeStatuses = ['burn','poison','toxic',...HARD_ABILITY_STATUSES];

  function rawAbility(unit,round){
    const copy = unit.abilityState?.copy;
    return copy && copy.start <= round && copy.end >= round ? copy.id : unit.c?.ability?.id || 0;
  }
  function abilityId(unit,round){
    if (!unit || unit.exhausted) return 0;
    const id = rawAbility(unit,round);
    if (id !== 256 && (unit.abilityState?.suppressedFrom <= round && unit.abilityState.suppressedUntil >= round
        || unit.world?.gasUntil >= round && !STATIC_ABILITIES.has(id))) return 0;
    return id;
  }
  function abilityLog(unit,round,text,kind='boost'){
    return skillLog(unit,abilityData.abilities.rules[rawAbility(unit,round)]?.name || '特性',text,kind);
  }
  function abilityUse(unit,key,limit=1){
    const counts = unit.abilityCounts;
    if ((counts[key] ?? 0) >= limit) return false;
    counts[key] = (counts[key] ?? 0) + 1;
    return true;
  }
  function abilityStat(unit,round,index,percent,turns=2){
    unit.effects.push({abilityStats:[[index,percent]],start:round+1,end:round+turns,positive:percent>0});
  }
  const bestAbilityStat = unit => GREATER_STATS.reduce((best,i)=>(unit.roundStats ?? unit.c.stats)[i] > (unit.roundStats ?? unit.c.stats)[best] ? i : best,1);
  const ownTeam = unit => unit.world?.[unit.side];
  const opponentTeam = unit => unit.world?.[unit.side === 'me' ? 'foe' : 'me'];
  const adjacentAllies = unit => ownTeam(unit)?.units.filter(other=>Math.abs(other.i-unit.i) === 1 && !other.exhausted) ?? [];
  const directlyOpposite = unit => opponentTeam(unit)?.units[unit.i];
  const isLow = (unit,part) => ownTeam(unit)?.hp <= ownTeam(unit)?.max * part;
  const isSunny = weather => ['sun','harshSun'].includes(weather);
  const isRainy = weather => ['rain','heavyRain'].includes(weather);
  const boosterStat = unit => effectOf(unit) === 'paradoxAbilityBoost' ? bestAbilityStat({...unit,roundStats:null}) : -1;
  function moveHasTag(move,tag){
    if (!move || move.maxMove) return false;
    if (tag === 'wind') return WIND_SKILLS.has(move.id);
    if (tag === 'slicing') return SLICING_SKILLS.has(move.id);
    return abilityData.abilities.moveTags[move.id]?.includes(tag) ?? false;
  }
  const statusIsHarmful = status => negativeStatuses.includes(status);
  const abilityWeight = (unit,round) => unit.hpStat * ({134:1.25,135:.75}[abilityId(unit,round)] ?? 1);
  const hasMajorStatus = (unit,round) => ailment(unit,round,...negativeStatuses);
  const copyableAbility = id => id && !STATIC_ABILITIES.has(id);
  const suppressesTargetAbility = (a,d,round,move) => !UNBREAKABLE.has(abilityId(d,round))
    && (move?.ignoreAbility || BREAKER.has(abilityId(a,round)) || abilityId(a,round) === 298 && move?.damageClass === 'status');

  function abilityStatFactor(unit,index,round){
    const id = abilityId(unit,round);
    if (index === 0) return 1;
    const weather = weatherAt(unit.world,round), field = environmentAt(unit.world,'terrain',round)?.type;
    const values = activeEffects(unit,round).flatMap(effect=>effect.abilityStats || [])
      .filter(([stat])=>stat === index).map(([,amount])=>amount);
    const add = (condition, amount) => { if (condition) values.push(amount); };
    add(index === 1 && [37,74,255].includes(id),20);
    add(id === 3 && index === 5,Math.min(20,Math.max(0,round-1)*5));
    add(id === 33 && index === 5 && isRainy(weather),20);
    add(id === 34 && index === 5 && isSunny(weather),20);
    add(id === 146 && index === 5 && weather === 'sand',20);
    add(id === 202 && index === 5 && weather === 'snow',20);
    add(id === 207 && index === 5 && field === 'electric' && grounded(unit,round),20);
    add(id === 94 && index === 3 && isSunny(weather),20);
    add(id === 288 && index === 1 && isSunny(weather),15);
    add(id === 289 && index === 3 && field === 'electric',15);
    add(id === 62 && index === 1 && hasMajorStatus(unit,round),15);
    add(id === 63 && index === 2 && hasMajorStatus(unit,round),20);
    add(id === 95 && index === 5 && hasMajorStatus(unit,round),20);
    add(id === 179 && index === 2 && field === 'grass',15);
    add([57,58].includes(id) && index === 3 && adjacentAllies(unit).some(other=>[57,58].includes(abilityId(other,round))),12);
    add([1,4].includes(index) && isSunny(weather) && [unit,...adjacentAllies(unit)].some(other=>abilityId(other,round) === 122),8);
    const ruin = {1:286,2:285,3:284,4:287}[index];
    add(ruin && id !== ruin && unit.world?.units.some(other=>abilityId(other,round) === ruin),-8);
    const ancient = id === 281 && isSunny(weather) || id === 282 && field === 'electric';
    if (ancient && boosterStat(unit) !== index && bestAbilityStat({...unit,roundStats:null}) === index) values.push(index === 5 ? 20 : 15);
    if (id === 176){
      const attack = moveForRound(unit,ownTeam(unit),round)?.damageClass !== 'status';
      values.push([1,3].includes(index) ? attack ? 15 : -10 : [2,4].includes(index) ? attack ? -10 : 15 : 0);
    }
    if (id === 197 && isLow(unit,.5)) values.push([2,4].includes(index) ? -20 : 10);
    if (id === 248 && unit.abilityState.iceBroken) values.push(index === 5 ? 25 : [2,4].includes(index) ? -20 : 0);
    let positive = 0, negative = 0;
    for (const amount of values) if (amount > 0) positive += amount; else negative += amount;
    const drawback = id === 112 && round <= 5 && [1,5].includes(index)
      || id === 129 && isLow(unit,.5) && [1,3].includes(index);
    return (1+Math.min(.25,positive/100)) * (1+Math.max(-.25,negative/100)) * (drawback ? .5 : 1);
  }

  function abilitySpeedFactor(unit,target,move,round,random){
    const id = abilityId(unit,round);
    if (id === 158 && move?.damageClass === 'status') return 1.2;
    if (id === 177 && move?.type === 'flying' && ownTeam(unit)?.hp === ownTeam(unit)?.max) return 1.2;
    if (id === 205 && [105,156,236,355,676].includes(move?.id)) return 1.25;
    if (id === 259 && move?.damageClass !== 'status' && random() < .2 && abilityUse(unit,'quickDraw',2)) return 1.25;
    return 1;
  }
  const abilityMovesLast = (unit,move,round) => abilityId(unit,round) === 100
    || abilityId(unit,round) === 298 && move?.damageClass === 'status';

  function abilityActionBlocked(unit,round,move){
    const id = abilityId(unit,round), state = unit.abilityState;
    if (id === 54 && state.loafRound === round) return 'recover';
    if (state.commandUntil >= round || state.withdrawRound === round || state.perished) return 'recover';
    if (id === 255 && state.lockedSkill > 0 && !move && !maxMoveReady(unit,round)) return 'recover';
    return '';
  }

  function abilityStatChange(unit,move,round,turns,changes,logs,hostile){
    const id = abilityId(unit,round);
    if (!id || !changes.length) return changes;
    const negatives = changes.filter(([,amount])=>amount < 0);
    const hasNegative = hostile && negatives.length;
    if (hasNegative && move.ignoreAbility && !UNBREAKABLE.has(id)) return changes;
    if (hasNegative && (id === 230 || [29,35,73,240].includes(id) && abilityUse(unit,'statWard'))){
      if (id === 240 && move.abilitySource && move.abilitySource !== unit){
        for (const [index,value] of negatives) abilityStat(move.abilitySource,round,index,value,turns);
      }
      logs.push(abilityLog(unit,round,'抵消能力下降','guard'));
      return changes.filter(([,amount])=>amount >= 0);
    }
    if (hasNegative && (id === 52 || id === 145)) return changes.filter(([index,value])=>value >= 0 || index !== (id === 52 ? 1 : 2));
    if (hasNegative && [128,172].includes(id) && abilityUse(unit,'defiant')) abilityStat(unit,round,id === 128 ? 1 : 3,15);
    if (hasNegative && [21,50].includes(id) && negatives.some(([index])=>index === 5) && abilityUse(unit,'preventSpeedDrop')){
      return changes.filter(([index,value])=>index !== 5 || value >= 0);
    }
    const flower = [unit,...adjacentAllies(unit)].find(other=>abilityId(other,round) === 166);
    if (hasNegative && unit.c.types.includes('grass') && flower && abilityUse(flower,'flowerVeil')) return changes.filter(([,v])=>v >= 0);
    if (id === 126) return changes.map(([index,value])=>[index,-value]);
    if (id === 86) return changes.map(([index,value])=>[index,Math.sign(value)*Math.min(25,Math.abs(value)*1.5)]);
    return changes;
  }

  function abilityBlocksStatus(unit,status,round,{move,self,logs}){
    const id = abilityId(unit,round);
    const poison = ['poison','toxic'].includes(status);
    const source = move.abilitySource;
    if (!self && (poison && unit.c.types.some(type=>['poison','steel'].includes(type)) && abilityId(source,round) !== 212
        || status === 'burn' && unit.c.types.includes('fire')
        || status === 'paralyze' && unit.c.types.includes('electric')
        || status === 'freeze' && unit.c.types.includes('ice'))) return true;
    if (!self && move.ignoreAbility && !UNBREAKABLE.has(id)) return false;
    let blocked = STATUS_IMMUNITY[id]?.includes(status)
      || [213,272].includes(id) && (status === 'sleep' || !self && statusIsHarmful(status))
      || id === 102 && isSunny(weatherAt(unit.world,round)) && statusIsHarmful(status)
      || id === 197 && !isLow(unit,.5) && !self && statusIsHarmful(status)
      || id === 142 && moveHasTag(move,'powder');
    const allies = ownTeam(unit)?.units ?? [unit];
    if (status === 'sleep'){
      const veil = allies.find(other=>abilityId(other,round) === 175);
      if (veil && (self || abilityUse(veil,'sweetVeil'))) blocked = true;
    }
    if (['poison','toxic'].includes(status) && !self){
      const veil = allies.find(other=>abilityId(other,round) === 257);
      if (veil && abilityUse(veil,'pastelVeil')) blocked = true;
    }
    if (!self && statusIsHarmful(status) && !blocked){
      const bloom = allies.find(other=>abilityId(other,round) === 166);
      if (bloom && unit.c.types.includes('grass') && abilityUse(bloom,'flowerVeil')) blocked = true;
      if (id === 19 && HARD_ABILITY_STATUSES.includes(status) && move.damageClass !== 'status' && abilityUse(unit,'shieldDust')) blocked = true;
      if (id === 147 && move.damageClass === 'status' && source && abilityUse(unit,'wonderSkin')
          && unit.world.random() < .35) blocked = true;
    }
    if (blocked) logs.push(abilityLog(unit,round,`免疫${STATUS_NAMES[status] || status}`,'guard'));
    return blocked;
  }

  function abilityAttackTypes(a,move,round){
    const id = abilityId(a,round);
    if (move?.maxMove || move?.zMove) return [move.type];
    if (id === 96) return ['normal'];
    if (id === 204 && moveHasTag(move,'sound')) return ['water'];
    const types = move ? [move.type] : a.c.types;
    return CONVERT_NORMAL[id] ? types.map(type=>type === 'normal' ? CONVERT_NORMAL[id] : type) : types;
  }

  function abilityRedirect(a,d,move,round){
    if (!move || move.maxMove || move.ignoreAbility || move.extraTargets || move.target !== 'foe' || [104,163,164,239,242].includes(abilityId(a,round))) return d;
    const type = abilityAttackTypes(a,move,round)[0];
    const magnet = {electric:31,water:114}[type];
    if (!magnet) return d;
    const candidates = a.world.units.filter(other=>other !== a && Math.abs(other.i-a.i) <= 1 && abilityId(other,round) === magnet);
    return candidates.sort((x,y)=>Math.abs(x.i-a.i)-Math.abs(y.i-a.i) || y.roundStats[5]-x.roundStats[5])[0] ?? d;
  }

  function abilityBeforeMove(a,d,move,round){
    if (!move) return '';
    const id = abilityId(a,round);
    if (EXPLOSIVE_SKILLS.has(move.id) && a.world?.units.some(other=>abilityId(other,round) === 6)) return '湿气阻止爆炸';
    if (id === 158 && move.damageClass === 'status' && move.target === 'foe' && d.c.types.includes('dark')) return '恶属性免疫恶作剧之心';
    if ([168,236].includes(id) && !move.maxMove && !move.zMove && abilityUse(a,'changeType')){
      a.c = {...a.c,types:[move.type]};
      a.abilityState.typeRestore = round + 2;
    }
    return '';
  }

  function abilityBlocksUtility(a,d,move,round,ev){
    if (move.target !== 'foe' && move.id !== 676) return false;
    if (suppressesTargetAbility(a,d,round,move)) return false;
    const id = abilityId(d,round);
    const allies = [d,...adjacentAllies(d)];
    const aroma = [269,227,50,259,200,373].includes(move.id) && allies.find(unit=>abilityId(unit,round) === 165);
    const bounce = id === 156 && a.side !== d.side && move.damageClass === 'status' && abilityUse(d,'bounce');
    if (bounce){
      applyUtility({...move,abilitySource:d},d,a,ownTeam(d),round,ev);
      ev.itemTriggers.push(abilityLog(d,round,'反弹招式','guard'));
      return true;
    }
    const block = id === 43 && moveHasTag(move,'sound') || id === 171 && moveHasTag(move,'ballistics')
      || aroma && abilityUse(aroma,'aromaVeil')
      || id === 283 && (a.side === d.side ? a !== d : abilityUse(d,'goodAsGold'));
    if (block){
      ev.actionText += ' · 特性免疫';
      ev.itemTriggers.push(abilityLog(d,round,'抵消招式','guard'));
    }
    return block;
  }

  function abilitySturdy(unit,team,round,logs){
    if (abilityId(unit,round) !== 5 || team.hp !== team.max || !abilityUse(unit,'sturdy')) return false;
    logs.push(abilityLog(unit,round,'保留 1 HP','guard'));
    return true;
  }

  function attackAbilities(a,d,move,type,mult,physical,round,context,random,logs){
    const id = abilityId(a,round), target = suppressesTargetAbility(a,d,round,move) ? 0 : abilityId(d,round);
    const weather = weatherAt(a.world,round);
    const contact = id !== 203 && (move ? moveHasTag(move,'contact') : physical);
    const value = {id,target,contact,immune:false,guard:1,attack:1,crit:0,critImmune:!move?.bypassCritGuard && [4,75].includes(target)};
    const absorbTypes = {10:'electric',11:'water',18:'fire',31:'electric',78:'electric',87:'water',114:'water',
      157:'grass',273:'fire',297:'ground'};
    if (weatherBlocksDamage(a.world,type,round)) return value;
    if (absorbTypes[target] === type){
      value.immune = true;
      if (abilityUse(d,'absorb')){
        const pct = {10:15,11:15,87:10,297:12}[target];
        if (pct) value.absorbed = applySkillHeal(ownTeam(d),d,d,percentOf(d.hpStat,pct),round);
        const stats = {31:[3,10],78:[5,20],114:[3,10],157:[1,10],273:[2,20]}[target];
        if (stats) abilityStat(d,round,...stats);
        if (target === 18) d.abilityState.flashUntil = round+2;
      }
    }
    value.immune ||= [26,312].includes(target) && type === 'ground' && !grounded(d,round)
      || target === 43 && moveHasTag(move,'sound')
      || target === 171 && moveHasTag(move,'ballistics')
      || target === 274 && moveHasTag(move,'wind')
      || target === 140 && a.side === d.side;
    if (value.immune){
      if (target === 274 && abilityUse(d,'windAttack')) abilityStat(d,round,1,15);
      logs.push(abilityLog(d,round,value.absorbed ? `吸收并回复 ${value.absorbed} HP` : '免疫此次招式',value.absorbed ? 'heal' : 'guard'));
      return value;
    }
    if (mult === 0) return value;
    const up = [], down = [];
    const boost = (condition,pct)=>{if (condition) up.push(pct);};
    const guard = (condition,pct)=>{if (condition) down.push(pct);};
    const starters = {65:'grass',66:'fire',67:'water',68:'bug'};
    boost(starters[id] === type && isLow(a,1/3),.20);
    boost(id === 18 && type === 'fire' && a.abilityState.flashUntil >= round,.20);
    const typed = ATTACK_BY_TYPE[id];
    boost(typed?.[0] === type,typed?.[1] ?? 0);
    boost(id === 89 && moveHasTag(move,'punch') || id === 173 && moveHasTag(move,'bite')
      || id === 178 && moveHasTag(move,'pulse') || id === 244 && moveHasTag(move,'sound')
      || id === 292 && moveHasTag(move,'slicing'),.15);
    boost(id === 181 && contact,.12);
    boost(id === 137 && physical && ailment(a,round,'poison','toxic') || id === 138 && !physical && ailment(a,round,'burn'),.20);
    boost(id === 110 && mult < 1,.20);
    boost(id === 148 && d.acted,.12);
    boost(id === 101 && move && !move.maxMove && !move.hits && !move.randomHits && move.power <= 60,.15);
    boost(id === 120 && move?.recoil,.15);
    boost(id === 159 && weather === 'sand' && ['rock','ground','steel'].includes(type),.15);
    boost(id === 233 && mult > 1,.15);
    boost(id === 91 && a.c.types.includes(type) && move,1.25 / 1.15 - 1);
    boost(id === 96 || CONVERT_NORMAL[id] && move?.type === 'normal' || id === 204 && move?.type === 'water' && moveHasTag(move,'sound'),.10);
    boost(id === 55 && physical,.15);
    if (id === 55 && physical && context.main) a.abilityState.hustleReduced = random() < .20;
    if (id === 55 && physical && a.abilityState.hustleReduced) value.attack *= .60;
    if (id === 79){
      if (a.c.types.some(entry=>d.c.types.includes(entry))) boost(true,.12);
      else value.attack *= .88;
    }
    if (id === 125 && move && !move.maxMove && move.secondary && !move.selfDrop && !moveInterferesWithItem(move)){
      boost(true,.15);
      value.suppressSecondary = true;
    }
    boost(type === 'electric' && a.abilityState.chargeUntil >= round,.25);
    boost(id === 119 && a.abilityState.friskTarget === d && abilityUse(a,'friskHit'),.10);
    boost(id === 198 && a.abilityState.stakeoutTarget === d && abilityUse(a,'stakeoutHit'),.20);
    boost(id === 293 && a.abilityState.overlord,Math.min(.16,(a.abilityState.overlord ?? 0)*.08));
    const supports = new Set(adjacentAllies(a).map(unit=>abilityId(unit,round)));
    boost(supports.has(217) && !physical,.10);
    boost(supports.has(249),.08);
    boost((id === 252 || supports.has(252)) && type === 'steel',.12);
    const global = new Set(a.world.units.map(unit=>abilityId(unit,round)));
    if (type === 'dark' && global.has(186) || type === 'fairy' && global.has(187)){
      value.attack *= global.has(188) ? .90 : 1.10;
    }
    value.attack *= 1 + Math.min(.30,up.reduce((sum,pct)=>sum+pct,0));
    if (id === 14 && move || id === 105) value.crit += .10;
    if (id === 36 && a.abilityState.traceCrit >= round) value.crit += .05;
    if (id === 51 && move || id === 299) value.crit += .05;
    if (id === 99 || target === 99) value.crit += .15;
    if (id === 196 && ailment(d,round,'poison','toxic')) value.crit += .25;
    if (id === 162 || supports.has(162)) value.crit += .05;
    if (a.world.units.some(unit=>unit.side === a.side && abilityId(unit,round) === 300
        && round <= 2 && Math.abs(unit.i-a.i)<=1 && Math.abs(unit.i-d.i)<=1)) value.crit += .08;

    guard(target === 25 && mult <= 1,.25);
    guard(target === 47 && ['fire','ice'].includes(type) || [85,199].includes(target) && type === 'fire',target === 85 ? .15 : .20);
    guard([111,116,232].includes(target) && mult > 1,.15);
    guard(target === 169 && physical || target === 246 && !physical || target === 218 && contact || target === 314 && contact,.20);
    guard(target === 272 && type === 'ghost' || target === 244 && moveHasTag(move,'sound'),.20);
    guard(target === 8 && weather === 'sand' || target === 81 && weather === 'snow'
      || target === 77 && ailment(d,round,'confuse'),.10);
    guard(adjacentAllies(d).some(unit=>abilityId(unit,round) === 132) && ![239,242].includes(id),.10);
    guard(move?.speedBonus && [d,...adjacentAllies(d)].some(unit=>[214,219,296].includes(abilityId(unit,round))),.15);
    guard(move?.speedBonus && environmentAt(d.world,'terrain',round)?.type === 'psychic' && grounded(d,round),.10);
    guard(weather === 'strongWind' && d.c.types.includes('flying') && mult > 1,.15);
    if (target === 218 && type === 'fire') value.guard *= 1.25;
    if (target === 87 && type === 'fire') value.guard *= 1.15;
    if (target === 305 && ownTeam(d).hp === ownTeam(d).max && mult > 1 && abilityUse(d,'teraShell')) value.guard /= mult;
    const full = ownTeam(d).hp === ownTeam(d).max;
    if (target === 209 && abilityUse(d,'disguise')){
      value.guard *= .30;
      value.disguise = true;
    } else if (target === 248 && physical && !d.abilityState.iceBroken){
      value.guard *= .40;
      d.abilityState.iceBroken = true;
    } else if (([136,231].includes(target) && full || target === 149) && abilityUse(d,'firstHitGuard')){
      value.guard *= .75;
    } else if (target === 107 && d.abilityState.warnTarget === move?.id && mult > 1 && abilityUse(d,'danger')){
      value.guard *= .75;
    } else if (target === 108 && d.abilityState.warnTarget === move?.id && abilityUse(d,'forewarn')){
      value.guard *= .80;
    } else {
      value.guard *= 1-Math.min(.25,down.reduce((sum,pct)=>sum+pct,0));
    }
    if ([260,308,151].includes(id)) value.avoidGuard = id === 151 || contact;
    return value;
  }

  function applyAbilityEffect(source,target,round,status,turns,pct,logs){
    const result = applyStatus(target,{name:abilityData.abilities.rules[rawAbility(source,round)]?.name || '特性',
      damageClass:'status'},round,status,turns,pct,logs,{self:source.side === target.side});
    return result;
  }

  function abilityAfterHit(a,d,move,attacker,defender,round,context,ev,ability,random){
    const {id,target,contact} = ability, logs = ev.itemTriggers;
    if (ability.disguise){
      ev.selfGuardDmg = damageUnit(d,defender,percentOf(d.hpStat,12.5),round,logs);
      logs.push(abilityLog(d,round,`破裂扣除 ${ev.selfGuardDmg} HP`,'recoil'));
    }
    if (!ev.dmg) return;
    const flag = (unit,key,condition,action) => { if (condition && abilityUse(unit,key)) action(); };
    const stat = (unit,index,pct) => abilityStat(unit,round,index,pct);
    const foeControl = (source,to,status,turns=1,amount=0) => applyAbilityEffect(source,to,round,status,turns,amount,logs);
    const after = (unit,key,chance,action)=>{
      if ((unit.abilityCounts[key] ?? 0) === 0 && random() < chance && action()) abilityUse(unit,key);
    };
    if (target === 16 && ev.atkType && !d.c.types.includes(ev.atkType)) d.c = {...d.c,types:[ev.atkType]};
    if ((target === 24 || target === 160) && ev.physical) ev.reflectDmg += damageUnit(a,attacker,percentOf(ev.dmg,10),round,logs);
    if ([9,27,38,49,56].includes(target) && ev.physical){
      after(d,'contactStatus',target === 56 ? .20 : .15,()=>{
        const status = {9:'paralyze',27:['sleep','paralyze','poison'][Math.floor(random()*3)],38:'poison',49:'burn',56:'charm'}[target];
        return foeControl(d,a,status,['burn','poison'].includes(status) ? 2 : 1,['burn','poison'].includes(status) ? 4 : 0);
      });
    }
    if (target === 311) flag(d,'spicySpray',true,()=>foeControl(d,a,'burn',2,4));
    if (target === 83) flag(d,'angerPoint',ev.crit,()=>stat(d,1,25));
    if (target === 133) flag(d,'weakArmor',ev.physical,()=>{ stat(d,2,-10); stat(d,5,20); });
    if (target === 192 && abilityUse(d,'stamina',3)) abilityStat(d,round,2,5,10);
    if (target === 195) flag(d,'waterCompaction',ev.atkType === 'water',()=>stat(d,2,20));
    if (target === 243) flag(d,'steamEngine',['fire','water'].includes(ev.atkType),()=>stat(d,5,25));
    if (target === 270) flag(d,'thermalExchange',ev.atkType === 'fire',()=>stat(d,1,15));
    if (target === 154) flag(d,'justified',ev.atkType === 'dark',()=>stat(d,1,15));
    if (target === 155) flag(d,'rattled',['dark','ghost','bug'].includes(ev.atkType),()=>stat(d,5,15));
    if ([183,221].includes(target)) flag(d,'gooey',target === 183 ? ev.physical : contact,()=>stat(a,5,-15));
    if (target === 238) flag(d,'cottonDown',true,()=>d.world.units.filter(unit=>unit !== d).forEach(unit=>stat(unit,5,-10)));
    if (target === 245) flag(d,'sandSpit',true,()=>setEnvironment(d.world,'weather','sand',round+1,2));
    if (target === 269) flag(d,'seedSower',true,()=>setEnvironment(d.world,'terrain','grass',round+1,2));
    if (target === 280 || target === 277 && moveHasTag(move,'wind')){
      flag(d,'charge',true,()=>{ d.abilityState.chargeUntil = round+2; });
    }
    if (target === 130 && move && !move.maxMove) after(d,'cursedBody',.20,()=>{
      addEffect(a,d.c.ability,round,1,{seal:true}); return true;
    });
    if (target === 46 && move && !move.maxMove && a.side !== d.side && context.main && a.readyRound > round+1){
      flag(d,'pressure',true,()=>{ a.readyRound++; });
    }
    if (target === 124 && contact && !d.item && transferableAbilityItem(a) && !d.abilityCounts.pickpocket
        && canInterfereWithItem(d,a,round,logs) && abilityUse(d,'pickpocket')){
      stealHeldItem(d,a,round,logs);
    }
    if (id === 170 && a.side !== d.side && context.main && !a.item && transferableAbilityItem(d) && !a.abilityCounts.magician
        && canInterfereWithItem(a,d,round,logs) && abilityUse(a,'magician')){
      stealHeldItem(a,d,round,logs);
    }
    if ([152,268].includes(target) && contact && !STATIC_ABILITIES.has(rawAbility(a,round))){
      flag(d,'suppress',true,()=>{ a.abilityState.suppressedUntil = round+2; a.abilityState.suppressedFrom = round+1; });
    }
    if (target === 254 && contact && copyableAbility(rawAbility(a,round))){
      flag(d,'swap',true,()=>{
        d.abilityState.copy = {id:rawAbility(a,round),start:round+1,end:round+2};
        a.abilityState.copy = {id:254,start:round+1,end:round+2};
      });
    }
    if (target === 253 && contact) flag(d,'perishBody',true,()=>{
      a.abilityState.perishAt = d.abilityState.perishAt = round+3;
    });
    if (target === 241 && d.abilityState.missile && abilityUse(d,'missile')){
      ev.reflectDmg += damageUnit(a,attacker,percentOf(a.hpStat,8),round,logs);
      if (isLow(d,.5)){ if (random() < .35) foeControl(d,a,'paralyze'); }
      else stat(a,2,-10);
    }
    if (target === 295 && ev.physical && !d.abilityState[`debris${a.i}`] && abilityUse(d,'toxicDebris',2)){
      d.abilityState[`debris${a.i}`] = true;
      foeControl(d,a,'poison',2,4);
    }
    if (context.main && move && !move.maxMove){
      if (id === 1 && !ailment(d,round+1,...HARD_ABILITY_STATUSES)) after(a,'stench',.10,()=>foeControl(a,d,'flinch'));
      if (id === 143 && ev.physical) after(a,'poisonTouch',.15,()=>foeControl(a,d,'poison',2,4));
      if (id === 302) after(a,'toxicChain',.15,()=>foeControl(a,d,'toxic',2,5));
      if (id === 307 && activeEffects(d,round+1).some(effect=>effect.start === round+1 && effect.source === move.name
          && ['poison','toxic'].includes(effect.status))) after(a,'poisonPuppeteer',.35,()=>foeControl(a,d,'confuse'));
      if (id === 185 && defender.hp && !move.hits && !move.randomHits) ev.dmg += damageUnit(d,defender,percentOf(ev.dmg,15),round,logs);
    }
    if (!defender.hp && a.side !== d.side){
      if (target === 106 && ev.physical && context.main && !d.world.units.some(unit=>abilityId(unit,round) === 6)){
        ev.reflectDmg += damageUnit(a,attacker,percentOf(ev.dmg,15),round,logs);
      }
      if (target === 215) ev.reflectDmg += damageUnit(a,attacker,Math.min(percentOf(ev.dmg,20),percentOf(d.hpStat,10)),round,logs);
    }
    if (a.abilityState.chargeUntil >= round && ev.atkType === 'electric') a.abilityState.chargeUntil = 0;
    checkAbilityThresholds(a,d,attacker,defender,round,ev);
  }

  function checkAbilityThresholds(a,d,attacker,defender,round,ev){
    const hitCrossedHalf = defender.hp > 0 && defender.hp <= defender.max*.5
      && defender.hp+ev.dmg > defender.max*.5;
    const defenderId = abilityId(d,round), attackerId = abilityId(a,round);
    if (hitCrossedHalf){
      for (const unit of defender.units){
        const id = abilityId(unit,round);
        if ([193,194].includes(id) && abilityUse(unit,'withdraw')) unit.abilityState.withdrawRound = round+1;
        if (id === 201 && abilityUse(unit,'berserk')) abilityStat(unit,round,3,20);
        if (id === 144 && abilityUse(unit,'regen')) unit.abilityState.regenAt = round;
        if (id === 271 && abilityUse(unit,'angerShell')){
          for (const i of GREATER_STATS) abilityStat(unit,round,i,[2,4].includes(i) ? -10 : 12);
        }
        if (id === 211 && abilityUse(unit,'powerConstruct')) unit.abilityState.formName = 'zygarde-complete';
      }
      const boosts = {153:[1,15],210:[null,12],224:[bestAbilityStat(a),15],264:[1,20],
        265:[3,20],266:[1,20],267:[3,20],312:[bestAbilityStat(a),12]};
      if (a.side !== d.side && boosts[attackerId] && abilityUse(a,'thresholdBoost')){
        const [index,pct] = boosts[attackerId];
        if (index) abilityStat(a,round,index,pct);
        else {
          for (const stat of [1,3,5]) abilityStat(a,round,stat,pct,3);
          if (a.c.formKey === 'greninja-battle-bond') a.abilityState.appearance = 'greninja-ash';
        }
      }
    }
    if (defender.hp > 0){
      for (const part of [2/3,1/3]){
        if (defender.hp > defender.max*part || defender.hp+ev.dmg <= defender.max*part) continue;
        for (const unit of a.world.units){
          if (abilityId(unit,round) === 220 && abilityUse(unit,'soulHeart',2)) abilityStat(unit,round,3,8,10);
        }
        for (const unit of defender.units){
          if (abilityId(unit,round) === 293 && abilityUse(unit,'overlord',2)){
            unit.abilityState.overlord = (unit.abilityState.overlord ?? 0)+1;
          }
        }
        break;
      }
    }
  }

  function startStat(unit,index,amount,turns){
    abilityStat(unit,0,index,amount,turns);
  }

  const removableHeldItem = unit => unit.item && !battleMechanicItem(unit.item);
  const transferableAbilityItem = unit => removableHeldItem(unit) && !unit.abilityState.itemOwner;
  function canInterfereWithItem(source,target,round,logs){
    if (!removableHeldItem(target)) return false;
    if (source.side !== target.side && abilityId(target,round) === 60 && abilityUse(target,'stickyHold')){
      logs.push(abilityLog(target,round,'保住了携带道具','guard'));
      return false;
    }
    return true;
  }
  function moveAbilityItem(from,to,expires,round){
    to.abilityState.itemOwner = from.abilityState.itemOwner ?? from;
    to.abilityState.itemExpires = from.abilityState.itemExpires ?? expires;
    to.abilityState.virtualFruit = from.abilityState.virtualFruit;
    to.item = clearHeldItem(from,round);
    if (to.roundStats) refreshCombatStats(to,round);
  }
  function stealHeldItem(thief,owner,round,logs){
    moveAbilityItem(owner,thief,round+2,round);
    logs.push(trigger(thief,thief.item,`从 ${owner.c.name} 偷取道具，持续 2 回合`,'transfer'));
  }
  function afterAbilityBerry(unit,round,amount){
    const id = abilityId(unit,round), state = unit.abilityState;
    state.fruitUsedAt = round;
    if (id === 84 && abilityUse(unit,'unburden')) abilityStat(unit,round,5,20);
    if (id === 291 && abilityUse(unit,'cudChew')){
      state.cudAt = round+1;
      state.cudAmount = Math.ceil(amount*.5);
    }
    for (const helper of ownTeam(unit)?.units ?? []){
      const helperId = abilityId(helper,round);
      if (helper === unit) continue;
      if (helperId === 53 && Math.abs(helper.i-unit.i) === 1 && abilityUse(helper,'pickup')){
        helper.abilityState.pickupAt = round;
      }
      if (!unit.item && helperId === 180 && transferableAbilityItem(helper) && abilityUse(helper,'symbiosis')){
        moveAbilityItem(helper,unit,undefined,round);
        unit.abilityState.fruitReady = round+1;
      }
    }
  }

  function reactAbilityStats(unit,round,changes){
    if (!unit.world) return;
    const positive = changes.filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1])[0];
    if (positive){
      for (const other of opponentTeam(unit).units){
        if (abilityId(other,round) === 290 && abilityUse(other,'opportunist')){
          abilityStat(other,round,positive[0],Math.min(15,positive[1]));
        }
      }
    }
    for (const other of ownTeam(unit).units){
      if (abilityId(other,round) !== 261 || unit === other || !abilityUse(other,'curiousMedicine')) continue;
      for (const ally of ownTeam(unit).units.filter(target=>target!==other)){
        ally.effects = ally.effects.filter(effect=>!effect.stats && !effect.abilityStats);
      }
    }
  }

  function abilityMorph(unit,slug,appearanceOnly=false){
    const form = abilityData.abilities.battleForms[slug] ?? abilityData.special.find(candidate=>candidate.key === slug);
    if (!form) return;
    const adjusted = form.stats.map((score,index)=>Math.max(1,score + unit.baseCard.stats[index]
      - (unit.baseCard.base?.[index] ?? unit.baseCard.stats[index])));
    unit.c = {...unit.baseCard,name:form.name,formKey:form.key,
      ...(appearanceOnly ? {} : {types:form.types,stats:[unit.baseCard.stats[0],...adjusted.slice(1)]})};
  }

  function openingEnvironment(world,units,random){
    const settle = (name,candidates,defaultTurns) => {
      const ranked = units.filter(unit=>candidates[abilityId(unit,1)]).map(unit=>({
        unit,type:candidates[abilityId(unit,1)],tie:random()
      })).sort((a,b)=>Number(STRONG_WEATHER.has(b.type))-Number(STRONG_WEATHER.has(a.type))
        || b.unit.c.stats[5]-a.unit.c.stats[5] || a.tie-b.tie);
      if (ranked.length){
        const {unit,type} = ranked[0];
        setEnvironment(world,name,type,1,STRONG_WEATHER.has(type) ? 2 : defaultTurns,
          name === 'terrain' && type === 'fairy' ? 0 : .10);
        return [unit,type];
      }
      return [];
    };
    return [settle('weather',START_WEATHER,3),settle('terrain',START_FIELD,3)];
  }

  function beginAbilityRound(round,units,world,random){
    const events = [];
    const announce = (unit,text) => events.push({
      round,side:unit.side,i:unit.i,atkName:unit.c.name,utility:true,actionText:text,dmg:0,healDmg:0,
      itemTriggers:[abilityLog(unit,round,text)],...health(world)
    });
    for (const unit of units){
      const former = unit.abilityState.itemOwner;
      const expires = unit.abilityState.itemExpires;
      if (!former || expires == null || expires >= round) continue;
      const virtual = unit.abilityState.virtualFruit;
      const item = clearHeldItem(unit,round);
      if (item) (former.abilityState.pendingItemReturns ??= []).push({item,virtual});
    }
    for (const unit of units){
      if (unit.item) continue;
      const returned = unit.abilityState.pendingItemReturns?.shift();
      if (!returned) continue;
      unit.item = returned.item;
      unit.abilityState.virtualFruit = returned.virtual;
      announce(unit,`收回 ${returned.item.name}`);
    }
    if (round === 1){
      if (units.some(unit=>rawAbility(unit,round) === 256)) world.gasUntil = 2;
      for (const [unit,type] of openingEnvironment(world,units,random)){
        if (unit) announce(unit,'改变了场上环境');
      }
    }
    for (const unit of units){
      const state = unit.abilityState, id = abilityId(unit,round), enemy = directlyOpposite(unit);
      if (state.typeRestore === round && !unit.dynamaxUntil) unit.c = {...unit.c,types:(unit.megaForm ?? unit.baseCard).types};
      if (!id) continue;
      if (round === 1){
        if (id === 22 && enemy){
          const target = abilityId(enemy,round);
          if (target === 275) startStat(enemy,1,15,2);
          if (target === 155) startStat(enemy,5,15,2);
          if (![12,20,39,113,275].includes(target)) changeStats(enemy,{name:'威吓',abilitySource:unit},0,2,[[1,-10]],[]);
          announce(unit,'威吓');
        }
        if ([23,42,71].includes(id) && enemy && (id === 23 || id === 42 && enemy.c.types.includes('steel')
            || id === 71 && grounded(enemy,round))) startStat(enemy,5,id === 71 ? -10 : -15,id === 23 ? 1 : 2);
        if (id === 36 && enemy){
          if (copyableAbility(rawAbility(enemy,1))) state.copy = {id:rawAbility(enemy,1),start:1,end:3};
          else state.traceCrit = 3;
        }
        if (id === 88){
          const enemies = opponentTeam(unit).units;
          const total = stat => enemies.reduce((sum,other)=>sum+other.c.stats[stat],0);
          startStat(unit,total(2) < total(4) ? 1 : 3,15,2);
        }
        if (id === 107) state.warnTarget = enemy?.skill?.id;
        if (id === 108){
          state.warnTarget = opponentTeam(unit).units.reduce((strongest,other)=>other.skill?.power > (strongest?.power ?? -1) ? other.skill : strongest,null)?.id;
        }
        if (id === 119 && enemy?.item){
          state.friskTarget = enemy;
          announce(unit,`发现${enemy.c.name}的${enemy.item.name}`);
        }
        if ([121,225].includes(id) && unit.item?.effectTypeFilter) unit.c = {...unit.c,types:[unit.item.effectTypeFilter]};
        if (id === 150 && enemy){
          unit.c = {...unit.c,types:enemy.c.types,stats:[unit.c.stats[0],...enemy.c.stats.slice(1)]};
          state.temporarySkill = unit.skill;
          unit.skill = enemy.skill?.damageClass !== 'status' ? enemy.skill : undefined;
          state.typeRestore = 3;
        }
        if ([234,235,315].includes(id)) startStat(unit,{234:1,235:2,315:3}[id],15,2);
        if (id === 279){
          const pond = adjacentAllies(unit).find(other=>other.c.id === 977);
          if (pond){
            for (const i of GREATER_STATS) startStat(pond,i,12,2);
            state.commandUntil = 2;
          }
        }
        if (id === 304 && unit.c.id === 1024) abilityMorph(unit,'terapagos-terastal');
        if (id === 306){
          clearEnvironment(world,'weather',1);
          clearEnvironment(world,'terrain',1);
        }
      }
      if (id === 150 && round === 3){
        unit.skill = state.temporarySkill;
        if (!unit.dynamaxUntil && !unit.megaForm) unit.c = unit.baseCard;
      }
      if (id === 248 && state.iceBroken && weatherAt(world,round) === 'snow'
          && weatherAt(world,round-1) !== 'snow' && abilityUse(unit,'restoreIce')) state.iceBroken = false;
      if ((id === 59 || id === 250) && !unit.dynamaxUntil){
        const type = id === 59
          ? {rain:'water',heavyRain:'water',sun:'fire',harshSun:'fire',snow:'ice'}[weatherAt(world,round)]
          : environmentAt(world,'terrain',round)?.type;
        unit.c = {...unit.c,types:type ? [type] : unit.baseCard.types};
      }
      if (id === 161 && !unit.dynamaxUntil){
        if (isLow(unit,.5)) abilityMorph(unit,unit.c.types.includes('ice') ? 'darmanitan-galar-zen' : 'darmanitan-zen');
        else unit.c = unit.baseCard;
      }
      if (id === 208 && !unit.dynamaxUntil){
        if (!isLow(unit,.25)) abilityMorph(unit,'wishiwashi-school');
        else unit.c = unit.baseCard;
      }
      if (id === 258 && !unit.dynamaxUntil){
        if (round%2 === 0) abilityMorph(unit,'morpeko-hangry');
        else unit.c = unit.baseCard;
      }
      if (state.formName && !unit.dynamaxUntil && !unit.megaForm) abilityMorph(unit,state.formName);
      if (state.appearance && !unit.dynamaxUntil && !unit.megaForm) abilityMorph(unit,state.appearance,true);
      if (id === 198 && enemy?.abilityState.justReverted === round) state.stakeoutTarget = enemy;
      if ([222,223].includes(id)){
        const source = adjacentAllies(unit).find(ally=>ally.abilityState.suppressedFrom === round && copyableAbility(rawAbility(ally,round)));
        if (source && abilityUse(unit,'receiver')){
          state.copy = {id:rawAbility(source,round),start:round,end:round+1};
        }
      }
    }
    if (round === 1){
      for (const unit of units.filter(unit=>abilityId(unit,1) === 294)) copyNearbyStats(unit,0);
    }
    return events;
  }

  function copyNearbyStats(unit,round){
    const target = adjacentAllies(unit).find(other=>activeEffects(other,round+1)
      .some(effect=>effect.abilityStats || effect.stats));
    if (!target || !abilityUse(unit,'costar')) return false;
    for (const event of activeEffects(target,round+1)){
      for (const [index,amount] of (event.abilityStats ?? event.stats ?? [])){
        abilityStat(unit,round,index,Math.max(-15,Math.min(15,amount)));
      }
    }
    return true;
  }

  function abilityAfterMove(a,d,move,round,event,random){
    const id = abilityId(a,round), state = a.abilityState;
    if (id === 54 && move?.damageClass !== 'status') state.loafRound = round+1;
    if (id === 255 && !move?.maxMove && !move?.zMove && state.lockedSkill == null) state.lockedSkill = move?.id ?? 0;
    if (id === 241 && [57,291].includes(move?.id)) state.missile = true;
    if (move?.id === 366){
      for (const unit of ownTeam(a).units){
        const other = abilityId(unit,round);
        if (other === 274 && abilityUse(unit,'windAttack')) abilityStat(unit,round,1,15);
        if (other === 277 && abilityUse(unit,'charge')) unit.abilityState.chargeUntil = round+2;
      }
    }
    if (id === 251 && [113,115,694].includes(move?.id) && abilityUse(a,'screenClean')) clearScreens(a.world,round);
    if (move?.id === 861 && event.dmg > 0) clearEnvironment(a.world,'terrain',round+1);
    if (moveHasTag(move,'dance')){
      for (const unit of a.world.units){
        if (unit === a || abilityId(unit,round) !== 216 || !abilityUse(unit,'dance')) continue;
        abilityStat(unit,round,5,15,1);
        for (const effect of activeEffects(a,round+1)){
          for (const [index,value] of effect.stats || []) abilityStat(unit,round,index,Math.max(-10,Math.min(10,value)),1);
          if (effect.source === move.name && effect.start === round+1 && statusIsHarmful(effect.status)){
            applyStatus(unit,move,round,effect.status,1,effect.amount,event.itemTriggers,{self:true});
          }
        }
        if (move.hpCost) damageTeam(ownTeam(unit),percentOf(unit.hpStat,move.hpCost));
        if (!battleContinues(a.world)) break;
      }
    }
    if (move && [113,115,694].includes(move.id)){
      const cleaner = a.world.units.find(unit=>abilityId(unit,round) === 251 && abilityUse(unit,'screenClean'));
      if (cleaner) clearScreens(a.world,round);
    }
    Object.assign(event,health(a.world));
  }

  function clearScreens(world,round){
    for (const unit of world.units){
      unit.effects = unit.effects.filter(effect=>!(effect.guard && ['光墙','反射壁','极光幕'].includes(effect.source) && effect.end >= round));
    }
  }

  function finishAbilityRound(round,unit,team,logs){
    const id = abilityId(unit,round), state = unit.abilityState, weather = weatherAt(unit.world,round);
    const heal = (pct,target=unit) => {
      const amount = applySkillHeal(team,unit,target,percentOf(target.hpStat,pct),round);
      if (amount) logs.push(abilityLog(unit,round,`回复 ${amount} HP`,'heal'));
    };
    if (state.perishAt === round){
      state.perished = true;
      const amount = damageUnit(unit,team,percentOf(unit.hpStat,15),round,logs);
      logs.push(abilityLog(unit,round,`倒计时归零，损失 ${amount} HP`,'recoil'));
      if (!team.hp) return;
    }
    if (id === 87 || id === 94){
      if (isSunny(weather)){
        const amount = damageUnit(unit,team,percentOf(unit.hpStat,4),round,logs);
        if (amount) logs.push(abilityLog(unit,round,`损失 ${amount} HP`,'recoil'));
        if (!team.hp) return;
      } else if (id === 87 && isRainy(weather)) heal(4);
    }
    if (id === 44 && isRainy(weather) || id === 115 && weather === 'snow') heal(5);
    if (id === 118 && round === 1 || id === 237 && round === 1 && !unit.item) heal(id === 118 ? 6 : 8);
    if (id === 144 && state.regenAt === round) heal(15);
    if (id === 53 && state.pickupAt === round) heal(8);
    if (id === 139 && state.lastFruit && !unit.item && state.fruitUsedAt < round
        && (isSunny(weather) || unit.world.random() < .5) && abilityUse(unit,'harvest')){
      unit.item = state.lastFruit;
      state.virtualFruit = true;
      state.fruitReady = round+1;
    }
    if (id === 291 && state.cudAt === round && state.cudAmount){
      const amount = healTeam(team,state.cudAmount);
      if (amount) logs.push(abilityLog(unit,round,`回复 ${amount} HP`,'heal'));
    }
    if (id === 301 && round === 1) heal(15,adjacentAllies(unit).sort((a,b)=>b.hpStat-a.hpStat)[0] ?? unit);
    if (id === 123){
      const otherTeam = opponentTeam(unit);
      for (const target of otherTeam.units.filter(other=>ailment(other,round,'sleep') || abilityId(other,round) === 213)){
        if (target.abilityState.badDreamsRound === round) continue;
        target.abilityState.badDreamsRound = round;
        const amount = damageUnit(target,otherTeam,percentOf(target.hpStat,6),round,logs);
        if (amount) logs.push(abilityLog(unit,round,`使${target.c.name}损失 ${amount} HP`,'recoil'));
        if (!otherTeam.hp) return;
      }
    }
    const clear = target=>{ target.effects = target.effects.filter(effect=>!statusIsHarmful(effect.status)); };
    if (id === 80 && state.controlBlockedRound === round && abilityUse(unit,'steadfast')) abilityStat(unit,round,5,15);
    if (hasMajorStatus(unit,round)){
      if ((id === 30 || id === 93 && isRainy(weather) || id === 61 && unit.world.random() < .35) && abilityUse(unit,'clearStatus')) clear(unit);
      if (id === 48 && ailment(unit,round,'sleep') && abilityUse(unit,'earlyBird')){
        unit.effects = unit.effects.filter(effect=>effect.status !== 'sleep');
      }
    }
    if (id === 131){
      const ally = adjacentAllies(unit).find(other=>hasMajorStatus(other,round));
      if (ally && unit.world.random() < .25 && abilityUse(unit,'healer')) clear(ally);
    }
    if (id === 141 && round <= 3){
      const first = Math.floor(unit.world.random()*5)+1;
      const second = (first-1 + Math.floor(unit.world.random()*4)+1)%5 + 1;
      abilityStat(unit,round,first,15,1);
      abilityStat(unit,round,second,-10,1);
    }
    if (id === 278 && activeEffects(unit,round).some(effect=>HARD_STATUS[effect.status]) && abilityUse(unit,'hero')){
      state.formName = 'palafin-hero';
    }
    if (id === 294) copyNearbyStats(unit,round);
  }
