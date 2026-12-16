// Service Worker AI Lokal Pribadi — Hybrid Otomatis Gemma 3 270M (WebGPU & WASM)
// Anti-stale cache: bersihkan cache versi lama secara otomatis dan klaim klien aktif.

const CACHE_NAME = 'ai-lokal-pribadi-v12-hybrid';
const MODEL_WEIGHT_CACHE_NAME = 'transformers-cache';

declare global {
  interface Window {
    __WB_MANIFEST?: Array<{ url: string; revision?: string | null }>;
  }
}

const PRECACHE_MANIFEST = self.__WB_MANIFEST || [];

const APP_SHELL_URLS: string[] = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/apple-touch-icon.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
];

const WLLAMA_RUNTIME_ASSETS: string[] = [
  'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.0.0/esm/index.js',
  'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.0.0/esm/wasm-from-cdn.js',
  'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.0.0/esm/wasm/wllama.wasm',
  'https://cdn.jsdelivr.net/npm/@wllama/wllama-compat@4.0.0/wasm/wllama.wasm',
];

interface SwExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}

interface SwFetchEvent extends Event {
  request: Request;
  respondWith(response: Response | Promise<Response>): void;
}

interface SwClients {
  claim(): Promise<void>;
}

interface SwScope {
  location: Location;
  clients: SwClients;
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', listener: (event: SwExtendableEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: SwFetchEvent) => void): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
}

const sw = self as unknown as SwScope;

function isModelWeightRequest(url: URL): boolean {
  const pathLower = url.pathname.toLowerCase();
  return (
    pathLower.endsWith('.gguf') ||
    pathLower.endsWith('.onnx') ||
    pathLower.endsWith('.onnx_data') ||
    url.hostname.includes('huggingface.co') ||
    url.hostname.includes('hf.co') ||
    url.hostname.includes('cdn-lfs')
  );
}

function isRuntimeOrFontCacheable(url: URL): boolean {
  return (
    url.hostname === 'cdn.jsdelivr.net' ||
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com'
  );
}

sw.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);

      const manifestUrls = PRECACHE_MANIFEST.map((entry) => entry.url);
      const localUrls = Array.from(new Set([...APP_SHELL_URLS, ...manifestUrls]));

      await Promise.all(
        localUrls.map(async (url) => {
          try {
            const req = new Request(url, { cache: 'reload' });
            const res = await fetch(req);
            if (res.ok) {
              await cache.put(url, res);
            }
          } catch {
            // Abaikan kegagalan parsial saat dev/offline
          }
        })
      );

      // Pre-cache aset runtime WASM agar fallback WASM tetap siap 100% offline
      await Promise.all(
        WLLAMA_RUNTIME_ASSETS.map(async (assetUrl) => {
          try {
            const res = await fetch(assetUrl, { mode: 'cors' });
            if (res.ok) {
              await cache.put(assetUrl, res);
            }
          } catch {
            // Akan di-cache dinamis saat fetch bila gagal di install
          }
        })
      );

      await sw.skipWaiting();
    })()
  );
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const cacheKeys = await caches.keys();
      await Promise.all(
        cacheKeys
          .filter((key) => key !== CACHE_NAME && key !== MODEL_WEIGHT_CACHE_NAME)
          .map((oldKey) => caches.delete(oldKey))
      );
      await sw.clients.claim();
    })()
  );
});

sw.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void sw.skipWaiting();
  }
});

sw.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Jangan intercept Range request atau bobot model (.gguf / .onnx / .onnx_data)
  if (request.headers.has('range') || isModelWeightRequest(url)) {
    return;
  }

  // Jangan intercept endpoint internal dev server Vite atau sitemap/robots
  if (
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/src/') ||
    url.pathname === '/dev-sw.js' ||
    url.pathname === '/sitemap.xml' ||
    url.pathname === '/robots.txt'
  ) {
    return;
  }

  // Navigasi halaman: Network-First dengan fallback ke index.html cache
  if (request.mode === 'navigate' && url.origin === sw.location.origin) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const networkRes = await fetch(request);
          if (networkRes && networkRes.ok) {
            await cache.put('/index.html', networkRes.clone());
          }
          return networkRes;
        } catch {
          const cachedIndex =
            (await cache.match('/index.html')) || (await cache.match('/'));
          if (cachedIndex) return cachedIndex;
          return new Response('Aplikasi sedang offline dan belum tersimpan di cache.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }
      })()
    );
    return;
  }

  // Aset aplikasi lokal, runtime CDN, & font: Cache-First + Network Fallback
  if (url.origin === sw.location.origin || isRuntimeOrFontCacheable(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request, {
          ignoreSearch: url.origin === sw.location.origin,
        });
        if (cached) {
          return cached;
        }

        const networkRes = await fetch(request);
        if (networkRes && (networkRes.ok || networkRes.type === 'opaque')) {
          await cache.put(request, networkRes.clone());
        }
        return networkRes;
      })()
    );
  }
});
