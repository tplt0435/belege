/* Offline-Betrieb: alle App-Dateien werden beim ersten Laden zwischengespeichert.
   Es werden keine Daten an Server gesendet; Kundendaten liegen ausschließlich in IndexedDB. */
const VERSION = 'v4';
const DATEIEN = ['./', 'index.html', 'app.css', 'logic.js', 'pdf.js', 'pdftext.js', 'db.js', 'app.js', 'manifest.webmanifest',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(DATEIEN)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== VERSION).map(x => caches.delete(x)))).then(() => self.clients.claim()));
});
// Zuerst Cache (offline), im Hintergrund aktualisieren, wenn online
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async c => {
    const treffer = await c.match(e.request, { ignoreSearch: true });
    const netz = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => null);
    return treffer || (await netz) || (e.request.mode === 'navigate' ? c.match('index.html') : Response.error());
  }));
});
