/* ============================================================
   宝可梦卡包 · 对战匹配服务器
   零依赖：只用 Node 自带模块（http / crypto），不需要 npm install
   启动：node server.js [端口]
   ============================================================ */
'use strict';

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const battle = require('./battle-runtime.cjs');

const BOARD_FILE = process.env.BOARD_FILE || path.join(__dirname, 'board.json');
const BATTLE_STATS_FILE = process.env.BATTLE_STATS_FILE || path.join(path.dirname(BOARD_FILE),'battle-skill-stats.json');

const PORT = Number(process.argv[2] || process.env.PORT || 8788);
const TICK = 250;
const MATCH_TIMEOUT = 8000;
const PLAYER_LEVEL_GAP_LIMIT = 10;
const MAX_POKEMON_LEVEL = 100;
const MAX_LEVEL = 1000;
const LINEUP_HISTORY_LIMIT = 100;
let recentBattleLineups = [];
const normalizeLevel = (value, fallback = 1) => Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number(value) || fallback)));
const VERSION_URL = new URL(process.env.POKECARD_VERSION_URL || 'https://dttiger.github.io/Pokecard/version.json');
const VERSION_TTL = 15000;
const validBuild = build => typeof build === 'string' && /^[a-f0-9]{16}$/.test(build);
let publishedBuild = null, versionExpires = 0, versionRequest = null;

function checkPublishedBuild(){
  if (Date.now() < versionExpires) return Promise.resolve(publishedBuild);
  if (versionRequest) return versionRequest;
  const url = new URL(VERSION_URL);
  url.searchParams.set('check', String(Math.floor(Date.now() / VERSION_TTL)));
  versionRequest = fetch(url, {cache: 'no-store', signal: AbortSignal.timeout(4500)})
    .then(async response => {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const {build} = await response.json();
      if (!validBuild(build)) throw new Error('Invalid version response');
      publishedBuild = build;
      versionExpires = Date.now() + VERSION_TTL;
      return build;
    }).catch(error => {
      publishedBuild = null;
      versionExpires = Date.now() + 3000;
      console.warn('[version]', error.message);
      return null;
    }).finally(() => { versionRequest = null; });
  return versionRequest;
}
function requireUpdate(client){
  client.send({t: 'error', code: 'update-required', msg: '请更新游戏后再匹配'});
}

/* ---------------- 极简 WebSocket（RFC6455 子集：文本帧） ---------------- */
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeFrame(str){
  const payload = Buffer.from(str, 'utf8');
  const len = payload.length;
  let head;
  if (len < 126){
    head = Buffer.from([0x81, len]);
  } else if (len < 65536){
    head = Buffer.alloc(4);
    head[0] = 0x81; head[1] = 126; head.writeUInt16BE(len, 2);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([head, payload]);
}

function attachSocket(socket){
  const client = {socket, alive: true, buf: Buffer.alloc(0), send, close, onmessage: null, onclose: null};

  function send(obj){
    if (!client.alive) return;
    try { socket.write(encodeFrame(JSON.stringify(obj))); } catch (e){ close(); }
  }
  function close(){
    if (!client.alive) return;
    client.alive = false;
    try { socket.end(); } catch (e){}
    if (client.onclose) client.onclose();
  }
  socket.on('data', chunk => {
    client.buf = Buffer.concat([client.buf, chunk]);
    while (client.buf.length >= 2){
      const b0 = client.buf[0], b1 = client.buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) === 0x80;
      let len = b1 & 0x7f, offset = 2;
      if (len === 126){
        if (client.buf.length < 4) return;
        len = client.buf.readUInt16BE(2); offset = 4;
      } else if (len === 127){
        if (client.buf.length < 10) return;
        len = Number(client.buf.readBigUInt64BE(2)); offset = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (client.buf.length < offset + maskLen + len) return;
      const mask = masked ? client.buf.slice(offset, offset + 4) : null;
      const data = client.buf.slice(offset + maskLen, offset + maskLen + len);
      client.buf = client.buf.slice(offset + maskLen + len);
      if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4];

      if (opcode === 0x8){ close(); return; }
      if (opcode === 0x9){                          // ping → pong
        const pong = Buffer.concat([Buffer.from([0x8a, 0x00])]);
        try { socket.write(pong); } catch (e){}
        continue;
      }
      if (opcode === 0xa){ client.alive = true; continue; }
      if (opcode === 0x1 || opcode === 0x2){
        let msg = null;
        try { msg = JSON.parse(data.toString('utf8')); } catch (e){ msg = null; }
        if (msg && client.onmessage) client.onmessage(msg);
      }
    }
  });
  socket.on('error', () => close());
  socket.on('close', () => close());
  socket.on('end', () => close());
  return client;
}

