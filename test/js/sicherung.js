// Datensicherung:
//  1. Automatische Sicherungspunkte auf diesem Gerät (die letzten 30 + je Tag einer für 14 Tage)
//  2. Vollständiges Backup als Datei (Export/Import, auch im Format der bisherigen App „belege-backup“)
//  3. Am PC: automatische Sicherung in einen gewählten Ordner (File System Access, Chrome/Edge)
//  4. Mit Abgleich zusätzlich: jede Version in der zentralen Ablage (sync.js → verlauf)
import * as DB from './speicher.js';
import { klon, uid } from './geschaeft.js';

const L = globalThis.Logik;
export const MAX_NEUESTE = 30, TAGE = 14;
const nrKey = nr => String(nr || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export function pruefsumme(str) {
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ str.length;
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519); }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0') + '-' + str.length;
}
export function aufbewahrung(liste, jetzt) {
  const behalten = new Set(liste.slice(0, MAX_NEUESTE).map(x => x.id));
  const grenze = new Date((jetzt || Date.now()) - TAGE * 864e5).toISOString();
  const tage = new Set();
  for (const s of liste) { const t = s.erstellt.slice(0, 10); if (s.erstellt >= grenze && !tage.has(t)) { tage.add(t); behalten.add(s.id); } }
  return liste.filter(x => !behalten.has(x.id)).map(x => x.id);
}
export function anzahl(st) {
  const w = s => Object.values(st[s] || {});
  return { kunden: w('kunden').length, leistungen: w('leistungen').length, vertraege: w('vertraege').length,
    angebote: w('angebote').filter(a => a.nr).length, rechnungen: w('rechnungen').filter(r => r.nr).length,
    entwuerfe: w('angebote').filter(a => !a.nr).length + w('rechnungen').filter(r => !r.nr).length };
}
export const anzahlText = a => `${a.kunden} Kunden · ${a.rechnungen} Rechnungen · ${a.angebote} Angebote${a.vertraege ? ' · ' + a.vertraege + ' Verträge' : ''}${a.entwuerfe ? ' · ' + a.entwuerfe + ' Entwürfe' : ''}`;

/* ---------- 1. Sicherungspunkte ---------- */
let laeuft = Promise.resolve(), timer = 0, anlaesse = [], ausgesetzt = 0;
async function erstellen(anlass, erzwingen) {
  const st = await DB.stand();
  const a = anzahl(st);
  if (!st.meta.einstellungen && !(a.kunden + a.rechnungen + a.angebote + a.entwuerfe)) return null;
  const json = JSON.stringify(st);
  const ps = pruefsumme(json);
  const liste = (await DB.sicherungen()).sort((x, y) => y.erstellt.localeCompare(x.erstellt));
  if (liste[0] && liste[0].pruefsumme === ps && !erzwingen) return null;
  const jetzt = new Date();
  const rec = { id: 's' + jetzt.getTime().toString(36) + Math.random().toString(36).slice(2, 6), erstellt: jetzt.toISOString(), anlass: anlass || 'Änderung',
    pruefsumme: ps, groesse: json.length, anzahl: a, format: 2, stand: st };
  await DB.sicherungHinzufuegen(rec, aufbewahrung([rec].concat(liste), jetzt.getTime()));
  return rec;
}
function ausfuehren() {
  clearTimeout(timer); timer = 0;
  if (!anlaesse.length) return laeuft;
  const t = [...new Set(anlaesse)]; anlaesse = [];
  const anlass = t.slice(0, 3).join(' · ') + (t.length > 3 ? ' · +' + (t.length - 3) + ' weitere' : '');
  laeuft = laeuft.then(() => erstellen(anlass)).catch(e => { console.warn('Sicherungspunkt', e); return null; });
  return laeuft;
}
const ANLASS = { speichern: 'Änderung', abgleich: 'Abgleich mit anderem Gerät', vorgang: 'Festschreiben/Storno', wiederherstellung: 'Wiederherstellung', import: 'Import' };
export function starten() {
  DB.beobachten(info => {
    if (ausgesetzt) return;
    anlaesse.push(ANLASS[info.art] || 'Änderung');
    clearTimeout(timer);
    timer = setTimeout(ausfuehren, 20000);   // Tippen in Formularen ergibt nicht dutzende Sicherungspunkte
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && anlaesse.length) ausfuehren(); });
  addEventListener('pagehide', () => { if (anlaesse.length) ausfuehren(); });
  setTimeout(() => { laeuft = laeuft.then(() => erstellen('App gestartet')).catch(() => null); }, 3000);
}
export const liste = async () => (await DB.sicherungen()).sort((a, b) => b.erstellt.localeCompare(a.erstellt));
export const jetztSichern = (anlass) => { anlaesse = []; clearTimeout(timer); laeuft = laeuft.then(() => erstellen(anlass, true)); return laeuft; };

