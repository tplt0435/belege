// Geschäftsvorgänge der Oberfläche. Jede Funktion speichert dauerhaft (lokal) – der Abgleich folgt automatisch.
// Vorgänge mit Nummernvergabe (Festschreiben, Storno, Zurücknehmen) laufen über sync.vorgang:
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
  if (alt && alt.nr) throw new Error('Der Beleg ' + alt.nr + ' ist festgeschrieben und kann nicht mehr geändert werden.');
  if (alt && alt.festschreibenAngefordert && !b.festschreibenAngefordert) b = { ...b, festschreibenAngefordert: alt.festschreibenAngefordert };
  return speichern(STORE[typ], b);
}
export async function entwurfLoeschen(typ, id, opt = {}) {
  const alt = await DB.hole(STORE[typ], id);
  if (!alt) return;
  if (alt.nr) throw new Error('Festgeschriebene Belege können nicht gelöscht werden.');
  if (alt.festschreibenAngefordert) throw new Error('Der Entwurf ist zum Festschreiben vorgemerkt. Bitte zuerst die Vormerkung aufheben.');
  if (opt.still) return DB.loesche(STORE[typ], id);   // leerer, nie benutzter Entwurf: ohne Eintrag im Löschregister
  const reg = M.loeschRegister(await DB.meta('geloescht'));
  reg[M.loeschSchluessel(STORE[typ], id)] = { z: jetzt(), nr: null };
  await DB.schreiben([{ s: STORE[typ], id, loeschen: true }, { meta: 'geloescht', wert: reg }]);
}
export async function neuerEntwurf(typ, vorlage) {
  const b = vorlage || G.neuerBeleg(typ);
  await speichern(STORE[typ], b);
  return b;
}

/* ---------- Papierkorb für Angebote (v2.4) ----------
   Jedes Angebot – Entwurf, offen, angenommen, abgelehnt, abgelaufen – kann in den Papierkorb verschoben und wiederhergestellt
   werden. Es bleibt dabei vollständig gespeichert (Inhalt, Nummer, Status, Verknüpfungen, Original-PDF), in Abgleich und Backup.
   Markierung: Zeitstempel „entfernt“ / „wiederhergestellt“ (siehe merge.js) – ältere Datenstände können sie nicht verlieren.
   Endgültig gelöscht werden können nur Entwürfe im Papierkorb; festgeschriebene Angebote nie (Nummern bleiben nachvollziehbar). */
export const imPapierkorb = b => M.imPapierkorb(b);
// Sperrgrund ('' = möglich). Nur ein zum Festschreiben vorgemerkter Entwurf wartet auf die Nummernvergabe und bleibt gesperrt.
export function angebotEntfernbar(c, a) {
  if (!a) return 'Angebot nicht gefunden.';
  if (M.imPapierkorb(a)) return 'Das Angebot liegt bereits im Papierkorb.';
  if (!a.nr && a.festschreibenAngefordert) return 'Der Entwurf ist zum Festschreiben vorgemerkt. Bitte zuerst die Vormerkung aufheben.';
  return '';
}
// Hinweise für die Sicherheitsabfrage (Verknüpfungen, Status) – sperren nichts
export function angebotHinweise(c, a) {
  const h = [];
  const re = c.rechnungen.filter(r => a.nr && r.angebotNr === a.nr).map(r => r.nr || 'Entwurf');
  const ve = c.vertraege.filter(v => a.nr && v.angebotNr === a.nr).map(v => v.nr || 'ohne Nummer');
  if (a.status === 'Angenommen') h.push('Das Angebot ist angenommen.');
  if (a.versendet) h.push('Das Angebot ist als versendet markiert.');
  if (re.length) h.push('Rechnung ' + re.join(', ') + ' bezieht sich darauf.');
  if (ve.length) h.push('Vertrag ' + ve.join(', ') + ' bezieht sich darauf.');
  return h;
}
const geraetName = () => { const k = Sync.konfiguration(); return (k && k.geraet) || Sync.geraetVorschlag(); };
const spaeter = (t, als) => (als && t <= als ? new Date(Date.parse(als) + 1).toISOString() : t);   // immer nach dem Vergleichswert
export async function angebotEntfernen(id) {
  const a = await DB.hole('angebote', id);
  const grund = angebotEntfernbar(ctx(), a);
  if (grund) throw new Error(grund);
  return belegAendern('ANG', id, x => {
    x.entfernt = spaeter(jetzt(), x.wiederhergestellt);
    x.entferntGeraet = geraetName();
    x.entferntStatus = x.nr ? L.angebotStatus(x) : 'Entwurf';
  });
}
export async function angebotWiederherstellen(id) {
  return belegAendern('ANG', id, x => { if (x.entfernt) x.wiederhergestellt = spaeter(jetzt(), x.entfernt); });
}
/* ---------- Papierkorb für Rechnungen (v3.2): Stornorechnungen und stornierte Rechnungen ----------
   Ein Storno-Paar (Rechnung + Stornorechnung) ist buchhalterisch abgeschlossen und darf aus der aktiven Ansicht verschwinden.
   Beide Belege bleiben unverändert gespeichert (Nummern, Vermerk „storniert durch“, Original-PDF) – in Abgleich und Backup. */