/* ---------------- 玩家与匹配队列 ---------------- */
/* BEGIN SHARED NICKNAME POLICY */
const RESET_NAME_PREFIX = '违规昵称';
const isResetName = name => typeof name === 'string' && /^违规昵称[0-9]{4,16}$/.test(name);
const LINEUP_CLONE_NAME_PREFIX = '分身-';
const NICKNAME_FOLD = {
  違:'违', 規:'规', 稱:'称', 賣:'卖', 掛:'挂', 號:'号', 練:'练', 賬:'账', 帳:'账', 統:'统', 總:'总',
  記:'记', 縣:'县', 軍:'军', 黨:'党', 長:'长', 筆:'笔', 腦:'脑', 種:'种', 媽:'妈', 黃:'黄', 賭:'赌',
  騙:'骗', 殺:'杀', 販:'贩', 槍:'枪', 領:'领', 營:'营', 員:'员', 內:'内', 費:'费', 隊:'队',
  彈:'弹', 審:'审', 運:'运', 團:'团', 戲:'戏'
};
const RESERVED_NICKNAME = [
  '违规昵称', '管理员', '官方', '客服', '系统', '运营团队', '游戏运营', '审核员', '版主', '内部人员'
];
const BLOCKED_NICKNAME = [
  '傻逼', '傻b', '煞笔', '沙比', '智障', '脑残', '杂种', '畜牲', '混蛋', '王八蛋', '去死', '死全家', '尼玛', '你妈',
  '黄片', '裸聊', '约炮', '做爱', '性交', '色情', '嫖娼', '一夜情',
  '杀人', '血洗', '炸死', '恐怖分子', '自杀', '贩毒', '毒品', '枪支', '炸弹', '赌博', '博彩', '诈骗',
  '加微信', '微信号', '加qq', '代练', '代充', '出售账号', '免费领', '刷单', '返利', '外挂', '卖挂', '私服',
  '主席', '总统', '总理', '书记', '部长', '省长', '县长', '政府', '公安', '警察', '解放军', '军队', '党委'
];
const STAFF_NICKNAME = /(?:^|[^a-z])(?:gm|admin|administrator|system|moderator)(?=[^a-z]|$)/;
const ABUSIVE_NICKNAME = /(?:^|[^a-z])(?:fuck|shit|bitch|asshole|porn|nazi)(?=[^a-z]|$)/;

function validateName(raw){
  const name = typeof raw === 'string' ? raw.normalize('NFKC').trim() : '';
  if (!name) return {ok: false, msg: '名字不能为空'};
  if ([...name].length > 8) return {ok: false, msg: '最多 8 个字'};
  if (!/^[\p{Script=Han}a-zA-Z0-9_·-]+$/u.test(name) || !/[\p{Script=Han}a-zA-Z0-9]/u.test(name)){
    return {ok: false, msg: '只能用中文、字母、数字和 _ - ·，且至少包含一个文字或数字'};
  }
  const low = [...name.toLowerCase()].map(ch => NICKNAME_FOLD[ch] || ch).join('');
  const flat = low.replace(/[_·-]/g, '');
  if (RESERVED_NICKNAME.some(word => flat.includes(word)) || STAFF_NICKNAME.test(low) || STAFF_NICKNAME.test(flat)){
    return {ok: false, msg: '这个名字可能被误认为官方或系统名称，请换一个'};
  }
  if (BLOCKED_NICKNAME.some(word => flat.includes(word)) || ABUSIVE_NICKNAME.test(low) || ABUSIVE_NICKNAME.test(flat)){
    return {ok: false, msg: '昵称含不当内容，请换一个'};
  }
  return {ok: true, name};
}

function displayName(raw){
  if (isResetName(raw)) return raw;
  const result = validateName(raw);
  return result.ok ? result.name : '训练家';
}
/* END SHARED NICKNAME POLICY */

/* BEGIN SHARED RANK REWARDS */
const RANK_REWARD_TIERS = [
  {first:1,last:1,pack:'megaPack:15',quantity:3,name:'Mega Pack'},
  {first:2,last:2,pack:'huge:10',quantity:3,name:'Huge Pack'},
  {first:3,last:3,pack:'big:7',quantity:3,name:'Big Pack'},
  {first:4,last:10,pack:'selected:3',quantity:1,name:'Select Pack'}
];
/* END SHARED RANK REWARDS */

const RANK_WEEK = 7 * 24 * 60 * 60 * 1000;
const TUESDAY_AT_TEN_BEIJING = Date.UTC(1970, 0, 6, 2);
const nextRankSettlement = now => TUESDAY_AT_TEN_BEIJING
  + (Math.floor((now - TUESDAY_AT_TEN_BEIJING) / RANK_WEEK) + 1) * RANK_WEEK;
let rankSeason = {number:1, endsAt:nextRankSettlement(Date.now())};
const players = new Map();
const playerRemovalDir = path.join(__dirname, 'player-removals');
let removedPlayerFiles = new Set();
const isPlayerRemoved = id => typeof id === 'string' && removedPlayerFiles.has(Buffer.from(id, 'utf16le').toString('hex') + '.ban');

function refreshPlayerModeration(){
  let files = [];
  try {
    files = fs.readdirSync(playerRemovalDir, {withFileTypes:true})
      .filter(entry => entry.isFile() && /^(?:[a-f0-9]{4}){1,32}\.ban$/.test(entry.name)).map(entry => entry.name);
  } catch (error){
    if (error.code !== 'ENOENT') return; // 无法读取时继续执行最后成功加载的名单
  }
  if (files.length === removedPlayerFiles.size && files.every(file => removedPlayerFiles.has(file))) return;
  removedPlayerFiles = new Set(files);
  purgePokecardMatchBans();
  broadcast(boardPacket());
}
const nicknameOwners = new Map();
const nicknameKey = name => typeof name === 'string' ? name.normalize('NFKC').toLowerCase() : '';
let violationSeq = 0;
let saveTimer = 0;
const violationName = number => RESET_NAME_PREFIX + String(number).padStart(4, '0');
const hasResetName = rec => isResetName(rec.name) && rec.name === violationName(rec.violationNumber);

