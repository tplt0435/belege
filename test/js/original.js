/* Original-PDFs und gesicherte Rekonstruktionen (v2.4)

   Begriffe (verbindlich, auch in der Anzeige):
   • Original-PDF: beim Festschreiben erzeugt, unverändert gespeichert, SHA-256-Prüfwert im festgeschriebenen Beleg (b.original).
     Nur Belege, die ab v2.4 festgeschrieben werden (Gestaltung 2), haben ein Original.
   • Rekonstruktion: aus den gespeicherten Daten neu erzeugt (bisherige Belege, Gestaltung 1). Das Firmenlogo kommt aus den
     aktuellen Einstellungen und kann vom damaligen abweichen. Nie als „Original“ bezeichnet.
   • Gesicherte Rekonstruktion: eine Rekonstruktion, die auf Wunsch zusätzlich gespeichert wurde (b.rekonstruktion).

   Festschreiben: Das Original wird im selben Vorgang wie die Nummernvergabe erzeugt und dauerhaft gespeichert (Gerät, und bei
   eingerichteter Synchronisierung auch zentrale Ablage – jeweils durch Zurücklesen geprüft). Erst danach wird der festgeschriebene
   Beleg gespeichert. Schlägt etwas fehl, ist nichts festgeschrieben und keine Nummer verbraucht. Eine dabei schon gespeicherte
   PDF-Datei bleibt ohne Verweis liegen und wird nie angezeigt. */
import * as DB from './speicher.js';
import * as K from './krypto.js';
import { kontextAusStand, rechnungVoll, angebotVoll, uid } from './geschaeft.js';

const STORE = { RE: 'rechnungen', ANG: 'angebote' };
const zuB64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
export const ausB64 = b64 => { const s = atob(b64 || ''); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };

function logoAus(st) {
  const l = st.meta && st.meta.logo && st.meta.logo.wert;
  return l && l.base64 ? { w: l.w, h: l.h, bytes: ausB64(l.base64) } : null;
}

// PDF eines festgeschriebenen Belegs erzeugen → { datei (für den Dokumentenspeicher), info (Verweis im Beleg) }
export async function pdfErzeugen(st, typ, b, art) {
  const c = kontextAusStand(st);
  const v = typ === 'RE' ? rechnungVoll(c, b) : angebotVoll(c, b);
  const logo = logoAus(st);
  const bytes = globalThis.PDF.erstellen(typ, v, { firma: c.einst.firma, logo }, { art });
  const hash = await K.sha256(bytes);
  const jetzt = new Date().toISOString();
  const datei = { id: (art === 'original' ? 'o' : 'r') + uid(), name: globalThis.PDF.dateiname(typ, v, { art }), mime: 'application/pdf',
    groesse: bytes.length, hash, base64: zuB64(bytes), erstellt: jetzt, art, beleg: { typ, nr: b.nr, id: b.id } };
  const info = { id: datei.id, sha256: hash, groesse: bytes.length, erstellt: jetzt, layout: b.layout || 1, logoSha256: logo ? await K.sha256(logo.bytes) : '' };
  return { datei, info };
}

// Im Gerätespeicher ablegen und durch Zurücklesen prüfen
export async function lokalSichernGeprueft(datei) {
  await DB.dateiSpeichern(datei);
  const z = await DB.datei(datei.id);
  if (!z || z.hash !== datei.hash || (await K.sha256(ausB64(z.base64))) !== datei.hash) throw new Error('Das Original-PDF konnte nicht sicher auf diesem Gerät gespeichert werden. Es wurde nichts gespeichert.');
}

/* Für alle in diesem Vorgang neu festgeschriebenen Belege (vorher weder lokal noch zentral mit Nummer) das Original erzeugen,
   mit „sichern“ dauerhaft speichern und den Verweis in den Beleg schreiben. Wirft bei jedem Fehler. */
