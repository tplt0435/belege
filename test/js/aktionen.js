// Geschäftsvorgänge der Oberfläche. Jede Funktion speichert dauerhaft (lokal) – der Abgleich folgt automatisch.
// Vorgänge mit Nummernvergabe (Festschreiben, Storno, Zurücknehmen) laufen über sync.vorgang:
// mit Abgleich auf dem zentralen Stand (eindeutige Nummern), sonst lokal in einem Schreibvorgang.
import * as DB from './speicher.js';
import * as Sync from './sync.js';
import { ctx, laden } from './zustand.js';
import * as G from './geschaeft.js';

const L = globalThis.Logik;
const jetzt = G.jetztIso;
export const STORE = { RE: 'rechnungen', ANG: 'angebote' };

/* ---------- Stammdaten ---------- */
export async function speichern(store, obj) {
  const o = G.klon(obj); o.geaendert = jetzt();
  if (!o.erstellt) o.erstellt = o.geaendert;
  await DB.speichere(store, o);
  return o;
}
export const kundeSpeichern = k => speichern('kunden', k);
export const leistungSpeichern = l => speichern('leistungen', l);
export const vertragSpeichern = v => speichern('vertraege', v);
export async function kundeLoeschen(k) {
  const c = ctx();
  if (G.belegeVonKunde(c.rechnungen, k).length || G.belegeVonKunde(c.angebote, k).length || c.vertraege.some(v => v.kundeId === k.id))
    throw new Error('Kunden mit Belegen oder Verträgen können nicht gelöscht werden. Stattdessen „inaktiv“ setzen.');
  await DB.loesche('kunden', k.id);
}
export const leistungLoeschen = l => DB.loesche('leistungen', l.id);
export async function vertragLoeschen(v) {
  if (ctx().rechnungen.some(r => r.vertragId === v.id && r.nr)) throw new Error('Zu diesem Vertrag gibt es bereits Rechnungen. Stattdessen den Vertrag beenden.');
  await DB.loesche('vertraege', v.id);
}

export function neuerKunde() {
  const c = ctx();
  return { id: G.uid(), nr: G.naechsteKundenNr(c), name: '', zusatz: '', anrede: '', strasse: '', plz: '', ort: '', tel: '', mail: '', art: '', ziel: '', hinweis: '',
    aktiv: true, objekte: [], ansprechpartner: [], preise: [] };
}
export function neuesObjekt() { return { id: G.uid(), bezeichnung: '', strasse: '', plz: '', ort: '', flaeche: '', zugang: '', hinweis: '' }; }
export function neueLeistung() {
  return { id: G.uid(), nr: G.naechsteLeistungNr(ctx()), kategorie: '', text: '', einheit: 'Std.', preis: '', intervall: 'einmalig', intern: '', aktiv: true };
}

/* ---------- Entwürfe ---------- */
export async function entwurfSpeichern(typ, b) {
  const alt = await DB.hole(STORE[typ], b.id);
  if (alt && alt.nr) throw new Error('Der Beleg ' + alt.nr + ' ist festgeschrieben und kann nicht mehr geändert werden.');
  if (alt && alt.festschreibenAngefordert && !b.festschreibenAngefordert) b = { ...b, festschreibenAngefordert: alt.festschreibenAngefordert };
  return speichern(STORE[typ], b);
}
export async function entwurfLoeschen(typ, id) {
  const alt = await DB.hole(STORE[typ], id);
  if (!alt) return;
  if (alt.nr) throw new Error('Festgeschriebene Belege können nicht gelöscht werden.');
  if (alt.festschreibenAngefordert) throw new Error('Der Entwurf ist zum Festschreiben vorgemerkt. Bitte zuerst die Vormerkung aufheben.');
  await DB.loesche(STORE[typ], id);
}
export async function neuerEntwurf(typ, vorlage) {
  const b = vorlage || G.neuerBeleg(typ);
  await speichern(STORE[typ], b);
  return b;
}

/* ---------- Festgeschriebene Angebote entfernen ----------
   Angebote sind keine Rechnungen: ein festgeschriebenes, aber nie versendetes und unverbindliches Angebot darf aus der Liste
   entfernt werden. Es wird nicht physisch gelöscht, sondern als „entfernt“ markiert (bleibt in Backup und Abgleich, kann
   wiederhergestellt werden, taucht nach einem Abgleich nicht wieder auf). Die Nummer bleibt vergeben und wird nie neu verwendet. */
export function angebotEntfernbar(c, a) {
  if (!a || !a.nr) return 'Nur festgeschriebene Angebote.';
  if (a.versendet) return 'Das Angebot ist als versendet markiert und bleibt deshalb erhalten.';
  if (a.status === 'Angenommen') return 'Das Angebot ist angenommen und damit verbindlich.';
  if (a.status === 'Abgelehnt') return 'Das Angebot wurde beim Kunden abgelehnt und ist damit dokumentiert.';
  if (c.rechnungen.some(r => r.angebotNr && r.angebotNr === a.nr)) return 'Aus dem Angebot ist bereits eine Rechnung entstanden.';
  if (c.vertraege.some(v => v.angebotNr && v.angebotNr === a.nr)) return 'Aus dem Angebot ist bereits ein Vertrag entstanden.';
  return '';
}
export async function angebotEntfernen(id) {
  const a = await DB.hole('angebote', id);
  const grund = angebotEntfernbar(ctx(), a);
  if (grund) throw new Error(grund);
  return belegAendern('ANG', id, x => { x.entfernt = jetzt(); });
}
export const angebotWiederherstellen = id => belegAendern('ANG', id, x => { delete x.entfernt; });

