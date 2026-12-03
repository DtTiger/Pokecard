(() => {
  const {path, mirror, integrity} = __POKECARD_ASSETS__;
  const boot = document.getElementById('gameBoot');
  const local = new URL(path, location.href);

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

  openGame().then(() => { boot.hidden = true; }).catch(() => {
    boot.querySelector('span').textContent = document.documentElement.lang.startsWith('en')
      ? 'The game could not load.' : '暂时无法加载卡包，请重试。';
    boot.querySelector('button').hidden = false;
    boot.querySelector('button').onclick = () => location.reload();
  });
})();
