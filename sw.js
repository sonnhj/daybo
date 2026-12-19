// 오프라인에서도 열리도록 앱 파일을 저장해 둔다. 파일을 고치면 VERSION을 올린다.
const VERSION = 'daybo-v27';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'db.js', 'image.js', 'manifest.webmanifest', 'icon-192.png', 'icon-180.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// 네트워크를 먼저 쓰고, 안 되면 저장해 둔 파일을 쓴다 (고친 내용이 바로 보이게)
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    // 폰에 10분 동안 남아 있는 예전 파일 대신, 항상 서버에 새 파일이 있는지 확인한다
    fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(res => {
      const copy = res.clone();
      caches.open(VERSION).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
