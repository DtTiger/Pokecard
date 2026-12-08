(() => {
  /*__UI_LOCALE__*/
  const {path, mirror, integrity} = __POKECARD_ASSETS__;
  const boot = document.getElementById('gameBoot');
  const local = new URL(path, location.href);
  const BUILD = (document.querySelector('meta[name="pokecard-build"]') || {}).content || '';
  const ONLINE = location.protocol === 'http:' || location.protocol === 'https:';
  const bootMessages = {
    en: ['Preparing Pokémon packs…', 'A new version is available. Updating…', 'Could not load the game. Please try again.', 'Retry'],
    zh: ['正在准备宝可梦卡包…', '发现新版本，正在更新…', '暂时无法加载卡包，请重试。', '重试'],
    'zh-Hant': ['正在準備寶可夢卡包…', '發現新版本，正在更新…', '暫時無法載入卡包，請重試。', '重試']
  };
  const bootLanguage = () => detectUiLanguage(code => Object.hasOwn(bootMessages, code));
  document.documentElement.lang = bootLanguage();
  bootText(0);

  async function fetchResource(url, options, timeout, read) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(url, {...options, signal: controller.signal});
      if (!response.ok) throw new Error('Game resource unavailable');
      return await read(response);
    } finally {
      clearTimeout(timer);
    }
  }

  /* ---------- 强制更新：页面版本和 version.json 不一致就不让进游戏 ---------- */
  function bootText(message, retry){
    const text = bootMessages[bootLanguage()];
    boot.hidden = false;
    const span = boot.querySelector('.boot-text') || boot.querySelector('span');
    if (span) span.textContent = text[message];
    const spin = boot.querySelector('.boot-spin');
    if (spin) spin.hidden = !!retry;              // 出错待重试时不用再转圈
    const button = boot.querySelector('button');
    if (button){
      button.textContent = text[3];
      button.hidden = !retry;
      if (retry) button.onclick = () => location.reload();
    }
  }
  async function readLatestBuild(){
    try {
      const data = await fetchResource('version.json?t=' + Date.now(),
        {cache: 'no-store'}, 4500, response => response.json());
      return String(data.build || '');
    } catch { return ''; }
  }
  async function hardRefresh(){
    bootText(1);
    try {
      const regs = navigator.serviceWorker ? await navigator.serviceWorker.getRegistrations() : [];
      const scope = new URL('./', location.href).href;
      await Promise.all(regs.filter(reg => reg.scope === scope).map(reg => reg.unregister()));
    } catch {}
    try {
      // 绕开旧首页缓存，保留已下载的脚本和卡图。
      const next = new URL('%69ndex.html', location.href);
      next.search = location.search;
      next.hash = location.hash;
      next.searchParams.set('pokecard-retry', Date.now());
      location.replace(next);
      return;
    } catch {}
    location.reload();
  }
  async function ensureLatest(){
    if (!ONLINE || !BUILD) return true;
    const latest = await readLatestBuild();
    if (!latest || latest === BUILD){
      try { sessionStorage.removeItem('pk-update-try'); } catch {}
      return true;
    }
    try {
      const tries = Number(sessionStorage.getItem('pk-update-try') || 0);
      if (tries >= 3) return true;                 // 服务器/CDN 还没同步，别把自己锁死
      sessionStorage.setItem('pk-update-try', String(tries + 1));
    } catch {
      if (new URL(location.href).searchParams.has('pokecard-retry')) return true;
    }
    await hardRefresh();
    return false;
  }
  function watchFreshness(){
    if (!ONLINE || !BUILD) return;
    const check = () => ensureLatest();
    setInterval(check, 90 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  }

  function download(url, timeout) {
    return fetchResource(url, {integrity, credentials: 'omit'}, timeout, response => response.blob());
  }

  async function openGame() {
    if (location.protocol === 'file:') {
      await runScript(local.href);
      return;
    }
    const cache = await window.caches?.open('pokecard-scripts-v1').catch(() => null);
    const cached = await cache?.match(local.href).catch(() => null);
    let game = cached ? await cached.blob() : null;
    if (!game) {
      try {
        game = await download(local, 20000);
      } catch {
        game = await download(new URL(path, mirror), 5000);
      }
    }

    const scriptBlob = new Blob([game], {type: 'text/javascript'});
    const blobUrl = URL.createObjectURL(scriptBlob);
    try {
      await runScript(blobUrl);
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
    if (cache && !cached) {
      await cache.put(local.href, new Response(scriptBlob)).then(async () => {
        const bundles = await cache.keys();
        await Promise.all(bundles.filter(request => request.url !== local.href)
          .slice(0, -2).map(request => cache.delete(request)));
      }).catch(() => {});
    }
  }

  function runScript(url) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = url;
      script.onload = resolve;
      script.onerror = reject;
      document.body.appendChild(script);
    });
  }

  ensureLatest().then(ok => {
    if (!ok) return;                              // 正在强更，别启动旧版本
    return openGame().then(() => {
      boot.hidden = true;
      document.dispatchEvent(new Event('pokecardready'));
      watchFreshness();
    });
  }).catch(() => {
    bootText(2, true);
  });
})();
