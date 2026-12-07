  const DYNAMAX_TURNS = 5, MAX_MOVE_CD = 3, MAX_EFFECT_TURNS = 2;
  // Use the primary Pokémon type for generic Max Moves.
  const MAX_MOVES = {
    normal:[760,'极巨攻击','speedDown'], fire:[757,'极巨火爆','sun'], water:[765,'极巨水流','rain'],
    electric:[759,'极巨闪电','electricField'], grass:[773,'极巨草原','grassField'], ice:[763,'极巨寒冰','snow'],
    fighting:[761,'极巨拳斗','attackUp',95], poison:[764,'极巨酸毒','specialUp',95], ground:[771,'极巨大地','specialDefenseUp'],
    flying:[766,'极巨飞冲','speedUp'], psychic:[769,'极巨超能','psychicField'], bug:[758,'极巨虫蛊','specialDown'],
    rock:[770,'极巨岩石','sand'], ghost:[762,'极巨幽魂','defenseDown'], dragon:[768,'极巨龙骑','attackDown'],
    dark:[772,'极巨恶霸','specialDefenseDown'], steel:[774,'极巨钢铁','defenseUp'], fairy:[767,'极巨妖精','mist']
  };
  const MAX_GUARD = {id:743,name:'极巨防壁',type:'normal',damageClass:'status',power:0,tier:5,maxMove:true,cooldown:MAX_MOVE_CD,maxEffect:'guard'};
  // Species-specific forms adapt their source effects to the three-slot shared-HP battle.
  const GMAX_MOVES = {
    'charizard-gmax':['fire',10001,'超极巨地狱灭焰','typedDamage'],
    'butterfree-gmax':['bug',10002,'超极巨蝶影蛊惑','befuddle'],
    'pikachu-gmax':['electric',10003,'超极巨万雷轰顶','paralyze'],
    'meowth-gmax':['normal',10004,'超极巨特大金币','confuse'],
    'machamp-gmax':['fighting',10005,'超极巨会心一击','crit'],
    'gengar-gmax':['ghost',10006,'超极巨幻影幽魂','bind'],
    'lapras-gmax':['ice',10007,'超极巨极光旋律','veil'],
    'eevee-gmax':['normal',10008,'超极巨热情拥抱','confuse'],
    'snorlax-gmax':['normal',10009,'超极巨资源再生','berry'],
    'garbodor-gmax':['poison',10010,'超极巨臭气冲天','poison'],
    'drednaw-gmax':['water',10011,'超极巨岩阵以待','rockHazard'],
    'corviknight-gmax':['flying',10012,'超极巨旋风袭卷','dispel'],
    'toxtricity-amped-gmax':['electric',10013,'超极巨异毒电场','stunShock'],
    'alcremie-gmax':['fairy',10014,'超极巨幸福圆满','heal'],
    'duraludon-gmax':['dragon',10015,'超极巨劣化衰变','seal'],
    'orbeetle-gmax':['psychic',10016,'超极巨天道七星','gravity'],
    'coalossal-gmax':['rock',10017,'超极巨炎石喷发','typedDamage'],
    'sandaconda-gmax':['ground',10018,'超极巨沙尘漫天','bind'],
    'grimmsnarl-gmax':['dark',10019,'超极巨睡魔降临','sleep'],
    'flapple-gmax':['grass',10020,'超极巨酸不溜丢','defenseDown'],
    'appletun-gmax':['grass',10021,'超极巨琼浆玉液','cleanse'],
    'hatterene-gmax':['fairy',10022,'超极巨天谴雷诛','confuse'],
    'copperajah-gmax':['steel',10023,'超极巨钢铁阵法','steelHazard'],
    'melmetal-gmax':['steel',10024,'超极巨液金熔击','torment'],
    'kingler-gmax':['water',10025,'超极巨激漩泡涡','speedDown'],
    'centiskorch-gmax':['fire',10026,'超极巨百火焚野','bind'],
    'rillaboom-gmax':['grass',10027,'超极巨狂擂乱打',null,160],
    'cinderace-gmax':['fire',10028,'超极巨破阵火球',null,160],
    'inteleon-gmax':['water',10029,'超极巨狙击神射',null,160],
    'venusaur-gmax':['grass',10030,'超极巨灰飞鞭灭','typedDamage'],
    'blastoise-gmax':['water',10031,'超极巨水炮轰灭','typedDamage'],
    'urshifu-single-strike-gmax':['dark',10032,'超极巨夺命一击','pierce'],
    'urshifu-rapid-strike-gmax':['water',10033,'超极巨流水连击','pierce']
  };
  GMAX_MOVES['toxtricity-low-key-gmax'] = GMAX_MOVES['toxtricity-amped-gmax'];

  function maxMoveFor(unit){
    const skill = unit.skill;
    const signature = GMAX_MOVES[unit.c.formKey];
    const type = signature?.[0] ?? unit.c.types[0];
    const [id,name,maxEffect,power=130] = signature ? signature.slice(1) : MAX_MOVES[type];
    const stats = unit.roundStats ?? unit.c.stats;
    const damageClass = skill && skill.damageClass !== 'status' ? skill.damageClass
      : stats[1] >= stats[3] ? 'physical' : 'special';
    return {id,name,type,damageClass,power,maxEffect, tier:5,maxMove:true,cooldown:MAX_MOVE_CD};
  }

  function applyMaxEffect(move, a, d, attacker, defender, round, ev, random){
    const effect = move.maxEffect, logs = ev.itemTriggers;
    const allies = attacker.units, enemies = defender.units;
    const team = (units, value) => units.forEach(unit => addEffect(unit,move,round,MAX_EFFECT_TURNS,value));
    const stat = {attackUp:[1,10],defenseUp:[2,10],specialUp:[3,10],specialDefenseUp:[4,10],speedUp:[5,10],
      attackDown:[1,-10],defenseDown:[2,-10],specialDown:[3,-10],specialDefenseDown:[4,-10],speedDown:[5,-10]}[effect];
    if (stat){
      for (const unit of stat[1] > 0 ? allies : enemies) changeStats(unit,move,round,MAX_EFFECT_TURNS,[stat],logs);
      return;
    }
    const ail = (unit,status,dot=0) => applyStatus(unit,{...move,abilitySource:a,ignoreAbility:suppressesTargetAbility(a,unit,round,move)},
      round,status,MAX_EFFECT_TURNS,dot,logs,{maxControlRoll:random});
    if (['sun','rain','snow','sand'].includes(effect)){
      setEnvironment(a.world,'weather',effect,round+1,MAX_EFFECT_TURNS,.15,effect === 'sand' ? SAND_MOVE_DAMAGE : undefined);
      return;
    }
    const field = {electricField:'electric',grassField:'grass',psychicField:'psychic',mist:'fairy'}[effect];
    if (field){
      setEnvironment(a.world,'terrain',field,round+1,MAX_EFFECT_TURNS,field === 'fairy' ? 0 : .15);
      return;
    }
    switch (effect){
      case 'guard': team(allies,{guard:65,positive:true}); break;
      case 'veil': team(allies,{guard:15,positive:true}); break;
      case 'typedDamage': enemies.filter(unit=>!unit.c.types.includes(move.type)).forEach(unit=>ail(unit,'bind',7)); break;
      case 'rockHazard': case 'steelHazard': {
        const type = effect === 'rockHazard' ? 'rock' : 'steel';
        enemies.forEach(unit=>ail(unit,'bind',5 * typeMultiplier(type,unit.c.types)));
        break;
      }
      case 'bind': enemies.forEach(unit=>ail(unit,'bind',6)); break;
      case 'poison': enemies.forEach(unit=>ail(unit,'poison',6)); break;
      case 'confuse': case 'paralyze': enemies.forEach(unit=>ail(unit,effect)); break;
      case 'stunShock': case 'befuddle': {
        for (const unit of enemies){
          const status = effect === 'befuddle' && random() < .5 ? 'sleep' : 'paralyze';
          if (!ail(unit,status)) ail(unit,'poison',6);
        }
        break;
      }
      case 'sleep': ail(d,'sleep'); break;
      case 'crit': team(allies,{critBonus:15,positive:true}); break;
      case 'dispel': enemies.forEach(unit=>dispel(unit,round)); break;
      case 'seal': case 'torment': team(enemies,{[effect]:true}); break;
      case 'gravity': team([...allies,...enemies],{gravity:true}); break;
      case 'cleanse': allies.forEach(unit=>{unit.effects = unit.effects.filter(entry=>!entry.status || entry.status === 'recover');}); break;
      case 'berry': case 'heal': {
        const targets = effect === 'heal' ? allies : allies.filter(unit=>unit.consumedBerry && !unit.berryRecoveryUsed && random() < .5);
        for(const unit of targets){
          if (effect === 'berry') unit.berryRecoveryUsed = true;
          ev.healDmg += applySkillHeal(attacker,a,unit,percentOf(unit.hpStat,effect === 'heal' ? 16.67 : 20),round);
        }
        break;
      }
    }
  }