function availableNickname(base){
  for (let digits = 3; digits <= 8; digits++){
    const prefix = [...base].slice(0, 8 - digits).join('');
    if (!validateName(prefix + '0'.repeat(digits)).ok) continue;
    const size = 10 ** digits;
    const offset = crypto.randomInt(size);
    for (let i = 0; i < size; i++){
      const suffix = String((offset + i) % size).padStart(digits, '0');
      const name = prefix + suffix;
      if (!nicknameOwners.has(nicknameKey(name))) return name;
    }
  }
  throw new Error('No available nickname');
}

function assignNickname(rec, name, base){
  const previous = nicknameKey(rec.name);
  if (nicknameOwners.get(previous) === rec.id) nicknameOwners.delete(previous);
  const changed = rec.name !== name || rec.nicknameBase !== base;
  rec.name = name;
  if (base !== undefined) rec.nicknameBase = base;
  else delete rec.nicknameBase;
  nicknameOwners.set(nicknameKey(name), rec.id);
  return changed;
}

function setNickname(rec, raw){
  // Older clients sometimes send the default placeholder for a locally cleared nickname.
  if (hasResetName(rec) && (raw === undefined || raw === '训练家' || raw === rec.name)) return false;
  const result = validateName(raw === undefined ? rec.name : raw);
  if (result.ok){
    const key = nicknameKey(result.name), current = nicknameKey(rec.name);
    if (nicknameOwners.get(current) === rec.id){
      if (rec.nicknameBase && (key === current || key === nicknameKey(rec.nicknameBase))) return false;
      if (rec.name === result.name) return false;
    }
    const owner = nicknameOwners.get(key);
    const duplicate = owner !== undefined && owner !== rec.id;
    return assignNickname(rec, duplicate ? availableNickname(result.name) : result.name,
      duplicate ? result.name : undefined);
  }
  rec.violationNumber ??= ++violationSeq;
  return assignNickname(rec, violationName(rec.violationNumber));
}

function nicknameReply(rec){
  return {id: rec.id, name: rec.name, nameReset: hasResetName(rec),
    ...(rec.nicknameBase ? {nameAllocated: true} : {})};
}

function loadBoard(){
  const used = new Set();
  try {
    const snapshot = JSON.parse(fs.readFileSync(BOARD_FILE, 'utf8'));
    const legacy = Array.isArray(snapshot);
    const records = legacy ? snapshot : snapshot?.players;
    if (!Array.isArray(records)) throw new Error('榜单格式无效');
    if (!legacy){
      const season = snapshot.season;
      if (!Number.isSafeInteger(season?.number) || season.number < 1
          || !Number.isSafeInteger(season.endsAt) || nextRankSettlement(season.endsAt - 1) !== season.endsAt){
        throw new Error('榜单赛季格式无效');
      }
      rankSeason = season;
      if (Array.isArray(snapshot.recentBattleLineups)){
        recentBattleLineups = snapshot.recentBattleLineups.slice(-LINEUP_HISTORY_LIMIT).filter(Array.isArray);
      }
    }
    let changed = legacy;
    for (const p of records){
      if (!p || !p.id) continue;
      const id = String(p.id);
      const rec = {id, name:p.name, level:normalizeLevel(p.level), points:Math.max(0,Number(p.points) || 0),
        lastBotIndex:Number.isInteger(p.lastBotIndex) ? p.lastBotIndex : undefined,
        daily:p.daily && typeof p.daily.day === 'string' ? p.daily : undefined,
        recentRewards:Array.isArray(p.recentRewards) ? p.recentRewards.slice(-30) : [],
        rankPlayed:p.rankPlayed === true || (legacy && p.recentRewards?.length > 0),
        rankRewards:Array.isArray(p.rankRewards) ? p.rankRewards : []};
      if (Number.isSafeInteger(p.violationNumber) && p.violationNumber > 0 && !used.has(p.violationNumber)){
        rec.violationNumber = p.violationNumber;
        violationSeq = Math.max(violationSeq, p.violationNumber);
        used.add(p.violationNumber);
      } else if (p.violationNumber !== undefined){
        changed = true;
      }
      const base = validateName(p.nicknameBase);
      if (base.ok) rec.nicknameBase = base.name;
      else if (p.nicknameBase !== undefined) changed = true;
      players.set(id, rec);
    }
    // Reserve all existing, valid display names before allocating suffixes for duplicates.
    const unassigned = [];
    for (const rec of players.values()){
      const result = validateName(rec.name);
      const name = hasResetName(rec) ? rec.name : result.ok ? result.name : null;
      if (name === null || nicknameOwners.has(nicknameKey(name))){
        unassigned.push(rec);
        continue;
      }
      if (assignNickname(rec, name, rec.nicknameBase)) changed = true;
    }
    for (const rec of unassigned){
      const requested = validateName(rec.name).ok ? rec.nicknameBase ?? rec.name : rec.name;
      if (setNickname(rec, requested ?? '')) changed = true;
    }
    if (changed && !writeBoard()) throw new Error('无法保存榜单赛季');
    console.log('[board] 载入 ' + players.size + ' 名玩家');
  } catch (e){
    if (e.code !== 'ENOENT') throw e;
    if (!writeBoard()) throw new Error('无法初始化榜单赛季');
    console.log('[board] 还没有存档，从空榜单开始');
  }
}
function writeBoard(records = players.values(), season = rankSeason, lineups = recentBattleLineups){
  const staged = BOARD_FILE + '.tmp';
  try {
    fs.writeFileSync(staged, JSON.stringify({season, players:[...records], recentBattleLineups:lineups}), 'utf8');
    fs.renameSync(staged, BOARD_FILE);
    return true;
  } catch (e){
    console.error('[board] 写盘失败', e.message);
    return false;
  }
}
function saveBoard(){
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = 0; writeBoard(); }, 800);
}
/** @type {Array<{client:any,id:string,name:string,level:number,points:number,lineup:string[],skills:string[],items:string[],natures:number[],pokemonLevels:Record<string,number>|null,build:string,deadline:number,averagePokemonLevel:number}>} */
let queue = [];
let roomSeq = 1;

