/* Pokecard 离线缓存 —— 由 assemble.py 生成，请勿手改 */
const CACHE = 'pokecard-a1c0369e';
const CORE = ['./', './index.html'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).catch(() => {})
    .then(() => self.skipWaiting()));
});
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    // 页面：直接给本地副本；半小时内不重复拉整页，过期了再在后台悄悄更新
    e.respondWith((async () => {
      const cached = await caches.match('./index.html');
      if (!cached) {
        const res = await fetch(req);
        if (res && res.ok) caches.open(CACHE).then(c => c.put('./index.html', res.clone()));
        return res;
      }
      const stamp = await caches.match('./__stamp');
      const last = stamp ? Number(await stamp.text()) : 0;
      if (Date.now() - last > 30 * 60 * 1000) {
        caches.open(CACHE).then(async c => {
          await c.put('./__stamp', new Response(String(Date.now())));
          const res = await fetch(req).catch(() => null);
          if (res && res.ok) await c.put('./index.html', res.clone());
        });
      }
      return cached;
    })());
    return;
  }
  // 卡图 / 脚本：缓存优先，拿到的新的就存下来
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
    if (res && res.ok && (res.type === 'basic' || res.type === 'default')) {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(req, copy));
    }
    return res;
  })));
});
