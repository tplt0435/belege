// Geschäftsvorgänge der Oberfläche. Jede Funktion speichert dauerhaft (lokal) – der Abgleich folgt automatisch.
// Vorgänge mit Nummernvergabe (Speichern, intern „festschreiben“) laufen über sync.vorgang:
// mit Abgleich auf dem zentralen Stand (eindeutige Nummern), sonst lokal in einem Schreibvorgang.
import * as DB from './speicher.js';
import * as Sync from './sync.js';
import { ctx, laden } from './zustand.js';
import * as G from './geschaeft.js';
import * as O from './original.js';
import * as M from './merge.js';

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
  if (G.belegeVonKunde(c.rechnungen, k).length || G.belegeVonKunde(c.angebote, k).length || G.belegeVonKunde(c.angeboteEntfernt || [], k).length || c.vertraege.some(v => v.kundeId === k.id))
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
  if (alt && alt.nr) throw new Error('Der Beleg ' + alt.nr + ' ist bereits gespeichert. Änderungen bitte über „Bearbeiten“.');
  if (alt && alt.festschreibenAngefordert && !b.festschreibenAngefordert) b = { ...b, festschreibenAngefordert: alt.festschreibenAngefordert };
  return speichern(STORE[typ], b);
}
// Nur für leere, nie ausgefüllte Entwürfe (beim Verlassen des Editors) – alles andere geht über den Papierkorb
export async function entwurfLoeschen(typ, id, opt = {}) {
  const alt = await DB.hole(STORE[typ], id);
  if (!alt) return;
  if (alt.nr) throw new Error('Gespeicherte Belege werden in den Papierkorb verschoben.');
  if (opt.still) return DB.loesche(STORE[typ], id);
  return inPapierkorb(typ, id);
}
export async function neuerEntwurf(typ, vorlage) {
  const b = vorlage || G.neuerBeleg(typ);
  await speichern(STORE[typ], b);
  return b;
}

/* ---------- Papierkorb (v3.3): jede Rechnung und jedes Angebot ----------
   Löschen verschiebt immer zuerst in den Papierkorb – Entwurf oder gespeichert, jeder Status. Der Beleg bleibt dabei vollständig
   erhalten (Inhalt, Nummer, Zahlungen, Original-PDF) und wird mit abgeglichen und gesichert.
   Markierung: Zeitstempel „entfernt“ / „wiederhergestellt“ (merge.js) – je Zeitstempel gilt der jüngste Wert, ein älterer
   Datenstand kann eine Markierung nie verlieren. Endgültig löschen: einzeln oder „Papierkorb leeren“, mit Eintrag im
   Löschregister „geloescht“, damit weder ein anderes Gerät noch ein älteres Backup den Beleg zurückbringt. */
export const imPapierkorb = b => M.imPapierkorb(b);
const geraetName = () => { const k = Sync.konfiguration(); return (k && k.geraet) || Sync.geraetVorschlag(); };
const spaeter = (t, als) => (als && t <= als ? new Date(Date.parse(als) + 1).toISOString() : t);   // immer nach dem Vergleichswert
const statusText = (typ, x) => typ === 'RE' ? (x.nr ? (x.art === 'storno' ? 'Stornorechnung' : x.storniertDurch ? 'Storniert' : L.rechnungStatus(G.rechnungVoll(ctx(), x), G.reSumme(ctx(), x).gesamt)) : 'Entwurf')
  : (x.nr ? L.angebotStatus(x) : 'Entwurf');