/* BEGIN POKECARD MATCH BAN */
const pokecardMatchBanFile = path.join(__dirname, 'match-bans.json');
const pokecardMatchBanNames = new Set(['蒋中正', '蔣中正']);
const pokecardMatchBanIds = new Set();
const pokecardBannedName = name => typeof name === 'string' && pokecardMatchBanNames.has(name.normalize('NFKC').trim());

function savePokecardMatchBans(){
  try {
    const staged = pokecardMatchBanFile + '.tmp';
    fs.writeFileSync(staged, JSON.stringify([...pokecardMatchBanIds]) + '\n', 'utf8');
    fs.renameSync(staged, pokecardMatchBanFile);
  } catch (error) {
    console.error('[match-ban] 保存失败', error.message);
  }
}

function loadPokecardMatchBans(){
  try {
    const ids = JSON.parse(fs.readFileSync(pokecardMatchBanFile, 'utf8'));
    if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string' && id)) throw new Error('无效的封禁存档');
    for (const id of ids) pokecardMatchBanIds.add(id);
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('[match-ban] 读取失败', error.message);
  }
  for (const player of players.values()) {
    if (pokecardBannedName(player.name)) pokecardMatchBanIds.add(player.id);
  }
  savePokecardMatchBans();
  console.log('[match-ban] 已绑定玩家标识 ' + pokecardMatchBanIds.size);
}

function rejectPokecardMatchBan(client){
  client.send({t:'error', code:'match-banned', msg:'当前账号的匹配资格已被封禁'});
}

function isPokecardMatchBanned(player){
  if (!player?.id) return false;
  if (isPlayerRemoved(player.id)) return true;
  if (pokecardMatchBanIds.has(player.id)) return true;
  if (!pokecardBannedName(player.name)) return false;
  pokecardMatchBanIds.add(player.id);
  savePokecardMatchBans();
  return true;
}

function purgePokecardMatchBans(){
  queue = queue.filter(item => {
    if (!isPokecardMatchBanned(players.get(item.id) ?? item)) return true;
    rejectPokecardMatchBan(item.client);
    return false;
  });
}

function rememberPokecardMatchBan(client, msg){
  const id = msg.t === 'hello'
    ? String(msg.id || '').slice(0, 32)
    : String(msg.id || client.player?.id || '').slice(0, 32);
  if (!id || pokecardMatchBanIds.has(id)) return;
  const known = players.get(id);
  const requested = !known || msg.nicknamePending !== false ? msg.name : undefined;
  if (!pokecardBannedName(known?.name) && !pokecardBannedName(requested)) return;
  pokecardMatchBanIds.add(id);
  savePokecardMatchBans();
  purgePokecardMatchBans();
}
/* END POKECARD MATCH BAN */

function safeLineup(list){
  if (!Array.isArray(list)) return [];
  return list.slice(0, 3).map(k => typeof k === 'string' && /^\d{1,6}:\d{1,6}$/.test(k) ? k : '');
}
function safeCardKey(key, minId, maxId){
  if (typeof key !== 'string' || !/^\d{1,6}:\d{1,6}$/.test(key)) return '';
  const id = Number(key.split(':')[0]);
  return id >= minId && id <= maxId ? key : '';
}
function safeSlotCards(list, minId, maxId){
  if (!Array.isArray(list) || list.length !== 3) return ['', '', ''];
  return Array.from(list, key => safeCardKey(key,minId,maxId));
}
function safeSkillSets(list){
  return Array.from({length:3}, (_,i) => {
    const keys = Array.isArray(list?.[i]) ? list[i].slice(0,4) : [list?.[i]];
    return [...new Set(keys.filter(key => typeof key === 'string' && /^3\d{4}:0$/.test(key)))];
  });
}
function safePokemonLevels(levels, lineup){
  if (!levels || typeof levels !== 'object' || Array.isArray(levels)) return null;
  return Object.fromEntries(lineup.filter(Boolean).flatMap(key => {
    const level = levels[key];
    return Number.isInteger(level) && level >= 1 && level <= MAX_POKEMON_LEVEL ? [[key, level]] : [];
  }));
}
function boardList(){
  return [...players.values()]
    .filter(p => (p.rankPlayed || p.points > 0) && !isPlayerRemoved(p.id))
    .sort((a, b) => b.points - a.points)
    .slice(0, 50)
    .map(p => ({id: p.id, name: p.name, level: p.level, points: p.points}));
}
function boardPacket(){
  return {t:'board', list:boardList(), season:rankSeason, serverNow:Date.now()};
}

