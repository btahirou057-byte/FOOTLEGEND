// =====================================================================
//  SERVICE WORKER : jeu installable et jouable hors ligne
//  - fichiers du jeu : réseau d'abord (toujours la dernière version),
//    copie en cache utilisée seulement hors ligne
//  - three.js (adresse versionnée, ne change jamais) : cache d'abord
//  Changer VERSION à chaque mise à jour des fichiers listés.
// =====================================================================

const VERSION = 'footlegend-v6';
const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.160.0/';

const APP_FILES = [
    './',
    './index.html',
    './manifest.webmanifest',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/maskable-512.png',
    './icons/apple-touch-icon.png',
    './css/style.css',
    './src/ads.js',
    './src/audio.js',
    './src/commentary.js',
    './src/career.js',
    './src/careermode.js',
    './src/config.js',
    './src/tournament.js',
    './src/league.js',
    './src/game/actions.js',
    './src/game/ai.js',
    './src/game/ball.js',
    './src/game/human.js',
    './src/game/match.js',
    './src/game/player.js',
    './src/game/team.js',
    './src/main.js',
    './src/render/ballModel.js',
    './src/render/camera.js',
    './src/render/playerModel.js',
    './src/render/scene.js',
    './src/render/stadium.js',
    './src/ui/hud.js',
    './src/ui/input.js',
    './src/ui/menu.js',
    './src/utils.js',
];
const CDN_FILES = [
  THREE_CDN + 'build/three.module.js',
  THREE_CDN + 'examples/jsm/utils/BufferGeometryUtils.js'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(APP_FILES.map(u => new Request(u, { cache: 'reload' })));
    await cache.addAll(CDN_FILES.map(u => new Request(u, { mode: 'cors' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== VERSION) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.href.startsWith(THREE_CDN)) {
    event.respondWith((async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) (await caches.open(VERSION)).put(req, res.clone());
      return res;
    })());
    return;
  }

  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok) (await caches.open(VERSION)).put(req, res.clone());
      return res;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const home = await caches.match('./index.html');
        if (home) return home;
      }
      throw err;
    }
  })());
});