async function belegAendern(typ, id, f) {
  const b = await DB.hole(STORE[typ], id);
  if (!b) throw new Error('Beleg nicht gefunden');
  const neu = G.klon(b); f(neu); neu.geaendert = jetzt();
  await DB.speichere(STORE[typ], neu);
  return neu;
}
export async function inPapierkorb(typ, id) {
  const b = await DB.hole(STORE[typ], id);
  if (!b) throw new Error('Beleg nicht gefunden.');
  if (M.imPapierkorb(b)) return b;
  let st = '';
  try { st = statusText(typ, b); } catch (e) { st = b.nr ? 'Gespeichert' : 'Entwurf'; }
  return belegAendern(typ, id, x => {
    x.entfernt = spaeter(jetzt(), x.wiederhergestellt);
    x.entferntGeraet = geraetName();
    x.entferntStatus = st;
    if (!x.nr) { x.festschreibenAngefordert = null; x.festschreibenFehler = null; }   // eine offene Nummernanforderung entfällt
  });
}
export const wiederherstellen = (typ, id) => belegAendern(typ, id, x => { if (x.entfernt) x.wiederhergestellt = spaeter(jetzt(), x.entfernt); });
// Kompatibel zu v2.4/v3.2
export const angebotEntfernen = id => inPapierkorb('ANG', id);
export const angebotWiederherstellen = id => wiederherstellen('ANG', id);
export const rechnungEntfernen = async id => { await inPapierkorb('RE', id); return [id]; };
export const rechnungWiederherstellen = async id => { await wiederherstellen('RE', id); return [id]; };

/* Endgültig löschen: nur aus dem Papierkorb, keine weiteren Sperren. Die Nummer wird damit frei (v3.4: die
   nächste neue Rechnung erhält die kleinste freie Nummer). Die zugehörigen PDF-Dateien (Original, frühere Fassungen, gesicherte Rekonstruktion) werden auf diesem
   Gerät mit entfernt. Hinweis zur Aufbewahrungsfrist nur zur Information (merge.js › nochAufbewahren). */
export const endgueltigLoeschbar = b => M.endgueltigLoeschbar(b);
export const nochAufbewahren = b => M.nochAufbewahren(b, L.heute());
export const aufbewahrtBis = b => M.aufbewahrtBis(b);
const dateiIdsVon = b => [b.original, b.rekonstruktion, ...(b.vorFassungen || []).flatMap(f => [f.original, f.rekonstruktion])].filter(Boolean).map(r => r.id);
async function loeschenMitRegister(liste) {
  const reg = M.loeschRegister(await DB.meta('geloescht'));
  const ae = [];
  for (const [s, b] of liste) { reg[M.loeschSchluessel(s, b.id)] = { z: jetzt(), nr: b.nr || null, endgueltig: true, dateien: dateiIdsVon(b).concat(b.dateiId || []) }; ae.push({ s, id: b.id, loeschen: true }); }   // v3.3: „dateien“ → PDFs auf allen Geräten und zentral aufräumen
  ae.push({ meta: 'geloescht', wert: reg });
  await DB.schreiben(ae, { endgueltig: true });
  // PDF-Dateien ohne verbleibenden Verweis aufräumen (nach dem Löschen – schlägt das fehl, bleibt höchstens eine unbenutzte Datei liegen)
  try {
    const st = await DB.stand();
    const noch = new Set([...Object.values(st.rechnungen || {}), ...Object.values(st.angebote || {})].flatMap(x => dateiIdsVon(x).concat(x.dateiId || [])));
    const weg = liste.flatMap(([, b]) => dateiIdsVon(b)).filter(id => !noch.has(id));
    if (weg.length) await DB.tx(['dateien'], 'readwrite', t => { for (const id of weg) t.objectStore('dateien').delete(id); });
  } catch (e) { console.warn('PDF aufräumen', e); }
}
export async function endgueltigLoeschen(typ, id) {
  const b = await DB.hole(STORE[typ], id);
  if (!b) return;
  if (!M.imPapierkorb(b)) throw new Error('Bitte den Beleg zuerst in den Papierkorb verschieben.');
  await loeschenMitRegister([[STORE[typ], b]]);
}
export const angebotEndgueltigLoeschen = id => endgueltigLoeschen('ANG', id);
export async function papierkorbInhalt() {
  const st = await DB.stand();
  const l = [...Object.values(st.rechnungen || {}).map(b => ({ typ: 'RE', b })), ...Object.values(st.angebote || {}).map(b => ({ typ: 'ANG', b }))].filter(x => M.imPapierkorb(x.b));
  return { loeschbar: l, geschuetzt: [] };
}
// Papierkorb leeren: alle Belege im Papierkorb in EINEM Vorgang endgültig löschen
export async function papierkorbLeeren() {
  const { loeschbar } = await papierkorbInhalt();
  if (loeschbar.length) await loeschenMitRegister(loeschbar.map(x => [STORE[x.typ], x.b]));
  return { geloescht: loeschbar.length, geschuetzt: 0 };
}
/* Einzelne Angebote aus einem Backup bzw. Sicherungspunkt wiederherstellen, ohne den übrigen Datenbestand zu verändern.
   • fehlt im aktuellen Stand → wird hinzugefügt (mit seinen PDF-Dateien aus dem Backup) und ist sichtbar
   • vorhanden und im Papierkorb → wird wiederhergestellt
   • gespeicherter Inhalt (gleiche oder höhere Fassung) wird nie überschrieben; ein abweichender Entwurf kommt als Kopie hinzu
   Rückgabe: Liste { nr, ergebnis } */