function playerRankPacket(player){
  return {season:rankSeason, serverNow:Date.now(), points:player?.points ?? 0, rewards:player?.rankRewards || []};
}

function settleRankSeason(now = Date.now()){
  if (now < rankSeason.endsAt) return true;
  const weeks = Math.floor((now - rankSeason.endsAt) / RANK_WEEK) + 1;
  const next = {number:rankSeason.number + weeks, endsAt:rankSeason.endsAt + weeks * RANK_WEEK};
  const lastRewardRank = RANK_REWARD_TIERS.at(-1).last;
  const winners = new Map(boardList().slice(0,lastRewardRank).map((player,i) => {
    const rank = i + 1;
    const {pack,quantity} = RANK_REWARD_TIERS.find(tier => rank <= tier.last);
    return [player.id, {season:rankSeason.number, rank, pack, quantity}];
  }));
  const records = [...players.values()].map(player => {
    const grant = winners.get(player.id);
    return {...player, points:0, rankPlayed:false,
      ...(grant ? {rankRewards:[...(player.rankRewards || []), grant]} : {})};
  });
  // A single commit persists the standings reset and all grants before any client receives them.
  if (!writeBoard(records, next)) return false;
  for (const record of records) Object.assign(players.get(record.id), record);
  rankSeason = next;
  broadcast(boardPacket());
  return true;
}

const clients = new Set();          // 所有在线连接（含不在队列的）
function broadcast(obj){
  const data = encodeFrame(JSON.stringify(obj));
  for (const c of clients){ try { c.socket.write(data); } catch (e){} }
}

const SPECIAL_PACKS = ['repeat','lure','dive','fast','friend','premier','level','heal','safari','quick','dream','nest','timer','dusk','luxury','moon','heavy','love','beast','candy'];
const battleDay = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'});
const emptySkillStats = () => ({battles:0,byDistinctMoves:{},byCastCount:{},roundsWithSkills:{},roundsWithoutSkills:{},moves:{}});
const skillStats = {human:emptySkillStats(), bot:emptySkillStats()};
try {
  const saved = JSON.parse(fs.readFileSync(BATTLE_STATS_FILE,'utf8'));
  for (const mode of Object.keys(skillStats)){
    if (saved[mode]?.moves && saved[mode].byCastCount && saved[mode].byDistinctMoves) skillStats[mode] = {...skillStats[mode],...saved[mode]};
  }
} catch (error){ if (error.code !== 'ENOENT') console.warn('[battle stats]',error.message); }

function trackSkillUse(combat, isBot){
  const stats = skillStats[isBot ? 'bot' : 'human'];
  const events = combat.rounds.flatMap(round => round.events).filter(ev => ev.castMoveId && (!isBot || ev.side === 'me'));
  const distinct = new Set();
  for (const {castMoveId:id,moveName} of events){
    const move = stats.moves[id] ||= {name:moveName,battles:0,casts:0};
    move.casts++;
    if (!distinct.has(id)) move.battles++;
    distinct.add(id);
  }
  stats.battles++;
  stats.byDistinctMoves[distinct.size] = (stats.byDistinctMoves[distinct.size] || 0) + 1;
  stats.byCastCount[events.length] = (stats.byCastCount[events.length] || 0) + 1;
  const byRound = events.length ? stats.roundsWithSkills : stats.roundsWithoutSkills;
  byRound[combat.roundsPlayed] = (byRound[combat.roundsPlayed] || 0) + 1;
  try {
    fs.writeFileSync(BATTLE_STATS_FILE + '.tmp',JSON.stringify(skillStats),'utf8');
    fs.renameSync(BATTLE_STATS_FILE + '.tmp',BATTLE_STATS_FILE);
  } catch (error){ console.warn('[battle stats]',error.message); }
}

