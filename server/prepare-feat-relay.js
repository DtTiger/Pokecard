/* Prepare an upgraded relay without replacing the installed ECS configuration. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const [installedPath, outputPath] = process.argv.slice(2);
if (!installedPath || !outputPath || path.resolve(installedPath) === path.resolve(outputPath)) {
  throw new Error('Usage: node prepare-feat-relay.js /path/to/installed/server.js /path/to/staged.js');
}
const reference = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8').replace(/\r\n/g, '\n');
let source = fs.readFileSync(installedPath, 'utf8').replace(/\r\n/g, '\n');
if (!source.includes('function checkPublishedBuild(){') || !source.includes("code: 'update-required'")) {
  throw new Error('The installed server must already have the published-build check.');
}

function span(content, start, end){
  const first = content.indexOf(start);
  const last = content.indexOf(end, first + start.length);
  if (first < 0 || last < 0 || content.indexOf(start, first + start.length) !== -1) {
    throw new Error('Unexpected server structure near ' + start.trim());
  }
  return [first,last];
}
function update(start,end){
  const [currentStart,currentEnd] = span(source,start,end);
  const [nextStart,nextEnd] = span(reference,start,end);
  source = source.slice(0,currentStart) + reference.slice(nextStart,nextEnd) + source.slice(currentEnd);
}
update('/* ---------------- 玩家与匹配队列 ---------------- */','function safeLineup(list){');
update('function safeLineup(list){','function boardList(){');
update('function boardList(){','const clients = ');
update('function tryMatch(){','/* ---------------- HTTP');
update("  client.onmessage = async msg => {","    } else if (msg.t === 'leave'){");
update("    } else if (msg.t === 'report'){","    } else if (msg.t === 'result'){");

if (!source.includes('const MAX_ENHANCEMENT =')){
  source = source.replace('const TICK = 500;', 'const TICK = 500;\nconst MAX_ENHANCEMENT = 100;');
  if (!source.includes('const MAX_ENHANCEMENT =')) throw new Error('Missing enhancement configuration anchor');
}
if (!source.includes('const normalizeLevel =')){
  const anchor = 'const MAX_ENHANCEMENT = 100;';
  const level = reference.match(/^const MAX_LEVEL = .*;\nconst normalizeLevel = .*;$/m)?.[0];
  if (!level || !source.includes(anchor)) throw new Error('Missing level configuration anchor');
  source = source.replace(anchor, anchor + '\n' + level);
}
const boardResponse = '    res.end(JSON.stringify(boardList()));';
if (source.includes(boardResponse) && !source.includes("if (req.url === '/board'){\n    refreshPlayerModeration();")){
  source = source.replace(boardResponse, '    refreshPlayerModeration();\n' + boardResponse);
}
if (!source.includes('\nloadPokecardMatchBans();\n')){
  const startup = '\nloadBoard();\n';
  if (!source.includes(startup)) throw new Error('Missing board initialization anchor');
  source = source.replace(startup, startup + 'loadPokecardMatchBans();\n');
}
fs.writeFileSync(outputPath,source,{flag:'wx'});