export async function angeboteAusStandWiederherstellen(angebote, dateien, quelle) {
  const out = [];
  for (const o of angebote) {
    const cur = await DB.hole('angebote', o.id);
    const t = jetzt();
    // v3.4: Nummer inzwischen an ein anderes Angebot vergeben (endgültig gelöscht, Nummer wiederverwendet) → nur als Entwurf
    const vergeben = !cur && o.nr && (await DB.alle('angebote')).some(a => a.id !== o.id && L.nrSchluessel(a.nr) === L.nrSchluessel(o.nr));
    if (vergeben) {
      const x = G.klon(o);
      for (const f of ['nr', 'festgeschrieben', 'original', 'rekonstruktion', 'vorFassungen', 'fassung', 'festschreibenAngefordert', 'festschreibenFehler', ...M.PAPIERKORB_FELDER]) delete x[f];
      Object.assign(x, { id: G.uid(), erstellt: t, geaendert: t, betreff: (o.betreff || 'Angebot') + ' (aus ' + (quelle || 'Backup') + ', bisher ' + o.nr + ')' });
      await DB.speichere('angebote', x);
      out.push({ nr: 'Entwurf', ergebnis: 'als Entwurf hinzugefügt – ' + o.nr + ' ist inzwischen neu vergeben' });
    } else if (!cur) {
      const x = G.klon(o);
      if (M.imPapierkorb(x)) x.wiederhergestellt = spaeter(t, x.entfernt);
      x.geaendert = t;
      const refs = [x.original, x.rekonstruktion].filter(Boolean).map(r => r.id);
      for (const d of (dateien || []).filter(d => refs.includes(d.id))) await DB.dateiSpeichern(d);
      const ae = [{ s: 'angebote', obj: x }];
      if (x.nr) {
        const reg = G.klon(ctx().nummern || { RE: {}, ANG: {} }); reg.ANG = reg.ANG || {}; reg.ANG[L.nrSchluessel(x.nr)] = x.nr;
        ae.push({ meta: 'nummern', wert: reg });
      }
      await DB.schreiben(ae);
      out.push({ nr: x.nr || 'Entwurf', ergebnis: 'hinzugefügt' });
    } else if (M.imPapierkorb(cur)) {
      await angebotWiederherstellen(cur.id);
      out.push({ nr: cur.nr || 'Entwurf', ergebnis: 'aus dem Papierkorb wiederhergestellt' });
    } else if (!cur.nr && !o.nr && !M.gleich(cur.positionen, o.positionen)) {
      const x = G.klon(o); x.id = G.uid(); x.erstellt = t; x.geaendert = t;
      for (const f of M.PAPIERKORB_FELDER) delete x[f];
      delete x.festschreibenAngefordert; delete x.festschreibenFehler;
      x.betreff = (x.betreff || 'Angebot') + ' (aus ' + (quelle || 'Backup') + ')';
      await DB.speichere('angebote', x);
      out.push({ nr: 'Entwurf', ergebnis: 'als Kopie hinzugefügt' });
    } else out.push({ nr: cur.nr || 'Entwurf', ergebnis: 'bereits vorhanden – unverändert' });
  }
  return out;
}

