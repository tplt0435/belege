// App-Zustand: alle Geschäftsdaten aus der lokalen Datenbank als „Kontext“ c.
// Wird nach jeder gespeicherten Änderung neu geladen (auch aus anderen Fenstern derselben App und nach dem Abgleich).
import { store, useStore } from './kern.js';
import * as DB from './speicher.js';
import { einstNormalisieren, STANDARD, klon } from './geschaeft.js';
import { imPapierkorb } from './merge.js';

const LEER = { einst: einstNormalisieren(klon(STANDARD)), eingerichtet: false, logo: null, logoBytes: null, nummern: { RE: {}, ANG: {} },
  kunden: [], leistungen: [], angebote: [], angeboteEntfernt: [], rechnungen: [], rechnungenAktiv: [], rechnungenEntfernt: [], vertraege: [] };

export const daten = store({ geladen: false, c: LEER, meta: {}, konflikte: [], fehler: null });
export const useDaten = () => useStore(daten);
export const ctx = () => daten.get().c;

function b64ZuBytes(b64) { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }

// Läuft gerade ein Ladevorgang, wird genau ein weiterer angehängt – wer wartet, erhält immer einen Stand nach seinem Aufruf
let lauf = null, wartend = null;
export function laden() {
  if (lauf) { if (!wartend) wartend = lauf.then(() => { wartend = null; return laden(); }); return wartend; }
  lauf = ladenIntern().finally(() => { lauf = null; });
  return lauf;
}
function ladenIntern() {
  return (async () => {
    try {
      const st = await DB.stand();
      const m = st.meta || {};
      const roh = m.einstellungen && m.einstellungen.wert;
      const logo = m.logo ? m.logo.wert : null;
      const alt = daten.get().c;
      const c = {
        einst: einstNormalisieren(roh) || einstNormalisieren(klon(STANDARD)), eingerichtet: !!(roh && roh.firma && roh.firma.name),
        logo, logoBytes: logo && logo.base64 ? (alt.logo === logo || (alt.logo && alt.logo.base64 === logo.base64) ? alt.logoBytes : b64ZuBytes(logo.base64)) : null,
        nummern: (m.nummern && m.nummern.wert) || { RE: {}, ANG: {} },
        kunden: Object.values(st.kunden || {}).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'de')),
        leistungen: Object.values(st.leistungen || {}).sort((a, b) => String(a.nr || '').localeCompare(String(b.nr || ''))),
        // Angebote im Papierkorb bleiben vollständig gespeichert (Inhalt, Nummer, Status, Verknüpfungen), erscheinen aber nur im Papierkorb
        angebote: Object.values(st.angebote || {}).filter(a => !imPapierkorb(a)), angeboteEntfernt: Object.values(st.angebote || {}).filter(imPapierkorb),
        // Rechnungen: „rechnungen“ bleibt vollständig (Nummern, Auswertungen, PDF-Archiv); Listen zeigen nur die aktiven
        rechnungen: Object.values(st.rechnungen || {}), rechnungenAktiv: Object.values(st.rechnungen || {}).filter(r => !imPapierkorb(r)),
        rechnungenEntfernt: Object.values(st.rechnungen || {}).filter(imPapierkorb), vertraege: Object.values(st.vertraege || {}),
      };
      const meta = { letztesBackup: await DB.meta('letztesBackup'), aenderungen: (await DB.meta('aenderungen')) || 0, uebernahme: await DB.meta('uebernahme') };
      const konflikte = await DB.konflikte();
      daten.set({ geladen: true, c, meta, konflikte, fehler: null });
    } catch (e) {
      console.error(e);
      daten.set({ geladen: true, fehler: e.message || String(e) });
    }
  })();
}

// Andere Fenster derselben App informieren (z. B. zweiter Browser-Tab am PC)
const kanal = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('derletal-daten') : null;
export function starten() {
  DB.beobachten(info => { laden(); if (info.quelle !== 'fenster' && kanal) kanal.postMessage({ art: info.art }); });
  if (kanal) kanal.onmessage = () => laden();
  return laden();
}
