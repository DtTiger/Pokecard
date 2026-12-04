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

const BOARD_FILE = path.join(__dirname, 'board.json');

const PORT = Number(process.argv[2] || process.env.PORT || 8788);
const TICK = 500;
const MAX_ENHANCEMENT = 100;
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
const players = new Map();       // id → {id, name, level, points}
/* 榜单落盘：重启不丢分 */
function loadBoard(){
  try {
    const raw = JSON.parse(fs.readFileSync(BOARD_FILE, 'utf8'));
    if (Array.isArray(raw)) for (const p of raw){
      if (p && p.id) players.set(String(p.id), {
        id: String(p.id), name: safeName(p.name), level: Number(p.level) || 1, points: Math.max(0, Number(p.points) || 0)
      });
    }
    console.log('[board] 载入 ' + players.size + ' 名玩家');
  } catch (e){
    console.log('[board] 还没有存档，从空榜单开始');
  }
}
let saveTimer = 0;
function saveBoard(){
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = 0;
    try { fs.writeFileSync(BOARD_FILE, JSON.stringify([...players.values()]), 'utf8'); }
    catch (e){ console.log('[board] 写盘失败', e.message); }
  }, 800);
}
/** @type {Array<{client:any,id:string,name:string,level:number,points:number,lineup:string[],skills:string[],items:string[],evolutions:string[],enhancements:Record<string,number>|null,build:string}>} */
let queue = [];
let roomSeq = 1;

const NAME_BAD = ['傻逼', '煞笔', '智障', '脑残', '杂种', '混蛋', '去死', '尼玛', '色情', '约炮', '杀人', '恐怖', '加微信', '代练', '外挂',
  '主席', '总统', '总理', '书记', '政府', '公安', '警察', '解放军', '管理员', '官方', '客服', 'admin', 'gm', 'system'];

function safeName(raw){
  let name = String(raw == null ? '' : raw).trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 8);
  if (!name) return '训练家';
  const low = name.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]/g, '');
  if (NAME_BAD.some(w => low.includes(w))) return '训练家';
  return name;
}
function safeLineup(list){
  if (!Array.isArray(list)) return [];
  return list.slice(0, 3).map(k => typeof k === 'string' && /^\d{1,6}:\d{1,6}$/.test(k) ? k : '');
}
function safeSlotCards(list, minId, maxId){
  if (!Array.isArray(list) || list.length !== 3) return ['', '', ''];
  return Array.from(list, key => {
    if (typeof key !== 'string' || !/^\d{1,6}:\d{1,6}$/.test(key)) return '';
    const id = Number(key.split(':')[0]);
    return id >= minId && id <= maxId ? key : '';
  });
}
function safeEnhancements(levels, lineup){
  if (!levels || typeof levels !== 'object' || Array.isArray(levels)) return null;
  return Object.fromEntries(lineup.filter(Boolean).flatMap(key => {
    const level = levels[key];
    return Number.isInteger(level) && level > 0 && level <= MAX_ENHANCEMENT ? [[key, level]] : [];
  }));
}
function boardList(){
  return [...players.values()]
    .sort((a, b) => b.points - a.points)
    .slice(0, 50)
    .map(p => ({id: p.id, name: p.name, level: p.level, points: p.points}));
}
const clients = new Set();          // 所有在线连接（含不在队列的）
function broadcast(obj){
  const data = encodeFrame(JSON.stringify(obj));
  for (const c of clients){ try { c.socket.write(data); } catch (e){} }
}

function tryMatch(){
  const now = Date.now();
  if (!publishedBuild || now >= versionExpires) return;
  queue = queue.filter(item => {
    if (item.build === publishedBuild) return true;
    requireUpdate(item.client);
    return false;
  });
  for (let i = 0; i < queue.length; i++){
    for (let j = i + 1; j < queue.length; j++){
      const a = queue[i], b = queue[j];
      if (!a.client.alive || !b.client.alive) continue;
      // 配对成功
      queue = queue.filter(x => x !== a && x !== b);
      const room = 'r' + (roomSeq++).toString(36);
      const seed = crypto.randomBytes(4).readUInt32BE(0);
      const relaysEnhancements = a.enhancements !== null && b.enhancements !== null;
      const pack = (foe, firstSide) => ({
        t: 'matched', room, seed, firstSide,
        foe: {id: foe.id, name: foe.name, level: foe.level, points: foe.points, lineup: foe.lineup,
              skills: foe.skills, items: foe.items, evolutions: foe.evolutions,
              ...(relaysEnhancements ? {enhancements: foe.enhancements} : {})}
      });
      const aFirst = a.id <= b.id;
      a.client.send(pack(b, aFirst ? 'me' : 'foe'));
      b.client.send(pack(a, aFirst ? 'foe' : 'me'));
      console.log(`[match] ${a.id}(${a.level}) vs ${b.id}(${b.level}) room=${room}`);
      return;
    }
  }
}

