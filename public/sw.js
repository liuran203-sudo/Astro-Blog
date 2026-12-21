/* 流然博客 Service Worker：离线壳 + 静态资源缓存。
 * 更新缓存策略或预缓存清单时请同步修改 VERSION。 */

const VERSION = 'v1-2026-12-21';
const PREFIX = 'solitude-';
const PAGE_CACHE = `${PREFIX}pages-${VERSION}`;
const ASSET_CACHE = `${PREFIX}assets-${VERSION}`;

const ROOT = new URL('./', self.registration.scope).pathname;
const PRECACHE_PAGES = [ROOT, `${ROOT}reader/`];

const OFFLINE_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>暂时离线 · 流然博客</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0f1012; color: #efe6d6; font-family: system-ui, "PingFang SC", "Microsoft YaHei", sans-serif; }
  main { max-width: 26rem; padding: 2rem; text-align: center; }
  h1 { margin: 0 0 .75rem; font-size: 1.35rem; }
  p { margin: 0 0 1.5rem; color: #9a9488; line-height: 1.7; font-size: .95rem; }
  a, button { display: inline-flex; align-items: center; justify-content: center; min-height: 2.5rem; padding: 0 1.25rem; margin: .25rem; border: 0; border-radius: 999px; background: #c98d4e; color: #16120d; font-size: .95rem; text-decoration: none; cursor: pointer; }
  button { background: transparent; color: inherit; box-shadow: inset 0 0 0 1px rgba(255,255,255,.2); }
</style>
</head>
<body>
<main>
  <h1>当前处于离线状态</h1>
  <p>这篇文章还没有缓存到本地。联网后可以继续阅读，已经访问过的页面和书房里的书仍可离线打开。</p>
  <a href="${ROOT}">返回首页</a>
  <button type="button" onclick="location.reload()">重新加载</button>
</main>
</body>
</html>`;

const scopeOrigin = self.location.origin;
const swPath = new URL('./sw.js', self.location.href).pathname;

const extractAssets = (html) => {
  const assets = new Set();
  for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    try {
      const url = new URL(match[1], scopeOrigin);
      if (url.origin === scopeOrigin && /\/_astro\//.test(url.pathname)) {
        assets.add(url.pathname + url.search);
      }
    } catch {
      // Ignore malformed attribute values.
    }
  }
  return assets;
};

const pageKey = (url) => `${url.pathname}${url.search}`;

const matchPage = async (cache, url) => {
  const path = pageKey(url);
  const variants = [path];
  if (path.endsWith('/')) variants.push(path.replace(/\/+$/, '') || '/');
  else variants.push(`${path}/`);
  for (const key of variants) {
    const cached = await cache.match(key);
    if (cached) return cached;
  }
  return undefined;
};

const isAssetRequest = (request, url) => {
  if (request.destination === 'audio' || request.destination === 'video') {
    return false;
  }
  return (
    url.pathname.includes('/_astro/') ||
    ['image', 'style', 'script', 'font'].includes(request.destination) ||
    /^\/(?:covers|og|img|js)\//.test(url.pathname)
  );
};

const cacheFirst = async (request) => {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok) {
    void cache.put(request, response.clone()).catch(() => undefined);
  }
  return response;
};

const staleWhileRevalidate = async (request) => {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) {
        void cache.put(request, response.clone()).catch(() => undefined);
      }
      return response;
    })
    .catch(() => cached);
  if (cached) {
    void network.catch(() => undefined);
    return cached;
  }
  return network;
};

const networkFirstPage = async (request) => {
  const cache = await caches.open(PAGE_CACHE);
  const url = new URL(request.url);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      void cache.put(pageKey(url), response.clone()).catch(() => undefined);
    }
    return response;
  } catch {
    const cached = await matchPage(cache, url);
    if (cached) return cached;
    if (url.pathname !== ROOT) {
      const home = await matchPage(cache, new URL(ROOT, scopeOrigin));
      if (home) return home;
    }
    return new Response(OFFLINE_HTML, {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }
};

// 网络失败时缓存优先的兜底，用于静态资源离线访问。
const cacheFallback = async (request) => {
  try {
    return await cacheFirst(request);
  } catch {
    const cache = await caches.open(ASSET_CACHE);
    const cached = await cache.match(request, { ignoreVary: true });
    if (cached) return cached;
    throw new Error('Asset is unavailable offline');
  }
};

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const pages = await caches.open(PAGE_CACHE);
      const assets = await caches.open(ASSET_CACHE);
      const assetUrls = new Set();
      await Promise.all(
        PRECACHE_PAGES.map(async (path) => {
          try {
            const response = await fetch(path, { cache: 'reload' });
            if (!response.ok) return;
            const html = await response.clone().text();
            await pages.put(path, response);
            extractAssets(html).forEach((url) => assetUrls.add(url));
          } catch {
            // Offline install or a missing page should not block activation.
          }
        }),
      );
      await Promise.all(
        [...assetUrls].map(async (url) => {
          try {
            const response = await fetch(url);
            if (response.ok) await assets.put(url, response);
          } catch {
            // Fonts or optional chunks can fail without breaking the shell.
          }
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([PAGE_CACHE, ASSET_CACHE]);
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith(PREFIX) && !keep.has(name))
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  if (request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== scopeOrigin) return;
  if (url.pathname === swPath) return;

  if (isAssetRequest(request, url)) {
    const immutable = url.pathname.includes('/_astro/');
    event.respondWith(
      immutable
        ? cacheFallback(request)
        : staleWhileRevalidate(request).catch(() =>
            caches
              .open(ASSET_CACHE)
              .then((cache) =>
                cache.match(request, { ignoreVary: true }),
              )
              .then(
                (cached) => cached || Response.error(),
              ),
          ),
    );
    return;
  }

  const acceptsHtml =
    request.mode === 'navigate' ||
    (request.headers.get('accept') || '').includes('text/html');
  if (acceptsHtml) {
    event.respondWith(networkFirstPage(request));
    return;
  }

  // 站内 JSON / XML 等数据（搜索索引、友链、RSS）走缓存并后台刷新。
  event.respondWith(staleWhileRevalidate(request));
});