// Sicherungspunkte der bisherigen App (format 1) in das neue Format überführen
function standAusPunkt(rec) {
  if (rec.stand) return rec.stand;
  return standAusAlt({ ...rec.daten, format: 'belege-backup' }).stand;
}
// Festgeschriebene Belege, die beim Ersetzen durch st verschwinden würden
export function fehlendeBelege(st) {
  return (async () => {
    const jetzt = await DB.stand();
    const out = [];
    for (const s of ['rechnungen', 'angebote']) for (const b of Object.values(jetzt[s] || {})) {
      if (!b.nr) continue;
      if (!Object.values(st[s] || {}).some(x => x.id === b.id || nrKey(x.nr) === nrKey(b.nr))) out.push(b.nr);
    }
    return out;
  })();
}
export async function wiederherstellen(id) {
  await ausfuehren();
  const rec = (await DB.sicherungen()).find(x => x.id === id);
  if (!rec) throw new Error('Sicherungspunkt nicht gefunden');
  await erstellen('Stand vor der Wiederherstellung', true);
  ausgesetzt++;
  try { await DB.allesErsetzen(standAusPunkt(rec), { art: 'wiederherstellung' }); } finally { ausgesetzt--; }
  await erstellen('Wiederhergestellt: Stand vom ' + new Date(rec.erstellt).toLocaleString('de-DE'), true);
  return rec;
}
export const punktStand = rec => standAusPunkt(rec);

/* ---------- 2. Backup-Datei ---------- */
export async function exportDaten() {
  const st = await DB.stand();
  const dateien = await DB.alle('dateien');
  return { format: 'derletal-backup', version: 1, erstellt: new Date().toISOString(), anwendung: 'Derletal', anzahl: anzahl(st), stand: st, dateien };
}
export function backupDateiname(d = new Date()) {
  return 'Derletal_Backup_' + L.iso(d) + '_' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + '.json';
}
export async function exportDatei() {
  const d = await exportDaten();
  return new File([JSON.stringify(d)], backupDateiname(), { type: 'application/json' });
}
export async function exportBestaetigt() {
  await DB.setMetaIntern('letztesBackup', new Date().toISOString());
  await DB.setMetaIntern('aenderungen', 0);
}

