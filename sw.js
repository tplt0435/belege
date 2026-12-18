/* Offline-Betrieb: alle App-Dateien werden beim ersten Laden zwischengespeichert.
   Es werden keine Daten an Server gesendet; Kundendaten liegen ausschließlich in IndexedDB.
   Die Texterkennung (ocr/, ca. 6 MB) liegt in einem eigenen Zwischenspeicher: Sie wird erst beim ersten Scan geladen
   und bleibt bei App-Updates erhalten (ändert sich nur mit einer neuen OCR-Version). */
const VERSION = 'v7';
const OCR = 'ocr-v1';
const DATEIEN = ['./', 'index.html', 'app.css', 'rahmen.js', 'logic.js', 'pdf.js', 'pdftext.js', 'scanner.js', 'db.js', 'sicherungen.js', 'dienste.js', 'app.js', 'manifest.webmanifest',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/favicon-32.png', 'icons/logo-start.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(DATEIEN)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== VERSION && x !== OCR).map(x => caches.delete(x)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  // Texterkennung: aus dem eigenen Zwischenspeicher, sonst einmal laden
  if (/\/ocr\/[^/]+$/.test(url.pathname)) {
    e.respondWith(caches.open(OCR).then(async c => {
      const t = await c.match(e.request, { ignoreSearch: true });
      if (t) return t;
      const r = await fetch(e.request);
      if (r.ok) await c.put(e.request, r.clone());
      return r;
    }));
    return;
  }
  // Zuerst Cache (offline), im Hintergrund aktualisieren, wenn online
  e.respondWith(caches.open(VERSION).then(async c => {
    const treffer = await c.match(e.request, { ignoreSearch: true });
    const netz = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => null);
    return treffer || (await netz) || (e.request.mode === 'navigate' ? c.match('index.html') : Response.error());
  }));
});
