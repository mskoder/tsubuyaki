const CACHE_NAME = 'tsubuyaki-v12';
const ASSETS = ['./', './index.html', './scrap.html', './manifest.json', './icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      for (const url of ASSETS) {
        try {
          const req = new Request(url, { cache: 'reload' });
          const res = await fetch(req);
          if (res && res.ok) {
            await cache.put(url, res.clone());
          }
        } catch (err) {
          // 個別アセット失敗で全体インストールが落ちないようにする
        }
      }
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

async function fetchWithTimeout(request, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function getOfflinePage(cache) {
  const byIndex = await cache.match('./index.html', { ignoreSearch: true });
  if (byIndex) return byIndex;
  const byRoot = await cache.match('./', { ignoreSearch: true });
  if (byRoot) return byRoot;
  return new Response('オフラインキャッシュが見つかりません。オンライン時に一度ページを再読み込みしてください。', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const reqUrl = new URL(e.request.url);
  if (reqUrl.origin !== self.location.origin) return;

  // ページ表示（HTML）：3.5秒タイムアウト付き Network First → 失敗・オフライン時は即キャッシュ返却
  if (e.request.mode === 'navigate') {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const res = await fetchWithTimeout(e.request, 3500);
        if (res && res.ok && !res.redirected) {
          cache.put('./index.html', res.clone());
          cache.put('./', res.clone());
        }
        return res;
      } catch (err) {
        return getOfflinePage(cache);
      }
    })());
    return;
  }

  // 静的ファイル（icon.png / manifest.json 等）：Network First（3秒タイムアウト）→ キャッシュフォールバック
  e.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const res = await fetchWithTimeout(e.request, 3000);
      if (res && res.ok) {
        cache.put(e.request, res.clone());
      }
      return res;
    } catch (err) {
      const cached = await cache.match(e.request, { ignoreSearch: true });
      if (cached) return cached;
      return new Response('', { status: 504 });
    }
  })());
});