function grantBattleResult(player, room, result, consumedItems, bot){
  const rec = {...players.get(player.id)};
  const points = bot ? 0 : {win:3,draw:1,lose:0}[result];
  if (!bot){
    rec.points += points;
    rec.rankPlayed = true;
  }
  const bonusPackQuantity = bot ? 2 : 1;
  const packs = {win:4,draw:2,lose:1}[result] * bonusPackQuantity;
  const special = crypto.randomInt(100) < 50 ? SPECIAL_PACKS[crypto.randomInt(SPECIAL_PACKS.length)] + ':1' : '';
  const day = battleDay.format(new Date());
  rec.daily = rec.daily?.day === day ? {...rec.daily} : {day,battles:0,masters:0};
  if (Number.isInteger(bot?.index)) rec.lastBotIndex = bot.index;
  let dailyPack = '';
  if (rec.daily.battles < 5){
    rec.daily.battles++;
    const roll = crypto.randomInt(100);
    dailyPack = roll < 90 ? 'ultra:1' : roll < 99 || rec.daily.masters >= 1 ? 'beast:1' : 'master:1';
    if (dailyPack === 'master:1') rec.daily.masters++;
  }
  const berry = crypto.randomInt(100) < 20 ? battle.rewardBerries[crypto.randomInt(battle.rewardBerries.length)] : null;
  const reward = {season:rankSeason.number,points,totalPoints:rec.points,packs,special,dailyPack,bonusPackQuantity,
    daily:{...rec.daily},berry,consumedItems};
  rec.recentRewards = [...(rec.recentRewards || []),{room,result,reward}].slice(-30);
  return {record:rec,reward};
}

function perspective(result){
  const swap = side => side === 'me' ? 'foe' : 'me';
  const swapHp = hp => ({me:hp.foe,foe:hp.me});
  const event = ev => ({...ev,side:swap(ev.side),meHp:ev.foeHp,foeHp:ev.meHp,
    ...(ev.defSide ? {defSide:swap(ev.defSide)} : {}),
    ...(ev.maxHp ? {maxHp:swapHp(ev.maxHp)} : {}),
    itemTriggers:ev.itemTriggers.map(item => ({...item,side:swap(item.side)}))});
  const rounds = result.rounds.map(round => ({...round,
    order:round.order.map(act => ({...act,side:swap(act.side)})),
    ...(round.forms ? {forms:round.forms.map(event)} : {}),
    ...(round.statuses ? {statuses:round.statuses.map(entry=>({...entry,side:swap(entry.side)}))} : {}),
    events:round.events.map(event),turnEndEvents:round.turnEndEvents.map(event)}));
  return {...result,rounds,turnEndEvents:rounds.flatMap(round => round.turnEndEvents),
    result:{win:'lose',lose:'win',draw:'draw'}[result.result],meHp:result.foeHp,foeHp:result.meHp,
    start:swapHp(result.start),max:swapHp(result.max),consumedItems:swapHp(result.consumedItems)};
}

function playerLineupSnapshot({level,cards}){
  return {
    level,
    lineup:cards.map(card=>card.key),
    pokemonLevels:Object.fromEntries(cards.map(card=>[card.key,card.level])),
    skills:cards.map(card=>card.skillKey),
    items:cards.map(card=>card.itemKey),
    natures:cards.map(card=>card.natureIndex),
    megaChoices:cards.map(card=>card.megaChoice)
  };
}

function createRecentLineupBot(player){
  const matches = recentBattleLineups.slice();
  while (matches.length){
    const [lineups] = matches.splice(crypto.randomInt(matches.length),1);
    const candidates = [];
    for (const lineup of lineups){
      if (!Number.isInteger(lineup?.level) || lineup.level < 1 || lineup.level > MAX_LEVEL
          || !Array.isArray(lineup.lineup)) continue;
      const pokemonLevels = Object.fromEntries(player.cards.map((card,i) => [lineup.lineup[i],card.level]));
      const cards = battle.roster({...lineup,pokemonLevels});
      if (!cards?.every((card,i) => card.skillKey === lineup.skills?.[i] && card.itemKey === lineup.items?.[i]
          && card.natureIndex === lineup.natures?.[i]
          && (lineup.megaChoices?.[i] == null || card.megaChoice === lineup.megaChoices[i]))) continue;
      const name = LINEUP_CLONE_NAME_PREFIX + displayName(players.get(lineup.playerId)?.name);
      candidates.push({cards,name,...playerLineupSnapshot({level:lineup.level,cards})});
    }
    if (candidates.length){
      const lineup = candidates[crypto.randomInt(candidates.length)];
      return {...lineup,id:'bot-replay-' + crypto.randomUUID(),points:0,bot:true};
    }
  }
  return null;
}

