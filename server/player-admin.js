'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {parseArgs} = require('node:util');

const usage = `用法
  node player-admin.js find    --name "昵称片段" [--dir 服务目录]
  node player-admin.js remove  --name "完整昵称" [--dir 服务目录]
  node player-admin.js restore --name "完整昵称" [--dir 服务目录]
  node player-admin.js remove  --id 玩家ID      [--dir 服务目录]
  node player-admin.js restore --id 玩家ID      [--dir 服务目录]

--dir 指定匹配服务目录，用于定位 player-removals，默认为脚本所在目录。
--board 指定排行榜存档文件，默认为服务目录下的 board.json。
移出后玩家从榜单和匹配队列隐藏。恢复时重新显示原有记录。`;

const normalizeName = name => typeof name === 'string' ? name.normalize('NFKC').trim().toLowerCase() : '';
const markerName = id => Buffer.from(id, 'utf16le').toString('hex') + '.ban';

function main(){
  const {positionals:[action, ...extra], values} = parseArgs({
    allowPositionals: true,
    options: {name:{type:'string'}, id:{type:'string'}, dir:{type:'string'}, board:{type:'string'}, help:{type:'boolean',short:'h'}}
  });
  if (values.help || (!action && !Object.keys(values).length)){ console.log(usage); return; }
  if (extra.length || !['find','remove','restore'].includes(action) || Boolean(values.name) === Boolean(values.id)){
    throw new Error('请指定一个操作和一个昵称或 ID。运行 --help 查看用法。');
  }
  const directory = path.resolve(values.dir || __dirname);
  const boardPath = values.board ? path.resolve(values.board) : path.join(directory, 'board.json');
  const removalDirectory = path.join(directory, 'player-removals');
  let data;
  try { data = fs.readFileSync(boardPath, 'utf8'); }
  catch (error){
    if (error.code !== 'ENOENT') throw error;
    throw new Error(`找不到排行榜存档 ${boardPath}。请确认服务里的 BOARD_FILE 路径，再通过 --board 指定。`);
  }
  const snapshot = JSON.parse(data);
  const players = Array.isArray(snapshot) ? snapshot : snapshot?.players;
  if (!Array.isArray(players)) throw new Error(`排行榜存档格式无效：${boardPath}`);
  const requested = normalizeName(values.name);
  if (values.name && !requested) throw new Error('昵称不能为空白');
  const matches = players.filter(player => {
    if (!player || typeof player.id !== 'string' || !player.id || player.id.length > 32) return false;
    if (values.id) return player.id === values.id;
    const name = normalizeName(player.name);
    return action === 'find' ? name.includes(requested) : name === requested;
  });
  const summary = player => ({
    ID:player.id, 昵称:player.name, 等级:player.level, 积分:player.points,
    移除标记:fs.existsSync(path.join(removalDirectory, markerName(player.id))) ? '已设置' : '未设置'
  });
  if (!matches.length) throw new Error('找不到匹配玩家，请先用 find 查询昵称或确认玩家 ID。');
  if (action === 'find'){ console.table(matches.map(summary)); return; }
  if (matches.length !== 1){
    console.table(matches.map(summary));
    throw new Error('昵称命中多名玩家，请改用 --id。');
  }
  const [player] = matches;
  const file = path.join(removalDirectory, markerName(player.id));
  if (action === 'remove'){
    fs.mkdirSync(removalDirectory, {recursive:true});
    try { fs.writeFileSync(file, '', {flag:'wx', mode:0o600}); }
    catch (error){ if (error.code !== 'EEXIST') throw error; }
  } else {
    try { fs.unlinkSync(file); }
    catch (error){ if (error.code !== 'ENOENT') throw error; }
  }
  console.table([summary(player)]);
}

try { main(); }
catch (error){
  console.error(error.message);
  process.exitCode = 1;
}