/* ---------- Speichern (intern „festschreiben“): Nummer vergeben, Original-PDF ablegen ----------
   Ergebnis: { nr } | { vorgemerkt: true } (ohne Verbindung mit eingerichtetem Abgleich: die Nummer wird beim nächsten
   Abgleich vergeben, damit sie auf allen Geräten eindeutig bleibt) */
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
/* ---------- Gespeicherte Belege bearbeiten (v3.3) ----------
   Der Arbeitsstand liegt nur auf diesem Gerät (Speicher „lokal“, wird nicht abgeglichen) – erst „Speichern“ erzeugt die neue
   Fassung, die abgeglichen wird. So entsteht nie ein halb bearbeiteter Beleg auf dem anderen Gerät. */
const bearbKey = (typ, id) => 'bearbeitung:' + typ + ':' + id;
export async function bearbeitungHolen(typ, id) { return DB.lokal(bearbKey(typ, id)); }
export async function bearbeitungStarten(typ, id) {
  const vorhanden = await DB.lokal(bearbKey(typ, id));
  if (vorhanden) return vorhanden;
  const b = await DB.hole(STORE[typ], id);
  if (!G.bearbeitbar(b)) throw new Error('Dieser Beleg lässt sich hier nicht bearbeiten.');
  const e = { ...G.bearbeitungsEntwurf(ctx(), b), id, basisFassung: b.fassung || 1, begonnen: jetzt() };
  await DB.setLokal(bearbKey(typ, id), e);
  return e;
}
export const bearbeitungAblegen = (typ, id, e) => DB.setLokal(bearbKey(typ, id), { ...e, geaendert: jetzt() });
export const bearbeitungVerwerfen = (typ, id) => DB.setLokal(bearbKey(typ, id), undefined);
export async function bearbeitungSpeichern(typ, id) {
  const e = await DB.lokal(bearbKey(typ, id));
  if (!e) throw new Error('Keine offene Bearbeitung.');
  const r = await Sync.vorgangLokal(st => G.neueFassungImStand(st, typ, id, e));
  await DB.setLokal(bearbKey(typ, id), undefined);
  if (Sync.aktiv()) Sync.abgleichen().catch(() => {});
  return r;
}

const verbindungNoetig = e => { if (istVerbindungsfehler(e)) { const f = new Error('Für diesen Vorgang wird eine neue Rechnungsnummer vergeben. Das ist nur mit Verbindung zur zentralen Ablage möglich, damit keine Nummer doppelt vergeben wird. Bitte später erneut versuchen.'); f.offline = true; return f; } return e; };
export async function stornieren(id) {
  try { return await Sync.vorgang(st => G.stornoImStand(st, id)); } catch (e) { throw verbindungNoetig(e); }
}
export async function zuruecknehmen(id) {
  try { return await Sync.vorgang(st => G.zuruecknehmenImStand(st, id)); } catch (e) { throw verbindungNoetig(e); }
}

/* ---------- Zahlungen / Status (an gespeicherten Belegen ohne neue Fassung) ---------- */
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
// Gespeicherte Belege: Original-PDF bzw. gesicherte Rekonstruktion aus dem Speicher, sonst Rekonstruktion; Entwürfe: neu erzeugt
export const pdfDatei = (typ, b) => O.pdfDatei(typ, b, ctx(), pdfKontext(), Sync.dateiHolen);
export const rekonstruktionenSichern = fortschritt => O.rekonstruktionenSichern((typ, id, f) => belegAendern(typ, id, f), fortschritt);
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
