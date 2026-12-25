// Alula 輕量安全 PWA Service Worker（Network-First，絕不攔截 API / Supabase / R2 / Vite 雜湊分包請求）
const CACHE_NAME = 'alula-shell-v2';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(['/alula-mark.png', '/alula-logo.jpg'])).catch(() => {}),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // 絕不攔截跨網域（Supabase / Cloudflare R2 / Google Fonts）、/api/ 端點，或 Vite 雜湊資源（/assets/）
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/assets/')
  ) {
    return;
  }

  // 頁面導覽與圖示資源採用 Network-First：有網永遠取最新版本，斷網時才退回快取
  event.respondWith(
    fetch(req)
      .then((resp) => {
        if (resp && resp.ok && resp.type === 'basic') {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return resp;
      })
      .catch(() => {
        if (req.mode === 'navigate') {
          return caches.match(req).then((cached) => cached || caches.match('/'));
        }
        return caches.match(req);
      }),
  );
});