// Altes Format (bisherige App) → neues Format. Ergänzt fehlende IDs (Zahlungen, Objekte, Ansprechpartner) und Objekt-Zuordnung.
export function standAusAlt(d) {
  const st = { kunden: {}, leistungen: {}, angebote: {}, rechnungen: {}, vertraege: {}, meta: {} };
  const kunden = (d.kunden || []).map(k0 => {
    const k = klon(k0);
    k.objekte = (k.objekte || []).map(o => ({ ...o, id: o.id || uid() }));
    k.ansprechpartner = (k.ansprechpartner || []).map(a => ({ ...a, id: a.id || uid() }));
    if (k.aktiv === undefined) k.aktiv = true;
    return k;
  });
  for (const k of kunden) st.kunden[k.id] = k;
  for (const l of (d.leistungen || [])) st.leistungen[l.id] = klon(l);
  for (const v of (d.vertraege || [])) st.vertraege[v.id] = klon(v);
  const objektText = o => [o.bezeichnung, o.strasse, [o.plz, o.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const objektId = b => {
    if (b.objektId || !b.objekt) return b.objektId || '';
    const k = kunden.find(x => x.id === b.kundeId) || kunden.find(x => b.kunde && b.kunde.nr && x.nr === b.kunde.nr);
    const o = k && k.objekte.find(x => objektText(x) === b.objekt);
    return o ? o.id : '';
  };
  for (const r0 of (d.rechnungen || [])) {
    const r = klon(r0);
    r.zahlungen = (r.zahlungen || []).map(z => ({ ...z, id: z.id || uid() }));
    if (!r.nr) r.objektId = objektId(r);           // festgeschriebene Belege bleiben unverändert (bis auf Zahlungs-IDs)
    st.rechnungen[r.id] = r;
  }
  for (const a0 of (d.angebote || [])) { const a = klon(a0); if (!a.nr) a.objektId = objektId(a); st.angebote[a.id] = a; }
  if (d.einstellungen) st.meta.einstellungen = { id: 'einstellungen', wert: klon(d.einstellungen) };
  if (d.logo) st.meta.logo = { id: 'logo', wert: klon(d.logo) };
  const reg = { RE: {}, ANG: {} };
  const n = d.nummern || {};
  for (const art of ['RE', 'ANG']) {
    const quelle = Array.isArray(n[art]) ? n[art] : Object.values(n[art] || {});
    for (const nr of quelle) if (nr) reg[art][nrKey(nr)] = nr;
  }
  for (const r of Object.values(st.rechnungen)) if (r.nr) reg.RE[nrKey(r.nr)] = r.nr;
  for (const a of Object.values(st.angebote)) if (a.nr) reg.ANG[nrKey(a.nr)] = a.nr;
  st.meta.nummern = { id: 'nummern', wert: reg };
  return { stand: st, dateien: d.dateien || [] };
}

// Backup-Datei lesen und prüfen → { stand, dateien, art: 'backup'|'altbackup'|'startdaten', erstellt }
export function backupLesen(text) {
  let d;
  try { d = JSON.parse(text); } catch (e) { throw new Error('Die Datei ist keine gültige Sicherung (kein JSON).'); }
  if (d && d.format === 'derletal-backup' && d.stand) {
    const st = d.stand;
    for (const s of [...DB.DATEN]) st[s] = st[s] || {};
    st.meta = st.meta || {};
    return { stand: st, dateien: d.dateien || [], art: 'backup', erstellt: d.erstellt };
  }
  if (d && d.format === 'belege-backup' && d.einstellungen) {
    const r = standAusAlt(d);
    return { ...r, art: d.quelle && d.art !== 'vollbackup' ? 'startdaten' : 'altbackup', erstellt: d.erstellt };
  }
  throw new Error('Die Datei ist keine Derletal-Sicherung.');
}
export async function einspielen(b) {
  await ausfuehren();
  await erstellen('Stand vor dem Einspielen eines Backups', true);
  ausgesetzt++;
  try { await DB.allesErsetzen(b.stand, { dateien: b.dateien, art: 'import' }); } finally { ausgesetzt--; }
  await DB.setMetaIntern('aenderungen', 0);
  await erstellen('Backup eingespielt', true);
}

/* ---------- 3. Sicherungsordner am PC ---------- */
export const ordnerMoeglich = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;
export async function ordnerWaehlen() {
  const h = await window.showDirectoryPicker({ id: 'derletal-sicherung', mode: 'readwrite' });
  await DB.setLokal('sicherungsOrdner', h);
  return h;
}
export const ordner = () => DB.lokal('sicherungsOrdner');
export const ordnerEntfernen = () => DB.setLokal('sicherungsOrdner', undefined);
export async function ordnerRecht(h, fragen) {
  if (!h) return 'keiner';
  const opt = { mode: 'readwrite' };
  let r = await h.queryPermission(opt);
  if (r !== 'granted' && fragen) r = await h.requestPermission(opt);
  return r;
}
export async function inOrdnerSichern(fragen) {
  const h = await ordner();
  if (!h) throw new Error('Kein Sicherungsordner gewählt.');
  if (await ordnerRecht(h, fragen) !== 'granted') throw new Error('Kein Zugriff auf den Sicherungsordner – bitte „Jetzt sichern“ antippen und den Zugriff erlauben.');
  const datei = await exportDatei();
  const fh = await h.getFileHandle(datei.name, { create: true });
  const w = await fh.createWritable();
  await w.write(datei); await w.close();
  await DB.setLokal('ordnerLetzte', new Date().toISOString());
  await exportBestaetigt();
  return datei.name;
}
// Automatisch einmal täglich (nur wenn der Browser den Zugriff dauerhaft erlaubt hat)
export async function ordnerAutomatik() {
  try {
    const h = await ordner();
    if (!h || await ordnerRecht(h, false) !== 'granted') return null;
    const letzte = await DB.lokal('ordnerLetzte');
    const aenderungen = (await DB.meta('aenderungen')) || 0;
    if (letzte && letzte.slice(0, 10) === L.heute() && !aenderungen) return null;
    if (letzte && Date.now() - Date.parse(letzte) < 6 * 3600e3) return null;
    return await inOrdnerSichern(false);
  } catch (e) { console.warn('Ordner-Sicherung', e); return null; }
}
