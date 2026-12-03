/* Pokecard 离线缓存 —— 由 assemble.py 生成，请勿手改 */
const BUILD = '624bf630';
const PAGE_PREFIX = 'pokecard-page-';
const PAGE_CACHE = PAGE_PREFIX + BUILD;
const ART_CACHE = 'pokecard-assets-v2';
const PAGE = new URL(self.registration.scope);
const INDEX = new URL('index.html', PAGE);
const ART = new URL('art/', PAGE);
const isLegacy = name => /^pokecard-[a-f0-9]{8}$/.test(name);
const isHome = url => url.origin === PAGE.origin &&
  (url.pathname === PAGE.pathname || url.pathname === INDEX.pathname);
const isHtml = response => response.ok &&
  response.headers.get('content-type')?.includes('text/html');

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await caches.open(PAGE_CACHE);
    const keys = await caches.keys();
    const oldPages = keys.filter(name => name.startsWith(PAGE_PREFIX) && name !== PAGE_CACHE);
    await Promise.all(oldPages.slice(0, -1).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  const data = event.data;
  if (data?.type !== 'cache-open-page' || data.build !== BUILD || !event.source?.url) return;
  const url = new URL(event.source.url);
  if (!isHome(url)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(PAGE_CACHE);
    if (await cache.match(PAGE.href)) return;
    const response = await fetch(url, {mode: 'same-origin', cache: 'only-if-cached'});
    if (isHtml(response)) await cache.put(PAGE.href, response);
  })().catch(() => {}));
});

async function previousCacheMatch(request, home) {
  const keys = await caches.keys();
  for (const name of keys.reverse()) {
    const previousPage = home && name.startsWith(PAGE_PREFIX) && name !== PAGE_CACHE;
    if (!previousPage && !isLegacy(name)) continue;
    const key = home ? (previousPage ? PAGE.href : INDEX.href) : request;
    const hit = await caches.match(key, {cacheName: name});
    if (hit) return hit;
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const home = request.mode === 'navigate' && isHome(url);
  const art = url.origin === ART.origin && url.pathname.startsWith(ART.pathname);
  if (!home && !art) return;

  const key = home ? PAGE.href : request;
  let write;
  const reply = (async () => {
    const cache = await caches.open(home ? PAGE_CACHE : ART_CACHE).catch(() => null);
    const hit = await cache?.match(key).catch(() => null);
    if (hit) return hit;
    if (!home) {
      const previous = await previousCacheMatch(request, false).catch(() => null);
      if (previous) {
        if (cache) write = cache.put(key, previous.clone());
        return previous;
      }
    }
    try {
      const response = home ? await fetch(request, {cache: 'no-cache'}) : await fetch(request);
      if (cache && (home ? isHtml(response) : response.ok && response.status !== 206)) {
        write = cache.put(key, response.clone());
      }
      return response;
    } catch (error) {
      const previous = home && await previousCacheMatch(request, true).catch(() => null);
      if (previous) return previous;
      throw error;
    }
  })();
  event.respondWith(reply);
  event.waitUntil(reply.then(() => write).catch(() => {}));
});
