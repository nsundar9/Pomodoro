const CACHE_VERSION = 'v1';
const SHELL_CACHE   = 'pomodoro-shell-' + CACHE_VERSION;
const CDN_CACHE     = 'pomodoro-cdn-'   + CACHE_VERSION;

// App shell — pre-cached at install time
const PRECACHE_SHELL = [
  '/AI/pomodoro-timer/',
  '/AI/pomodoro-timer/index.html',
  '/AI/pomodoro-timer/manifest.webmanifest',
  '/AI/pomodoro-timer/icon.svg',
];

// CDN assets to pre-cache (small-to-medium, versioned/immutable URLs)
// Babel (~8MB) and Google Fonts are NOT pre-cached — fetched and cached lazily.
const PRECACHE_CDN = [
  'https://unpkg.com/react@18.3.1/umd/react.production.min.js',
  'https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js',
  'https://cdn.tailwindcss.com',
];

// CDN origins whose responses we intercept and cache
const CDN_ORIGINS = [
  'unpkg.com',
  'cdn.tailwindcss.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
];

// ── Install ───────────────────────────────────────────────────────────────────
self.addEventListener('install', event => {
  event.waitUntil(
    Promise.all([
      caches.open(SHELL_CACHE).then(cache => cache.addAll(PRECACHE_SHELL)),
      caches.open(CDN_CACHE).then(cache =>
        Promise.allSettled(
          PRECACHE_CDN.map(url =>
            cache.add(new Request(url, { mode: 'cors' }))
              .catch(err => console.warn('Pre-cache failed for', url, err))
          )
        )
      ),
    ]).then(() => self.skipWaiting())
  );
});

// ── Activate ──────────────────────────────────────────────────────────────────
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(k => k !== SHELL_CACHE && k !== CDN_CACHE)
          .map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

// ── Fetch ─────────────────────────────────────────────────────────────────────
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // Same-origin shell requests → network-first, fall back to cache
  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(event.request, SHELL_CACHE));
    return;
  }

  // CDN requests → cache-first (URLs are versioned/immutable)
  if (CDN_ORIGINS.includes(url.hostname)) {
    event.respondWith(cacheFirst(event.request, CDN_CACHE));
    return;
  }

  // Everything else (analytics, etc.) → pass through
});

// Network-first: try network, update cache, fall back to cache on failure
async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (_) {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (request.mode === 'navigate') {
      return cache.match('/AI/pomodoro-timer/index.html');
    }
    throw new Error('Offline and no cache for: ' + request.url);
  }
}

// Cache-first: serve from cache; on miss, fetch from network and cache it
async function cacheFirst(request, cacheName) {
  const cache  = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request, { mode: 'cors' });
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (err) {
    throw new Error('Offline and no cache for CDN: ' + request.url);
  }
}
