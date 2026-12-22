// Kern: Rendering (Preact + htm, lokal eingebunden), Store, Router, Formate, Icons.
import { h, render, Fragment } from '../vendor/preact-11.3.0/preact.mjs';
import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from '../vendor/preact-11.3.0/hooks.mjs';
import htm from '../vendor/htm-3.1.1/htm.mjs';
import { ICONS } from '../vendor/lucide-1.94.0/icons.js';

export const html = htm.bind(h);
export { h, render, Fragment, useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback };

/* ---------- Icon ---------- */
export function Icon({ n, cls = '', titel }) {
  const inner = ICONS[n] || ICONS['circle-dot'];
  return html`<svg class=${'icon ' + cls} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden=${titel ? undefined : 'true'}
    role=${titel ? 'img' : undefined} dangerouslySetInnerHTML=${{ __html: (titel ? `<title>${titel}</title>` : '') + inner }}></svg>`;
}

/* ---------- Kleiner Store mit Abonnement ---------- */
export function store(start) {
  let zustand = start; const hoerer = new Set();
  return {
    get: () => zustand,
    set(teil) { zustand = { ...zustand, ...(typeof teil === 'function' ? teil(zustand) : teil) }; hoerer.forEach(f => f(zustand)); },
    sub(f) { hoerer.add(f); return () => hoerer.delete(f); },
  };
}
export function useStore(s) {
  const [z, setZ] = useState(s.get());
  // nach dem Anmelden den aktuellen Stand übernehmen – sonst ginge eine Änderung zwischen erstem Zeichnen und Anmeldung verloren
  useEffect(() => { const ab = s.sub(setZ); setZ(s.get()); return ab; }, [s]);
  return z;
}

/* ---------- Router (Hash) ---------- */
export function aktuellerPfad() { return (location.hash.replace(/^#\/?/, '') || '').split('?')[0]; }
export function abfrage() { return new URLSearchParams((location.hash.split('?')[1]) || ''); }
export function useRoute() {
  const [h, setH] = useState(location.hash);
  useEffect(() => { const f = () => setH(location.hash); addEventListener('hashchange', f); f(); return () => removeEventListener('hashchange', f); }, []);
  return { pfad: aktuellerPfad(), hash: h };
}
export function geheZu(pfad, ersetzen) { const h = '#/' + pfad.replace(/^\//, ''); if (ersetzen) { history.replaceState(null, '', h); dispatchEvent(new HashChangeEvent('hashchange')); } else location.hash = h; }
export function passt(muster, pfad) {
  const a = muster.split('/'), b = pfad.split('/');
  if (a.length !== b.length) return null;
  const params = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) params[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

/* ---------- Medienabfrage ---------- */
export function useMedia(q) {
  const [m, setM] = useState(() => matchMedia(q).matches);
  useEffect(() => { const mq = matchMedia(q); const f = () => setM(mq.matches); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f); }, [q]);
  return m;
}

/* ---------- Formate ---------- */
const EUR = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const EUR0 = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
export const euro = n => EUR.format(n || 0);
export const euro0 = n => EUR0.format(Math.round(n || 0));
export const tausend = n => n >= 1000 ? (n / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' T€' : euro0(n);
const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const MONLANG = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const monat = i => MON[i];
export const monatLang = i => MONLANG[i];
export function datum(iso) { if (!iso) return '–'; const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}`; }
export function datumKurz(iso) { if (!iso) return '–'; const [, m, d] = iso.split('-'); return `${+d}. ${MON[+m - 1]}`; }
export function tageZwischen(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 864e5); }
export function plusTage(iso, n) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
export function initialen(name) { return String(name || '?').replace(/[^A-Za-zÄÖÜäöüß ]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase(); }
export const klassen = (...a) => a.filter(Boolean).join(' ');
