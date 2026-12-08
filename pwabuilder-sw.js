// This is the service worker with the combined offline experience (Offline page + Offline copy of pages)

const CACHE = "streampal-v1";

// DBlockbuster: play peer-to-peer files with range requests. The page registers a stream
// (size + a MessagePort); the <video> then asks /__dbb/<id>.mp4 for byte ranges, which are
// forwarded to the page and answered from the provider over WebRTC.
const dbbStreams = new Map();
const DBB_WINDOW = 8 * 1024 * 1024;

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'dbb-stream-start' && event.ports[0]) {
    dbbStreams.set(data.streamId, { size: data.size, port: event.ports[0] });
  } else if (data.type === 'dbb-stream-end') {
    dbbStreams.delete(data.streamId);
  }
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const match = new URL(event.request.url).pathname.match(/\/__dbb\/([\w-]+)\.mp4$/);
  if (!match) return;
  event.stopImmediatePropagation();
  const stream = dbbStreams.get(match[1]);
  if (!stream) {
    event.respondWith(new Response('Stream not found', { status: 404 }));
    return;
  }
  const range = /bytes=(\d*)-(\d*)/.exec(event.request.headers.get('range') || '');
  let start = range && range[1] ? parseInt(range[1], 10) : 0;
  let end = range && range[2] ? parseInt(range[2], 10) : stream.size - 1;
  if (range && !range[1] && range[2]) { start = Math.max(0, stream.size - parseInt(range[2], 10)); end = stream.size - 1; }
  end = Math.min(end, start + DBB_WINDOW - 1, stream.size - 1);
  if (start >= stream.size || end < start) {
    event.respondWith(new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + stream.size } }));
    return;
  }
  const channel = new MessageChannel();
  const body = new ReadableStream({
    start(controller) {
      channel.port1.onmessage = (e) => {
        if (e.data.chunk) controller.enqueue(new Uint8Array(e.data.chunk));
        else if (e.data.done) controller.close();
        else if (e.data.error) controller.error(new Error(e.data.error));
      };
    },
    cancel() { channel.port1.postMessage({ cancel: true }); }
  });
  stream.port.postMessage({ start, end }, [channel.port2]);
  event.respondWith(new Response(body, {
    status: 206,
    headers: {
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes',
      'Content-Length': String(end - start + 1),
      'Content-Range': 'bytes ' + start + '-' + end + '/' + stream.size
    }
  }));
});

// The CDN being unreachable must not stop the worker (peer streaming depends on it).
try { importScripts('https://storage.googleapis.com/workbox-cdn/releases/5.1.2/workbox-sw.js'); } catch (e) { /* offline caching disabled */ }

const offlineFallbackPage = "index.html";
const PRECACHE_ASSETS = [
  offlineFallbackPage,
  "style.css",
  "script.js",
  "extras.js",
  "p2p-network.js",
  "dblockbuster-hub.js",
  "manifest.json",
  "assets/logos/StreamPalLogo.png",
  "assets/logos/TabLogo.png"
];

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener('install', async (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

if (typeof workbox !== 'undefined') {
  if (workbox.navigationPreload.isSupported()) {
    workbox.navigationPreload.enable();
  }

  workbox.routing.registerRoute(
    new RegExp('/*'),
    new workbox.strategies.StaleWhileRevalidate({
      cacheName: CACHE
    })
  );
}

self.addEventListener('fetch', (event) => {
  if (event.request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const preloadResp = await event.preloadResponse;

        if (preloadResp) {
          return preloadResp;
        }

        const networkResp = await fetch(event.request);
        return networkResp;
      } catch (error) {

        const cache = await caches.open(CACHE);
        const cachedResp = await cache.match(offlineFallbackPage);
        return cachedResp;
      }
    })());
  }
});