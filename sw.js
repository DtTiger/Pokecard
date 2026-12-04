/* Pokecard 离线缓存 —— 由 assemble.py 生成，请勿手改 */
const BUILD = '39e897b32d249879';
const PAGE_PREFIX = 'pokecard-page-';
const PAGE_CACHE = PAGE_PREFIX + BUILD;
const ART_CACHE = 'pokecard-assets-v2';
const PAGE = new URL(self.registration.scope);
const INDEX = new URL('index.html', PAGE);
const ART = new URL('art/', PAGE);
const MIRROR = new URL("https://dttiger-pokecard-assets.pages.dev/");
const SCRIPTS = 'pokecard-scripts-v1';
const BUNDLE = "assets/game.39e897b32d249879.js";
const BUNDLE_URL = new URL(BUNDLE, PAGE);
const INTEGRITY = "sha384-oHFK/qo4LIrz2WGBxhkkSxunt8J/LD+ZDll0mbK0XEQrekV93o6YyUg48NYn3ceG";
let retryMirrorAfter = 0;
const isLegacy = name => /^pokecard-[a-f0-9]{8}$/.test(name);
const isHome = url => url.origin === PAGE.origin &&
  (url.pathname === PAGE.pathname || url.pathname === INDEX.pathname);
async function isCurrentPage(response) {
  const marker = `name="pokecard-build" content="${BUILD}"`;
  return response.ok && response.headers.get('content-type')?.includes('text/html') &&
    (await response.clone().text()).includes(marker);
}
async function saveCurrentPage(cache, response) {
  if (await isCurrentPage(response)) await cache.put(PAGE.href, response);
}

self.addEventListener('install', event => {
  if (!self.registration.active) return;
  event.waitUntil((async () => {
    const pageUrl = new URL(PAGE);
    pageUrl.searchParams.set('pokecard-build', BUILD);
    const page = await fetch(pageUrl, {cache: 'reload'});
    if (!(await isCurrentPage(page))) throw new Error('The new game page is not published yet');

    const scripts = await caches.open(SCRIPTS);
    if (!(await scripts.match(BUNDLE_URL.href))) {
      const options = {integrity: INTEGRITY, credentials: 'omit'};
      let script;
      try {
        script = await fetch(new URL(BUNDLE, MIRROR), {...options,
          signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined});
        if (!script.ok) throw new Error('Resource mirror failed');
      } catch {
        script = await fetch(BUNDLE_URL, options);
      }
      if (!script.ok) throw new Error('The new game script is unavailable');
      await scripts.put(BUNDLE_URL.href, new Response(await script.blob()));
    }
    await (await caches.open(PAGE_CACHE)).put(PAGE.href, page);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const page = await caches.open(PAGE_CACHE);
    const upgrading = !!(await page.match(PAGE.href));
    const keys = await caches.keys();
    const oldPages = keys.filter(name => name.startsWith(PAGE_PREFIX) && name !== PAGE_CACHE);
    await Promise.all(oldPages.slice(0, -1).map(name => caches.delete(name)));
    await self.clients.claim();
    if (!upgrading) return;
    for (const client of await self.clients.matchAll({type: 'window'})) {
      if (isHome(new URL(client.url))) client.navigate(client.url).catch(() => {});
    }
  })());
});

self.addEventListener('message', event => {
  const data = event.data;
  if (!event.source?.url || !isHome(new URL(event.source.url))) return;
  if (data?.type !== 'cache-open-page' || data.build !== BUILD) return;
  event.waitUntil((async () => {
    const cache = await caches.open(PAGE_CACHE);
    if (await cache.match(PAGE.href)) return;
    const response = await fetch(event.source.url, {mode: 'same-origin', cache: 'only-if-cached'});
    await saveCurrentPage(cache, response);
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

async function fetchArt(request, url) {
  if (Date.now() >= retryMirrorAfter) {
    try {
      const mirrorURL = new URL('art/' + url.pathname.slice(ART.pathname.length) + url.search, MIRROR);
      const response = await fetch(mirrorURL, {
        credentials: 'omit',
        signal: AbortSignal.timeout ? AbortSignal.timeout(2500) : undefined
      });
      // 同源图片请求可直接交给页面，也可供 Canvas 读取。
      if (response.ok && response.headers.get('content-type')?.startsWith('image/')) {
        return new Response(await response.blob(), {
          headers: {'Content-Type': response.headers.get('content-type')}
        });
      }
    } catch (error) {
      retryMirrorAfter = Date.now() + 30 * 1000;
    }
  }
  return fetch(request);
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
      const response = home ? await fetch(request, {cache: 'reload'}) : await fetchArt(request, url);
      if (cache && home) write = saveCurrentPage(cache, response.clone());
      else if (cache && response.ok && response.status !== 206) {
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
