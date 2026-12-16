// Diesel as an installable app (a PWA): "Install Diesel" on Android, iPhone, Windows and Mac opens it in its own window
// with its own icon. The design files are kept on the device so pages open faster; pages need the network, and with no
// signal the last pages opened are shown with a clear note that saving needs a connection. Each release has its own
// cache, so a new release replaces the old files (the update notice offers the refresh).
import express from 'express';
import { fileURLToPath } from 'node:url';
import packageJson from '../../../package.json' with { type: 'json' };

export const appName = 'Caliber Diesel';
const assets = fileURLToPath(new URL('./assets/', import.meta.url));

export const appInstallHead = `<link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#185FA5">
  <link rel="apple-touch-icon" href="/app-install/assets/apple-touch-icon.png"><meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Diesel"><meta name="apple-mobile-web-app-status-bar-style" content="default">
  <script defer src="/app-install/assets/app-install.js"></script>`;

export const manifest = {
  name: appName, short_name: 'Diesel', id: '/', start_url: '/entries/workspace?source=app', scope: '/', display: 'standalone', orientation: 'any',
  background_color: '#F5F7FA', theme_color: '#185FA5', description: 'Caliber Pulse Diesel: indents, orders, receipts, stock, fuel issue and accounts.',
  icons: [{ src: '/app-install/assets/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/app-install/assets/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/app-install/assets/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
  shortcuts: [{ name: 'Workspace', url: '/entries/workspace' }, { name: 'Dashboard', url: '/entries/dashboard' }],
};

// The service worker, named for the release so a new release starts a fresh cache.
export function serviceWorker(release = packageJson.releaseCommit ?? 'local') {
  const version = String(release).slice(0, 12).replace(/[^\w-]/g, '');
  return `// Caliber Diesel app worker, release ${version}.
const ASSETS = 'diesel-assets-${version}', PAGES = 'diesel-pages';
const assetPath = /^\\/(theme|entries|masters|master-data|app-install)\\/assets\\//;
const offlinePage = \`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline · Caliber Diesel</title>
<style>body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#f5f7fa;color:#0b1f3a;display:grid;place-items:center;min-height:100vh}main{max-width:26rem;margin:1rem;padding:1.5rem;background:#fff;border:1px solid #d8e0ea;border-radius:14px;text-align:center}h1{font-size:1.25rem;margin:.5rem 0}p{color:#475569}button{font:inherit;font-weight:600;padding:.6rem 1.2rem;border:0;border-radius:8px;background:#185fa5;color:#fff}</style>
<main><img src="/app-install/assets/icon-192.png" width="64" height="64" alt=""><h1>You are offline</h1><p>Diesel needs a connection to open this page. Pages you opened recently still show from this device; saving needs a connection.</p><button onclick="location.reload()">Try again</button></main></html>\`;
self.addEventListener('install', event => {
  event.waitUntil(caches.open(ASSETS).then(cache => cache.addAll(['/app-install/assets/icon-192.png'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(names => Promise.all(names.filter(name => name.startsWith('diesel-assets-') && name !== ASSETS).map(name => caches.delete(name)))).then(() => self.clients.claim()));
});
self.addEventListener('message', event => { if (event.data === 'signed-out') caches.delete(PAGES); });
self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  // Signing out forgets the pages kept on this device.
  if (/^\\/(sign-out|signout|logout)/.test(url.pathname)) { event.waitUntil(caches.delete(PAGES)); return; }
  if (assetPath.test(url.pathname)) {
    event.respondWith(caches.open(ASSETS).then(async cache => {
      const kept = await cache.match(request);
      if (kept) return kept;
      const fresh = await fetch(request);
      if (fresh.ok) cache.put(request, fresh.clone());
      return fresh;
    }));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(async fresh => {
      if (fresh.ok && !fresh.redirected && (fresh.headers.get('content-type') ?? '').includes('text/html') && url.pathname.startsWith('/entries/')) {
        const cache = await caches.open(PAGES);
        await cache.put(request, fresh.clone());
        const keys = await cache.keys();
        for (const old of keys.slice(0, Math.max(0, keys.length - 25))) await cache.delete(old);
      }
      return fresh;
    }).catch(async () => (await caches.match(request, { cacheName: PAGES })) ?? new Response(offlinePage, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
  }
});
`;
}

export function registerAppInstall(app, { release } = {}) {
  app.get('/manifest.webmanifest', (_request, response) => response.set('Cache-Control', 'no-cache').type('application/manifest+json').send(JSON.stringify(manifest)));
  app.get('/sw.js', (_request, response) => response.set({ 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' }).type('application/javascript').send(serviceWorker(release)));
  app.use('/app-install/assets', express.static(assets, { maxAge: '1d' }));
}