export const stornoPartner = (c, r) => !r ? null : r.art === 'storno' ? c.rechnungen.find(x => x.nr && x.nr === r.stornoVon) || null
  : r.storniertDurch ? c.rechnungen.find(x => x.nr && x.nr === r.storniertDurch) || null : null;
export function rechnungEntfernbar(c, r) {
  if (!r) return 'Rechnung nicht gefunden.';
  if (M.imPapierkorb(r)) return 'Die Rechnung liegt bereits im Papierkorb.';
  if (!r.nr) return 'Entwürfe werden direkt gelöscht.';
  if (r.art !== 'storno' && !r.storniertDurch) return 'Nur Stornorechnungen und stornierte Rechnungen können in den Papierkorb. Offene oder bezahlte Rechnungen bleiben sichtbar.';
  return '';
}
const markieren = x => { x.entfernt = spaeter(jetzt(), x.wiederhergestellt); x.entferntGeraet = geraetName(); x.entferntStatus = x.art === 'storno' ? 'Stornorechnung' : 'Storniert'; };
export async function rechnungEntfernen(id, opt = {}) {
  const c = ctx();
  const r = await DB.hole('rechnungen', id);
  const grund = rechnungEntfernbar(c, r);
  if (grund) throw new Error(grund);
  const ids = [id];
  const p = opt.mitPartner ? stornoPartner(c, r) : null;
  if (p && !M.imPapierkorb(p)) ids.push(p.id);
  const ae = [];
  for (const i of ids) { const x = G.klon(await DB.hole('rechnungen', i)); markieren(x); x.geaendert = jetzt(); ae.push({ s: 'rechnungen', obj: x }); }
  await DB.schreiben(ae);
  return ids;
}
export async function rechnungWiederherstellen(id, opt = {}) {
  const ids = [id];
  if (opt.mitPartner) { const r = await DB.hole('rechnungen', id); const p = stornoPartner(ctx(), r); if (p && M.imPapierkorb(p)) ids.push(p.id); }
  const ae = [];
  for (const i of ids) { const x = G.klon(await DB.hole('rechnungen', i)); if (x.entfernt) x.wiederhergestellt = spaeter(jetzt(), x.entfernt); x.geaendert = jetzt(); ae.push({ s: 'rechnungen', obj: x }); }
  await DB.schreiben(ae);
  return ids;
}

/* ---------- Endgültig löschen (v3.2) ----------
   Möglich nur für Belege im Papierkorb, die keiner Aufbewahrungspflicht (mehr) unterliegen: Entwürfe jederzeit, festgeschriebene
   Belege erst nach Ablauf der Frist (siehe merge.js › aufbewahrtBis). Jede endgültige Löschung kommt ins Register „geloescht“,
   damit Abgleich und Backups den Beleg nie wieder anlegen. Die Nummer bleibt im Nummernregister vergeben. */