export async function originaleSichern(neu, vorher, sichern) {
  const erzeugt = [];
  for (const typ of ['RE', 'ANG']) {
    const s = STORE[typ];
    for (const b of Object.values(neu[s] || {})) {
      if (!b || !b.nr || b.historisch || (b.layout || 1) < 2 || b.original) continue;
      // nur Belege, die in diesem Vorgang gespeichert wurden: neu (vorher ohne Nummer) oder als neue Fassung (v3.3)
      if (vorher.some(st => st && st[s] && st[s][b.id] && st[s][b.id].nr && (st[s][b.id].fassung || 1) === (b.fassung || 1))) continue;
      const { datei, info } = await pdfErzeugen(neu, typ, b, 'original');
      await sichern(datei);
      neu[s][b.id] = Object.assign({}, b, { original: info });
      erzeugt.push({ typ, nr: b.nr, id: info.id });
    }
  }
  return erzeugt;
}

// Art der PDF-Fassung eines Belegs (für die Anzeige)
export function pdfArt(b) {
  if (!b || !b.nr) return 'entwurf';
  if (b.original) return 'original';
  if (b.rekonstruktion) return 'gesichert';
  return 'rekonstruktion';
}
export const ART_TEXT = {
  original: 'Original-PDF',
  gesichert: 'Gesicherte Rekonstruktion – keine Originaldatei',
  rekonstruktion: 'Rekonstruktion aus gespeicherten Daten – keine Originaldatei',
  entwurf: 'Entwurf',
};

/* PDF-Datei eines Belegs für Ansehen/Teilen/Herunterladen.
   Original und gesicherte Rekonstruktion werden unverändert aus dem Speicher geliefert (Prüfwert wird kontrolliert, nie still neu
   erzeugt). Ohne gespeicherte Fassung: Entwurf bzw. Rekonstruktion (Dateiname „…_Rekonstruktion“, Vermerk in den PDF-Eigenschaften).
   holen(id): lädt eine fehlende oder beschädigte Datei aus der zentralen Ablage (oder null). */
export async function pdfDatei(typ, b, c, kontext, holen) {
  const ref = b.nr ? (b.original || b.rekonstruktion) : null;
  if (ref) {
    let d = await DB.datei(ref.id);
    let u8 = d ? ausB64(d.base64) : null;
    if (!u8 || (await K.sha256(u8)) !== ref.sha256) {
      d = holen ? await holen(ref.id).catch(() => null) : null;
      u8 = d ? ausB64(d.base64) : null;
      if (!u8) throw new Error((b.original ? 'Das Original-PDF' : 'Die gesicherte Rekonstruktion') + ' ist auf diesem Gerät nicht vorhanden. Bitte mit bestehender Verbindung abgleichen und erneut versuchen.');
      if ((await K.sha256(u8)) !== ref.sha256) throw new Error('Das gespeicherte PDF ist beschädigt (SHA-256-Prüfwert stimmt nicht). Es wird nicht ersetzt; bitte ein Backup prüfen.');
    }
    return new File([u8], d.name, { type: 'application/pdf' });
  }
  const v = typ === 'RE' ? rechnungVoll(c, b) : angebotVoll(c, b);
  const art = b.nr ? 'rekonstruktion' : '';
  const bytes = globalThis.PDF.erstellen(typ, v, kontext, { art });
  return new File([bytes], globalThis.PDF.dateiname(typ, v, { art }), { type: 'application/pdf' });
}

/* Bisherige festgeschriebene Belege ohne Original zusätzlich als „gesicherte Rekonstruktion“ ablegen (auf Wunsch).
   aendern(typ, id, f): speichert die Änderung am Beleg (nur das erlaubte Feld „rekonstruktion“). */
export async function rekonstruktionenSichern(aendern, fortschritt) {
  const st = await DB.stand();
  const liste = [];
  for (const typ of ['RE', 'ANG']) for (const b of Object.values(st[STORE[typ]] || {})) if (b.nr && !b.historisch && !b.original && !b.rekonstruktion) liste.push({ typ, b });
  let n = 0;
  for (const { typ, b } of liste) {
    const { datei, info } = await pdfErzeugen(st, typ, b, 'rekonstruktion');
    await lokalSichernGeprueft(datei);
    await aendern(typ, b.id, x => { if (!x.rekonstruktion && !x.original) x.rekonstruktion = info; });
    n++; if (fortschritt) fortschritt(n, liste.length);
  }
  return n;
}
export async function offeneRekonstruktionen() {
  const st = await DB.stand();
  let n = 0;
  for (const s of ['rechnungen', 'angebote']) for (const b of Object.values(st[s] || {})) if (b.nr && !b.historisch && !b.original && !b.rekonstruktion) n++;
  return n;
}