function sendBattle(a,b){
  const room = crypto.randomUUID();
  const seed = crypto.randomBytes(4).readUInt32BE();
  const result = battle.simulate(a.cards,b.cards,a.level,b.level,a.id <= b.id ? 'me' : 'foe',seed);
  const pack = (foe,combat,reward) => ({t:'matched',room,combat,reward,foe:{id:foe.id,
    name:players.get(foe.id)?.name ?? foe.name,level:foe.level,points:foe.points,lineup:foe.lineup,
    skills:foe.skills,items:foe.items,natures:foe.natures || foe.cards.map(card => card.natureIndex),
    pokemonLevels:foe.pokemonLevels || {},megaChoices:foe.cards.map(card=>card.megaChoice),bot:!!foe.bot}});
  if (!settleRankSeason()){
    const error = {t:'error',code:'reward-unavailable',msg:'排行榜正在结算，请稍后重试。'};
    a.client.send(error);
    b.client?.send(error);
    return;
  }
  const settlementA = grantBattleResult(a,room,result.result,result.consumedItems.me,b.bot ? b : undefined);
  const reverse = b.client && perspective(result);
  const settlementB = reverse && grantBattleResult(b,room,reverse.result,reverse.consumedItems.me);
  const settlements = settlementB ? [settlementA,settlementB] : [settlementA];
  const committed = new Map(players);
  for (const {record} of settlements) committed.set(record.id,record);
  const lineups = [a,b].filter(player=>!player.bot).map(player=>({playerId:player.id,...playerLineupSnapshot(player)}));
  const nextHistory = [...recentBattleLineups,lineups].slice(-LINEUP_HISTORY_LIMIT);
  if (!writeBoard(committed.values(),rankSeason,nextHistory)){
    const error = {t:'error',code:'reward-unavailable',msg:'服务器暂时无法保存本场奖励，请取消后重试。'};
    a.client.send(error);
    b.client?.send(error);
    return;
  }
  recentBattleLineups = nextHistory;
  for (const {record} of settlements) Object.assign(players.get(record.id),record);
  trackSkillUse(result,b.bot);
  a.client.send(pack(b,result,settlementA.reward));
  if (reverse) b.client.send(pack(a,reverse,settlementB.reward));
  broadcast(boardPacket());
  console.log(`[match] ${a.id}(${a.level}) vs ${b.id}(${b.level}) room=${room}`);
}

function tryMatch(){
  refreshPlayerModeration();
  purgePokecardMatchBans();
  const now = Date.now();
  if (!publishedBuild || now >= versionExpires) return;
  queue = queue.filter(item => {
    if (!item.client.alive) return false;
    if (item.build === publishedBuild) return true;
    requireUpdate(item.client);
    return false;
  });
  const expired = queue.filter(player => now >= player.deadline);
  queue = queue.filter(player => now < player.deadline);
  for (let i = 0; i < queue.length;){
    const a = queue[i];
    const partner = queue.findIndex((b,j) => j > i && a.id !== b.id
      && Math.abs(a.averagePokemonLevel - b.averagePokemonLevel) < PLAYER_LEVEL_GAP_LIMIT);
    if (partner < 0){
      i++;
      continue;
    }
    const [b] = queue.splice(partner,1);
    queue.splice(i,1);
    sendBattle(a,b);
  }
  for (const a of expired){
    const replay = crypto.randomInt(2) === 0 ? createRecentLineupBot(a) : null;
    const bot = replay ?? battle.createBot(a.level,a.averagePokemonLevel,crypto.randomBytes(4).readUInt32BE(),
      players.get(a.id).lastBotIndex);
    sendBattle(a,bot);
  }
}

/* ---------------- HTTP ---------------- */
const server = http.createServer((req, res) => {
  if (req.url === '/health'){
    res.writeHead(200, {'content-type': 'text/plain; charset=utf-8'});
    res.end('ok ' + queue.length);
    return;
  }
  if (req.url === '/battle-stats'){
    res.writeHead(200,{'content-type':'application/json; charset=utf-8'});
    res.end(JSON.stringify(skillStats));
    return;
  }
  if (req.url === '/board'){
    refreshPlayerModeration();
    res.writeHead(200, {'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*'});
    settleRankSeason();
    res.end(JSON.stringify(boardList()));
    return;
  }
  res.writeHead(200, {'content-type': 'text/plain; charset=utf-8'});
  res.end('pokemon pvp server running\n');
});

