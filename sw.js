/* Derletal – Offline-Betrieb. Alle App-Dateien werden beim Installieren zwischengespeichert.
   Daten werden hier nicht verarbeitet: Geschäftsdaten liegen in IndexedDB; der Abgleich (api.github.com) läuft am Service Worker vorbei.
   Eigene Zwischenspeicher tragen das Präfix „derletal-“; nur diese werden aufgeräumt.
   Ausnahme: die Zwischenspeicher der bisherigen App an dieser Adresse (v1 … v8, ocr-v1) werden entfernt –
   die bisherige App liegt jetzt unter v1/ und verwendet eigene, anders benannte Speicher. */
const VERSION = 'derletal-app-07dbca312b';
const OCR = 'derletal-ocr-v1';
const DATEIEN = ['./',
  'assets/fassade.svg',
  'assets/favicon-32.png',
  'assets/logo-dunkel.png',
  'assets/logo-hell.png',
  'assets/logo.png',
  'assets/marke-dunkel.png',
  'assets/marke-hell.png',
  'css/app.css',
  'css/basis.css',
  'css/fassade.css',
  'css/glas.css',
  'css/klarglas.css',
  'css/komponenten.css',
  'css/layout.css',
  'css/seiten.css',
  'css/tokens.css',
  'derletal.webmanifest',
  'icons/app-dunkel-180.png',
  'icons/app-dunkel-192.png',
  'icons/app-dunkel-32.png',
  'icons/app-dunkel-512.png',
  'icons/app-dunkel-maskable-512.png',
  'icons/app-hell-180.png',
  'icons/app-hell-192.png',
  'icons/app-hell-32.png',
  'icons/app-hell-512.png',
  'icons/app-hell-maskable-512.png',
  'icons/app-monochrom-512.png',
  'icons/derletal-apple-touch-180.png',
  'icons/derletal-favicon-32.png',
  'icons/derletal-icon-192.png',
  'icons/derletal-icon-512.png',
  'icons/derletal-icon-maskable-512.png',
  'icons/favicon-32.png',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/logo-start.png',
  'index.html',
  'js/aktionen.js',
  'js/begruessung.js',
  'js/geschaeft.js',
  'js/github.js',
  'js/kern.js',
  'js/krypto.js',
  'js/main.js',
  'js/merge.js',
  'js/neu.js',
  'js/original.js',
  'js/schwapp.js',
  'js/seiten/angebote.js',
  'js/seiten/beleg.js',
  'js/seiten/einstellungen.js',
  'js/seiten/import.js',
  'js/seiten/kunden.js',
  'js/seiten/leistungen.js',
  'js/seiten/objekte.js',
  'js/seiten/papierkorb.js',
  'js/seiten/rechnungen.js',
  'js/seiten/sicherung.js',
  'js/seiten/sonstige.js',
  'js/seiten/sync.js',
  'js/seiten/teile.js',
  'js/seiten/uebersicht.js',
  'js/seiten/vertraege.js',
  'js/sicherung.js',
  'js/speicher.js',
  'js/squircle.js',
  'js/start/design.js',
  'js/sync.js',
  'js/uebernahme.js',
  'js/ui.js',
  'js/zustand.js',
  'lib/epc.js',
  'lib/logic.js',
  'lib/pdf.js',
  'lib/pdftext.js',
  'lib/scanner.js',
  'vendor/htm-3.1.1/htm.mjs',
  'vendor/inter-5.3.2/inter-latin-wght-normal.woff2',
  'vendor/lucide-1.94.0/icons.js',
  'vendor/preact-11.3.0/hooks.mjs',
  'vendor/preact-11.3.0/preact.mjs',
  'vendor/qrcode-generator-1.4.4/qrcode.js'];
const ALT = /^(v\d+|ocr-v1)$/;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(DATEIEN.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => (x.startsWith('derletal-app-') && x !== VERSION) || ALT.test(x)).map(x => caches.delete(x))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || e.request.cache === 'no-store' || e.request.headers.has('Authorization')) return;   // Abgleich/Daten nie zwischenspeichern
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  const scope = new URL(self.registration.scope);
  if (!url.pathname.startsWith(scope.pathname) || url.pathname.startsWith(scope.pathname + 'v1/')) return;   // bisherige App: eigener Service Worker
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
  // Zuerst Zwischenspeicher (offline sofort verfügbar); neue Versionen kommen über einen neuen Service Worker
  e.respondWith(caches.open(VERSION).then(async c => {
    const treffer = await c.match(e.request, { ignoreSearch: true });
    if (treffer) return treffer;
    try {
      const r = await fetch(e.request);
      if (r.ok && r.type === 'basic') c.put(e.request, r.clone());
      return r;
    } catch (err) {
      if (e.request.mode === 'navigate') return (await c.match('index.html')) || Response.error();
      return Response.error();
    }
  }));
});
