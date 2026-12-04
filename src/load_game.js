(() => {
  const {path, mirror, integrity} = __POKECARD_ASSETS__;
  const boot = document.getElementById('gameBoot');
  const local = new URL(path, location.href);
  const BUILD = (document.querySelector('meta[name="pokecard-build"]') || {}).content || '';
  const ONLINE = location.protocol === 'http:' || location.protocol === 'https:';

  /* ---------- 强制更新：页面版本和 version.json 不一致就不让进游戏 ---------- */
  function bootText(text, retry){
    boot.hidden = false;
    const span = boot.querySelector('.boot-text') || boot.querySelector('span');
    if (span) span.textContent = text;
    const spin = boot.querySelector('.boot-spin');
    if (spin) spin.hidden = !!retry;              // 出错待重试时不用再转圈
    const button = boot.querySelector('button');
    if (button){
      button.hidden = !retry;
      if (retry) button.onclick = () => location.reload();
    }
  }
  async function readLatestBuild(){
    try {
      const res = await fetch('version.json?t=' + Date.now(), {cache: 'no-store'});
      if (!res.ok) return '';
      const data = await res.json();
      return String(data.build || '');
    } catch { return ''; }
  }
  async function hardRefresh(){
    bootText('发现新版本，正在更新…');
    try {
      const regs = navigator.serviceWorker ? await navigator.serviceWorker.getRegistrations() : [];
      await Promise.all(regs.map(reg => reg.unregister()));
    } catch {}
    try {
      if (window.caches){
        const keys = await caches.keys();
        await Promise.all(keys.map(key => caches.delete(key)));
      }
    } catch {}
    location.reload();
  }
  async function ensureLatest(){
    if (!ONLINE || !BUILD) return true;
    const latest = await readLatestBuild();
    if (!latest || latest === BUILD){ sessionStorage.removeItem('pk-update-try'); return true; }
    const tries = Number(sessionStorage.getItem('pk-update-try') || 0);
    if (tries >= 3) return true;                 // 服务器/CDN 还没同步，别把自己锁死
    sessionStorage.setItem('pk-update-try', String(tries + 1));
    await hardRefresh();
    return false;
  }
  function watchFreshness(){
    if (!ONLINE || !BUILD) return;
    const check = async () => {
      const latest = await readLatestBuild();
      if (latest && latest !== BUILD) hardRefresh();
    };
    setInterval(check, 90 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  }

  async function download(url, signal) {
    const response = await fetch(url, {integrity, signal, credentials: 'omit'});
    if (!response.ok) throw new Error('Game download failed');
    return response.blob();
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
      const signal = AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined;
      try {
        game = await download(new URL(path, mirror), signal);
      } catch {
        game = await download(local);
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
    return openGame().then(() => { boot.hidden = true; watchFreshness(); });
  }).catch(() => {
    boot.hidden = false;
    const span = boot.querySelector('.boot-text') || boot.querySelector('span');
    if (span) span.textContent = document.documentElement.lang.startsWith('en')
      ? 'The game could not load.' : '暂时无法加载卡包，请重试。';
    const spin = boot.querySelector('.boot-spin');
    if (spin) spin.hidden = true;
    const button = boot.querySelector('button');
    if (button){
      button.hidden = false;
      button.onclick = () => location.reload();
    }
  });
})();