server.on('upgrade', (req, socket) => {
  console.log('[upgrade]', req.url, Object.keys(req.headers).join(','));
  socket.on('error', e => console.log('[socket error]', e.message));
  const key = req.headers['sec-websocket-key'];
  if (!key){ socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
  );
  const client = attachSocket(socket);
  clients.add(client);
  let joined = null;
  let joinRequest = 0;

  client.onclose = () => {
    joinRequest++;
    clients.delete(client);
    if (joined) queue = queue.filter(x => x !== joined);
  };
  client.onmessage = async msg => {
    if (msg.t === 'board' || msg.t === 'rank-rewards' || msg.t === 'hello'){
      refreshPlayerModeration();
      if (!settleRankSeason()){
        client.send({t:'error',code:'rank-unavailable',msg:'排行榜正在结算，请稍后重试。'});
        return;
      }
      if (msg.t === 'board'){
        client.send(boardPacket());
        return;
      }
      if (msg.t === 'rank-rewards'){
        const player = typeof msg.id === 'string' && !isPlayerRemoved(msg.id) ? players.get(msg.id) : undefined;
        client.send({t:'rank-rewards', ...playerRankPacket(player)});
        return;
      }
    }
    if (msg.t === 'join'){
      refreshPlayerModeration();
      if (isPokecardMatchBanned(client.player)){
        rejectPokecardMatchBan(client);
        return;
      }
    }
    if (msg.t === 'join' || msg.t === 'report' || msg.t === 'nickname'){
      const request = msg.t === 'join' ? ++joinRequest : joinRequest;
      if (!validBuild(msg.build)){ requireUpdate(client); return; }
      const build = await checkPublishedBuild();
      if (!client.alive || (msg.t === 'join' && request !== joinRequest)) return;
      if (!build){
        client.send({t: 'error', code: 'version-unavailable', msg: '暂时无法确认游戏版本'});
        return;
      }
      if (msg.build !== build){ requireUpdate(client); return; }
      if (msg.t === 'join' && msg.build !== battle.build){
        client.send({t:'error',code:'relay-outdated',msg:'对战服务版本与游戏版本不一致'});
        return;
      }
    }
    if (msg.t === 'hello' || msg.t === 'report'){
      refreshPlayerModeration();
      const fallbackId = msg.t === 'report' ? client.player?.id : '';
      const id = String(msg.id || fallbackId || '').slice(0, 32);
      if (isPlayerRemoved(id)){
        rejectPokecardMatchBan(client);
        return;
      }
    }
    if (msg.t === 'hello' || msg.t === 'report') rememberPokecardMatchBan(client, msg);
    if (msg.t === 'hello'){
      const id = String(msg.id || '').slice(0, 32) || 'anon' + roomSeq;
      const rec = players.get(id) || {id, name:'训练家', points:0};
      const renamed = msg.nicknamePending !== false || !players.has(id)
        ? setNickname(rec, msg.name) : false;
      rec.level = normalizeLevel(msg.level);
      players.set(id, rec);
      if (renamed) writeBoard();
      else saveBoard();
      client.player = rec;
      client.send({t:'ok',...nicknameReply(rec),...playerRankPacket(rec),receipts:rec.recentRewards || []});
      broadcast(boardPacket());
    } else if (msg.t === 'join'){
      refreshPlayerModeration();
      if (isPokecardMatchBanned(client.player)) {
        rejectPokecardMatchBan(client);
        return;
      }
      if (!client.player){
        client.send({t:'error', code:'identity-required', msg:'匹配前需要提交玩家资料'});
        return;
      }
      const p = client.player || {id: 'u' + (roomSeq++), name: '训练家', level: 1, points: 0};
      client.player = p;
      const lineup = safeLineup(msg.lineup);
      if (!lineup.some(Boolean)){ client.send({t: 'error', msg: '阵容为空'}); return; }
      const skills = safeSkillSets(msg.skills);
      const items = safeSlotCards(msg.items, 40000, 49999).map((key, i) => lineup[i] ? key : '');
      const pokemonLevels = safePokemonLevels(msg.pokemonLevels,lineup);
      const natures = Array.isArray(msg.natures) ? msg.natures.slice(0,lineup.length) : [];
      const me = {
        client, id: p.id, name: p.name, level: p.level, points: p.points,
        lineup, skills, items, natures, megaChoices:safeLineup(msg.megaChoices), pokemonLevels, build:msg.build,
        deadline:Date.now()+MATCH_TIMEOUT
      };
      me.cards = battle.roster(me);
      if (!me.cards){
        client.send({t:'error',code:'bad-lineup',msg:`需要三只可上阵的宝可梦，种族值总和不能超过 ${battle.TEAM_BST_LIMIT}。`});
        return;
      }
      me.averagePokemonLevel = Math.floor(me.cards.reduce((sum,card) => sum + card.level,0) / me.cards.length);
      me.skills = me.cards.map(card => card.skillKey);
      me.natures = me.cards.map(card => card.natureIndex);
      queue = queue.filter(x => x !== joined && x.id !== p.id);
      joined = me;
      queue.push(me);
      client.send({t: 'waiting', count: queue.length});
      tryMatch();
    } else if (msg.t === 'leave'){
      joinRequest++;
      if (joined){ queue = queue.filter(x => x !== joined); joined = null; }
    } else if (msg.t === 'report'){
      const id = String(msg.id || (client.player && client.player.id) || '').slice(0, 32);
      if (id){
        const rec = players.get(id) || {id, name: '训练家', level: 1, points: 0};
        const renamed = msg.nicknamePending !== false || !players.has(id)
          ? setNickname(rec, msg.name) : false;
        rec.level = normalizeLevel(msg.level, rec.level || 1);
        players.set(id, rec);
        if (joined && joined.id === id) joined.points = rec.points;
        if (renamed) writeBoard();
        else saveBoard();
        broadcast(boardPacket());
        client.send({t: 'reported', ...nicknameReply(rec)});
      }
    } else if (msg.t === 'nickname'){
      const id = typeof msg.id === 'string' ? msg.id.slice(0, 32) : '';
      const rec = players.get(id);
      client.send(rec ? {t: 'nickname', ...nicknameReply(rec)} : {t: 'nickname', id});
    }
  };
});

let lastCount = -1;
let rankRetryAt = 0;
setInterval(() => {
  if (Date.now() >= rankRetryAt && !settleRankSeason()) rankRetryAt = Date.now() + 5000;
  if (queue.length && Date.now() >= versionExpires) checkPublishedBuild().then(tryMatch);
  tryMatch();
  if (queue.length && queue.length !== lastCount){
    lastCount = queue.length;
    broadcast({t: 'waiting', count: queue.length});
  }
}, TICK);

loadBoard();
loadPokecardMatchBans();
refreshPlayerModeration();
settleRankSeason();
server.listen(PORT, () => {
  console.log('pokemon pvp server listening on :' + PORT);
  console.log('健康检查 http://127.0.0.1:' + PORT + '/health');
});