/* ---------------- HTTP ---------------- */
const server = http.createServer((req, res) => {
  if (req.url === '/health'){
    res.writeHead(200, {'content-type': 'text/plain; charset=utf-8'});
    res.end('ok ' + queue.length);
    return;
  }
  if (req.url === '/board'){
    res.writeHead(200, {'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*'});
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
    if (msg.t === 'join' || msg.t === 'report' || msg.t === 'result'){
      const request = msg.t === 'join' ? ++joinRequest : joinRequest;
      if (!validBuild(msg.build)){ requireUpdate(client); return; }
      const build = await checkPublishedBuild();
      if (!client.alive || (msg.t === 'join' && request !== joinRequest)) return;
      if (!build){
        client.send({t: 'error', code: 'version-unavailable', msg: '暂时无法确认游戏版本'});
        return;
      }
      if (msg.build !== build){ requireUpdate(client); return; }
    }
    if (msg.t === 'hello'){
      const id = String(msg.id || '').slice(0, 32) || 'anon' + roomSeq;
      const rec = {
        id,
        name: safeName(msg.name),
        level: Math.max(1, Math.min(999, Number(msg.level) || 1)),
        points: Math.max(0, Number(msg.points) || 0)
      };
      players.set(id, rec);
      saveBoard();
      client.player = rec;
      client.send({t: 'ok', id});
      broadcast({t: 'board', list: boardList()});
    } else if (msg.t === 'join'){
      const p = client.player || {id: 'u' + (roomSeq++), name: '训练家', level: 1, points: 0};
      client.player = p;
      const lineup = safeLineup(msg.lineup);
      if (!lineup.some(Boolean)){ client.send({t: 'error', msg: '阵容为空'}); return; }
      const skills = safeSlotCards(msg.skills, 30000, 39999).map((key, i) => lineup[i] ? key : '');
      const items = safeSlotCards(msg.items, 40000, 49999).map((key, i) => lineup[i] ? key : '');
      const evolutions = safeSlotCards(msg.evolutions, 10001, 29999).map((key, i) => lineup[i] && items[i] === '40008:0' ? key : '');
      const me = {
        client, id: p.id, name: p.name, level: p.level, points: p.points,
        lineup, skills, items, evolutions, enhancements: safeEnhancements(msg.enhancements, lineup), build: msg.build
      };
      if (joined) queue = queue.filter(x => x !== joined);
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
        const rec = players.get(id) || {id, name: safeName(msg.name), level: 1, points: 0};
        rec.name = safeName(msg.name || rec.name);
        rec.level = Math.max(1, Math.min(999, Number(msg.level) || rec.level));
        rec.points = Math.max(0, Number(msg.points) || rec.points);
        players.set(id, rec);
        if (joined && joined.id === id) joined.points = rec.points;
        saveBoard();
        broadcast({t: 'board', list: boardList()});
        client.send({t: 'reported'});
      }
    } else if (msg.t === 'result'){
      if (joined && players.has(joined.id)){
        const rec = players.get(joined.id);
        rec.points = Math.max(0, Number(msg.points) || rec.points);
        joined.points = rec.points;
        saveBoard();
        broadcast({t: 'board', list: boardList()});
      }
      if (joined){ queue = queue.filter(x => x !== joined); joined = null; }
    }
  };
});

let lastCount = -1;
setInterval(() => {
  if (queue.length && Date.now() >= versionExpires) checkPublishedBuild().then(tryMatch);
  tryMatch();
  if (queue.length && queue.length !== lastCount){
    lastCount = queue.length;
    broadcast({t: 'waiting', count: queue.length});
  }
}, TICK);

loadBoard();
server.listen(PORT, () => {
  console.log('pokemon pvp server listening on :' + PORT);
  console.log('健康检查 http://127.0.0.1:' + PORT + '/health');
});