export const aufbewahrtBis = b => M.aufbewahrtBis(b);
export const endgueltigLoeschbar = b => M.endgueltigLoeschbar(b, L.heute());
const STORE_VON = { RE: 'rechnungen', ANG: 'angebote' };
function sperrText(typ, b) {
  const was = typ === 'RE' ? (b.art === 'storno' ? 'Stornorechnungen' : 'Rechnungen') : 'Angebote';
  return 'Festgeschriebene ' + was + ' unterliegen der Aufbewahrungspflicht und werden erst nach dem ' + M.aufbewahrtBis(b).split('-').reverse().join('.') + ' endgültig gelöscht – bis dahin bleiben sie im Papierkorb nachvollziehbar.';
}
async function loeschenMitRegister(liste) {
  const reg = M.loeschRegister(await DB.meta('geloescht'));
  const ae = [];
  for (const [s, b] of liste) { reg[M.loeschSchluessel(s, b.id)] = { z: jetzt(), nr: b.nr || null, endgueltig: true }; ae.push({ s, id: b.id, loeschen: true }); }
  ae.push({ meta: 'geloescht', wert: reg });
  await DB.schreiben(ae, { endgueltig: L.heute() });
}
export async function endgueltigLoeschen(typ, id) {
  const b = await DB.hole(STORE_VON[typ], id);
  if (!b) return;
  if (!M.imPapierkorb(b)) throw new Error('Nur Belege im Papierkorb können endgültig gelöscht werden.');
  if (!endgueltigLoeschbar(b)) throw new Error(sperrText(typ, b));
  await loeschenMitRegister([[STORE_VON[typ], b]]);
}
// Kompatibel zu v2.4
export const angebotEndgueltigLoeschen = id => endgueltigLoeschen('ANG', id);
// Papierkorb-Inhalt mit Einteilung (löschbar / geschützt)
export async function papierkorbInhalt() {
  const st = await DB.stand();
  const l = [...Object.values(st.rechnungen || {}).map(b => ({ typ: 'RE', b })), ...Object.values(st.angebote || {}).map(b => ({ typ: 'ANG', b }))].filter(x => M.imPapierkorb(x.b));
  return { loeschbar: l.filter(x => endgueltigLoeschbar(x.b)), geschuetzt: l.filter(x => !endgueltigLoeschbar(x.b)) };
}
// Papierkorb leeren: alle endgültig löschbaren Belege in EINEM Vorgang; geschützte bleiben unverändert liegen
export async function papierkorbLeeren() {
  const { loeschbar, geschuetzt } = await papierkorbInhalt();
  if (loeschbar.length) await loeschenMitRegister(loeschbar.map(x => [STORE_VON[x.typ], x.b]));
  return { geloescht: loeschbar.length, geschuetzt: geschuetzt.length };
}
/* Einzelne Angebote aus einem Backup bzw. Sicherungspunkt wiederherstellen, ohne den übrigen Datenbestand zu verändern.
   • fehlt im aktuellen Stand → wird hinzugefügt (mit seinen PDF-Dateien aus dem Backup) und ist sichtbar
   • vorhanden und im Papierkorb → wird wiederhergestellt
   • festgeschriebener Inhalt wird nie überschrieben; ein abweichender Entwurf kommt als Kopie hinzu
   Rückgabe: Liste { nr, ergebnis } */
export async function angeboteAusStandWiederherstellen(angebote, dateien, quelle) {
  const out = [];
  for (const o of angebote) {
    const cur = await DB.hole('angebote', o.id);
    const t = jetzt();
    if (!cur) {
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
// Festgeschriebene Belege: Original-PDF bzw. gesicherte Rekonstruktion aus dem Speicher, sonst Rekonstruktion; Entwürfe: neu erzeugt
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
