// 用 Node 自带 WebSocket 客户端验证服务器：握手、帧、匹配、名单
const url = process.argv[2] || 'ws://127.0.0.1:8788';
const build = process.argv[3] || require('../version.json').build;
function client(id, level, lineup, delay){
  return new Promise(resolve => {
    const ws = new WebSocket(url);
    const log = [];
    ws.onopen = () => {
      setTimeout(() => {
        ws.send(JSON.stringify({t:'hello', id, name:'测试'+id, level, points:10}));
        ws.send(JSON.stringify({t:'join', build, lineup}));
      }, delay);
    };
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      log.push(m.t + (m.t === 'matched' ? `(foe=${m.foe.name}/${m.foe.level})` : ''));
      if (m.t === 'matched'){ setTimeout(() => { ws.close(); resolve({id, log, foe: m.foe, seed: m.seed}); }, 200); }
      if (m.t === 'error'){ ws.close(); resolve({id, log, error: m.code || m.msg}); }
    };
    ws.onerror = () => resolve({id, log:['error'], err:true});
    setTimeout(() => { try { ws.close(); } catch(e){} resolve({id, log, timeout:true}); }, 12000);
  });
}
(async () => {
  const a = client('A1', 6, ['6:250','448:476'], 300);
  const b = client('B2', 7, ['133:175','150:550'], 900);
  const res = await Promise.all([a, b]);
  console.log(JSON.stringify(res, null, 1));
  if (res.some(entry => !entry.foe)) process.exitCode = 1;
})();