/* ---------- Festschreiben ----------
   Ergebnis: { nr } | { vorgemerkt: true } (ohne Verbindung: wird beim nächsten Abgleich automatisch festgeschrieben) */
const istVerbindungsfehler = e => e instanceof Sync.OfflineFehler || (e && e.art && ['offline', 'limit', 'unbekannt', 'zugang', 'recht', 'nichtgefunden'].includes(e.art));
export async function festschreiben(typ, id) {
  try {
    const r = await Sync.vorgang(st => G.festschreibenImStand(st, typ, id));
    return { nr: r.nr };
  } catch (e) {
    if (!istVerbindungsfehler(e)) throw e;
    const b = await DB.hole(STORE[typ], id);
    if (!b || b.nr) throw e;
    await speichern(STORE[typ], { ...b, festschreibenAngefordert: jetzt(), festschreibenFehler: null });
    return { vorgemerkt: true, grund: e.message };
  }
}
export async function vormerkungAufheben(typ, id) {
  const b = await DB.hole(STORE[typ], id);
  if (!b || b.nr) return;
  await speichern(STORE[typ], { ...b, festschreibenAngefordert: null, festschreibenFehler: null });
}
const verbindungNoetig = e => { if (istVerbindungsfehler(e)) { const f = new Error('Für diesen Vorgang wird eine neue Rechnungsnummer vergeben. Das ist nur mit Verbindung zur zentralen Ablage möglich, damit keine Nummer doppelt vergeben wird. Bitte später erneut versuchen.'); f.offline = true; return f; } return e; };
export async function stornieren(id) {
  try { return await Sync.vorgang(st => G.stornoImStand(st, id)); } catch (e) { throw verbindungNoetig(e); }
}
export async function zuruecknehmen(id) {
  try { return await Sync.vorgang(st => G.zuruecknehmenImStand(st, id)); } catch (e) { throw verbindungNoetig(e); }
}

/* ---------- Zahlungen / Status (an festgeschriebenen Belegen erlaubt) ---------- */
async function belegAendern(typ, id, f) {
  const b = await DB.hole(STORE[typ], id);
  if (!b) throw new Error('Beleg nicht gefunden');
  const neu = G.klon(b); f(neu); neu.geaendert = jetzt();
  await DB.speichere(STORE[typ], neu);
  return neu;
}
export const zahlungHinzufuegen = (id, z) => belegAendern('RE', id, r => {
  r.zahlungen = (r.zahlungen || []).concat({ id: G.uid(), datum: z.datum, betrag: L.round2(L.num(z.betrag)), art: z.art || '', notiz: z.notiz || '' });
});
export const zahlungEntfernen = (id, zid, index) => belegAendern('RE', id, r => {
  r.zahlungen = (r.zahlungen || []).filter((z, i) => (z.id ? z.id !== zid : i !== index));
});
export const angebotStatusSetzen = (id, status) => belegAendern('ANG', id, a => { a.status = status; });
export const notizSetzen = (typ, id, text) => belegAendern(typ, id, b => { b.notizIntern = text; });
export const versendetSetzen = (typ, id, wert) => belegAendern(typ, id, b => { b.versendet = wert || null; });

/* ---------- Einstellungen ---------- */
export async function einstellungenSpeichern(e) { await DB.setMeta('einstellungen', G.klon(e)); }
export async function logoSpeichern(logo) { await DB.setMeta('logo', logo || null); }

/* ---------- Verträge: fällige Abrechnungen als Entwürfe anlegen ---------- */
export async function vertragsEntwuerfe(liste) {
  const c = ctx();
  const neu = liste.map(({ v, p }) => G.vertragEntwurf(c, v, p));
  if (!neu.length) return [];
  await DB.schreiben(neu.map(obj => ({ s: 'rechnungen', obj: { ...obj, erstellt: jetzt(), geaendert: jetzt() } })));
  return neu;
}
export async function monatsEntwurf(r) {
  const e = G.folgeEntwurf(ctx(), r);
  await speichern('rechnungen', e);
  return e;
}

/* ---------- PDF ---------- */
export function pdfKontext() {
  const c = ctx();
  return { firma: c.einst.firma, logo: c.logoBytes && c.logo ? { w: c.logo.w, h: c.logo.h, bytes: c.logoBytes } : null };
}
export function pdfDatei(typ, b) {
  const c = ctx();
  const v = typ === 'RE' ? G.rechnungVoll(c, b) : G.angebotVoll(c, b);
  const bytes = globalThis.PDF.erstellen(typ, v, pdfKontext());
  return new File([bytes], globalThis.PDF.dateiname(typ, v), { type: 'application/pdf' });
}
export async function teilen(datei, titel) {
  if (navigator.canShare && /iPhone|iPad|Android/.test(navigator.userAgent) && navigator.canShare({ files: [datei] })) {
    try { await navigator.share({ files: [datei], title: titel }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  herunterladen(datei);
  return true;
}
export function herunterladen(datei) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(datei); a.download = datei.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export function oeffnen(datei) {
  const url = URL.createObjectURL(datei);
  const w = window.open(url, '_blank');
  if (!w) location.href = url;
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}
export function b64Datei(b64, name, mime) {
  const s = atob(b64); const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return new File([u], name, { type: mime || 'application/octet-stream' });
}
