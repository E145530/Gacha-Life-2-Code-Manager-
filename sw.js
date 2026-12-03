// Bump VERSION whenever you change the icons or manifest.
const VERSION = 'v1';
const SHELL_PREFIX = 'oc-codes-shell-';
const SHELL = SHELL_PREFIX + VERSION;
const IMAGES = 'oc-codes-images';
const OPAQUE_IMAGES = 'oc-codes-images-opaque'; // hosts without CORS; these use more quota
const MAX_IMAGES = 200;
const MAX_OPAQUE_IMAGES = 30;

const SHELL_FILES = [
  './', './index.html', './manifest.webmanifest',
  './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL)
      .then(cache => cache.addAll(SHELL_FILES.map(url => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys
        .filter(key => key.startsWith(SHELL_PREFIX) && key !== SHELL)
        .map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    const clean = url.origin + url.pathname;
    const isPage = clean === new URL('./', self.location).href ||
                   clean === new URL('./index.html', self.location).href;
    const isShell = SHELL_FILES.some(file => new URL(file, self.location).href === clean);
    if (isPage || isShell) {
      event.respondWith(networkFirst(request, isPage ? './index.html' : clean));
    }
    return;
  }

  // Character pictures and wallpapers. API calls (JSONBin, ImgBB) are never cached.
  if (request.destination === 'image' && url.protocol === 'https:') {
    event.respondWith(cachedImage(event));
  }
});

// Latest version when online, saved copy when offline or the network stalls.
async function networkFirst(request, key) {
  const cache = await caches.open(SHELL);
  const network = fetch(request, { cache: 'no-cache' }).then(async response => {
    if (response.ok) await cache.put(key, response.clone());
    return response;
  });
  const timeout = new Promise(resolve => setTimeout(resolve, 4000));
  try {
    const response = await Promise.race([network, timeout]);
    if (response && response.ok) return response;
  } catch (error) { /* offline */ }
  return (await cache.match(key)) || network;
}

async function cachedImage(event) {
  const url = event.request.url;
  const good = await (await caches.open(IMAGES)).match(url, { ignoreVary: true });
  if (good) return good;

  const opaque = await (await caches.open(OPAQUE_IMAGES)).match(url, { ignoreVary: true });
  const network = fetchImage(event.request);
  event.waitUntil(network.then(result => result.saved).catch(() => {}));
  if (opaque) return opaque;
  return (await network).response;
}

async function fetchImage(request) {
  let response;
  try {
    response = await fetch(request.url, { mode: 'cors', credentials: 'omit' });
  } catch (error) {
    response = await fetch(request);
  }
  let saved = Promise.resolve();
  if (response.ok) saved = save(IMAGES, request.url, response.clone(), MAX_IMAGES);
  else if (response.type === 'opaque') saved = save(OPAQUE_IMAGES, request.url, response.clone(), MAX_OPAQUE_IMAGES);
  return { response, saved };
}

async function save(name, url, response, limit) {
  const cache = await caches.open(name);
  await cache.put(url, response);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - limit)).map(key => cache.delete(key)));
}
