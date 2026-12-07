// TABLE driver app: works with no signal.
//
// - The app's own files: the page tells this worker which files it loaded
//   ({ type: 'cache-app', urls }), and they are served from the phone from then on.
//   driver.html itself tries the network first (so a new version arrives when there is
//   signal) and falls back to the phone's copy after 5 seconds.
// - Map tiles the driver has looked at are kept (up to MAX_TILES) so the map still draws
//   where they have been. Nothing is downloaded ahead of time.
// - Routes and taps are not handled here: they live in the page's IndexedDB.

const APP = 'table-driver-app-v1';
const TILES = 'table-driver-tiles-v1';
const TILE_HOSTS = ['services.nconemap.gov', 'basemap.nationalmap.gov', 'tile.openstreetmap.org'];
const MAX_TILES = 600;
const NETWORK_WAIT_MS = 5000;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('table-driver-') && name !== APP && name !== TILES) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'cache-app' || !Array.isArray(event.data.urls)) return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(APP);
      const mine = event.data.urls.filter((u) => {
        try {
          return new URL(u, self.location.href).origin === self.location.origin;
        } catch {
          return false;
        }
      });
      await Promise.all(mine.map((u) => cache.add(u).catch(() => {})));
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (TILE_HOSTS.includes(url.hostname)) {
    event.respondWith(tile(req));
  } else if (url.origin === self.location.origin) {
    event.respondWith(req.mode === 'navigate' && url.pathname.endsWith('/driver.html') ? page(req) : known(req));
  }
});

/** driver.html: network first, phone's copy when there is no signal or it is slow. */
async function page(req) {
  const cache = await caches.open(APP);
  try {
    const res = await Promise.race([fetch(req), new Promise((_, no) => setTimeout(() => no(new Error('slow')), NETWORK_WAIT_MS))]);
    if (res.ok) cache.put(req.url.split('#')[0], res.clone());
    return res;
  } catch {
    return (await cache.match(req.url.split('#')[0], { ignoreSearch: true, ignoreVary: true })) || fetch(req);
  }
}

/** Anything else on this site: the phone's copy if it has one, otherwise the network as usual. */
async function known(req) {
  const cache = await caches.open(APP);
  // ignoreVary: a script request carries an Origin header the saved copy was fetched without, and servers may answer "Vary: Origin".
  return (await cache.match(req, { ignoreVary: true })) || fetch(req);
}

/** Map tiles: the phone's copy if it has one, otherwise fetch and keep it. */
async function tile(req) {
  const cache = await caches.open(TILES);
  const hit = await cache.match(req.url, { ignoreVary: true });
  if (hit) return hit;
  try {
    // 'cors' so the saved copy is a normal response. (An opaque one counts for megabytes of the phone's storage allowance.)
    const res = await fetch(req.url, { mode: 'cors', credentials: 'omit' });
    if (res.ok) {
      await cache.put(req.url, res.clone());
      trim(cache);
    }
    return res;
  } catch {
    return fetch(req); // offline, or the tile server sends no CORS header: let the browser try as usual
  }
}

async function trim(cache) {
  const keys = await cache.keys();
  if (keys.length > MAX_TILES) await Promise.all(keys.slice(0, keys.length - MAX_TILES).map((k) => cache.delete(k)));
}
