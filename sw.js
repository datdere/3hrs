'use strict';
// 오프라인 동작용 서비스 워커: 앱 파일을 미리 캐시해 두고 캐시에서 먼저 응답한다.
// 배포 워크플로가 VERSION 값을 커밋 해시로 바꿔서, 배포할 때마다 새 캐시로 교체된다.
const VERSION = '__BUILD__';
const CACHE = `my3hrs-${VERSION}`;
const ASSETS = [
  './',
  'index.html',
  'style.css',
  'config.js',
  'app.js',
  'sync.js',
  'manifest.webmanifest',
  'icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // HTTP 캐시를 건너뛰고 새 파일을 받아 둔다 (지난 배포 파일이 섞이지 않도록)
    await cache.addAll(ASSETS.map(url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('my3hrs-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    // 어떤 주소로 열어도(홈 화면 아이콘 포함) 앱 화면을 보여준다
    event.respondWith((async () => {
      const cached = await caches.match('index.html', { ignoreSearch: true });
      return cached || fetch(req);
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(req, { ignoreSearch: true });
    return cached || fetch(req);
  })());
});
