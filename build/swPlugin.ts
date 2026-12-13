import type { Plugin } from 'vite';

/**
 * Generates /sw.js at build time with the full list of built files, so the
 * whole app (including code-split studios) is available offline after the
 * first visit. API calls and other origins always go to the network.
 */
export function serviceWorkerPlugin(): Plugin {
  return {
    name: 'nsurvey-service-worker',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle)
        .filter((f) => !f.endsWith('.map'))
        .map((f) => '/' + f);
      const staticFiles = ['/', '/app/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon.svg'];
      const precache = Array.from(new Set([...staticFiles, ...files]));
      const version = Date.now().toString(36);
      const source = `/* NSurvey service worker — generated at build time */
const CACHE = 'nsurvey-${version}';
const PRECACHE = ${JSON.stringify(precache)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('nsurvey-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// The workspace is a single-page app under /app/, the shared-link viewer one under /view/;
// everything else is a static page.
function shellFor(pathname) {
  if (pathname === '/app' || pathname.startsWith('/app/')) return '/app/';
  if (pathname.startsWith('/view/')) return '/view/'; // shared-link viewer: one shell for every token
  return pathname;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  // Pages: network first (to pick up new releases), fall back to the cached app shell offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          if (res.ok) caches.open(CACHE).then((c) => c.put(shellFor(url.pathname), copy));
          return res;
        })
        .catch(() => caches.match(shellFor(url.pathname)).then((r) => r || caches.match('/app/')).then((r) => r || Response.error()))
    );
    return;
  }

  // Hashed assets & icons: cache first.
  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok && (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/'))) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    }))
  );
});
`;
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    }
  };
}
