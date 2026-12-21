// Automatischer Abgleich zwischen den Geräten über die zentrale Ablage (privates GitHub-Repository).
// Ablauf eines Abgleichs:
//  1. zentralen Stand lesen (verschlüsselt) und entschlüsseln
//  2. mit dem eigenen Stand und dem Stand des letzten Abgleichs zusammenführen (merge.js – nie still überschreiben)
//  3. Ergebnis nur dann zurückschreiben, wenn der zentrale Stand inzwischen unverändert ist (sha-Prüfung durch GitHub);
//     sonst von vorn beginnen – so kann keine Änderung eines anderen Geräts verloren gehen
//  4. Ergebnis lokal übernehmen; lokale Änderungen, die währenddessen entstanden sind, bleiben erhalten
// Rechnungsnummern werden ausschließlich in Schritt 2/3 vergeben → eindeutig, auch bei zwei Geräten.

import * as DB from './speicher.js';
import { ablage, AblageFehler } from './github.js';
import * as K from './krypto.js';
import { zusammenfuehren, gleich, loeschRegister, loeschAktiv } from './merge.js';
import { vorgemerkteFestschreiben, klon, uid } from './geschaeft.js';
import * as O from './original.js';

export const PFAD = 'derletal-daten.enc', SCHLUESSEL_PFAD = 'derletal-schluessel.json', DATEI_ORDNER = 'dateien';
const enc = new TextEncoder(), dec = new TextDecoder();

/* ---------- Status (für die Anzeige) ---------- */
const hoerer = new Set();
let zustand = { eingerichtet: false, zustand: 'aus', text: 'Nur auf diesem Gerät', letzter: null, fehler: null, ausstehend: 0, konflikte: 0, laeuft: false, geraet: '' };
export const status = {
  get: () => zustand,
  sub(f) { hoerer.add(f); return () => hoerer.delete(f); },
  set(t) { zustand = { ...zustand, ...t }; for (const f of hoerer) f(zustand); },
};

let konfig = null, key = null, gh = null;
export const aktiv = () => !!(konfig && key && gh);
export const konfiguration = () => konfig ? { owner: konfig.owner, repo: konfig.repo, geraet: konfig.geraet, api: konfig.api } : null;

export function geraetVorschlag() {
  const ua = navigator.userAgent || '';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Windows/.test(ua)) return 'Windows-PC';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Android/.test(ua)) return 'Android';
  return 'Gerät';
}

export async function laden() {
  konfig = await DB.lokal('sync') || null;
  key = await DB.lokal('syncSchluessel') || null;
  gh = konfig && key ? ablage(konfig) : null;
  const basis = await DB.lokal('syncBasis');
  status.set({ eingerichtet: aktiv(), geraet: konfig ? konfig.geraet : '', letzter: basis ? basis.zeit : null,
    zustand: aktiv() ? 'bereit' : 'aus', text: aktiv() ? 'Abgleich bereit' : 'Nur auf diesem Gerät', fehler: null });
  await zaehlen();
}

// Anzahl der lokal geänderten, noch nicht abgeglichenen Datensätze
async function zaehlen() {
  const kon = (await DB.konflikte()).length;
  if (!aktiv()) { status.set({ ausstehend: 0, konflikte: kon }); return 0; }
  const basis = ((await DB.lokal('syncBasis')) || {}).stand || {};
  const lok = await DB.stand();
  let n = 0;
  for (const s of [...DB.DATEN, 'meta']) {
    const a = lok[s] || {}, b = basis[s] || {};
    for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) if (!gleich(a[id], b[id])) n++;
  }
  status.set({ ausstehend: n, konflikte: kon });
  return n;
}

/* ---------- Ein Abgleich ---------- */
let laeuft = null, nochmal = false;
const veraltet = new Set();   // sha-Werte, die wir selbst bereits ersetzt haben (verzögerte Antworten erkennen)
const warte = ms => new Promise(r => setTimeout(r, ms));

async function fernLesen() {
  const f = await gh.lesen(PFAD);
  if (!f) return { sha: null, stand: {} };
  const doc = await K.entschluesseln(f.bytes, key);
  if (!doc || doc.format !== 'derletal-sync') throw new Error('Die zentrale Datei hat ein unbekanntes Format.');
  return { sha: f.sha, stand: doc.stand || {}, zeit: doc.zeit, geraet: doc.geraet };
}

async function lauf(opt = {}) {
  let letzterFehler = null;
  for (let versuch = 0; versuch < 7; versuch++) {
    if (versuch) await warte(400 * versuch + Math.random() * 600);
    let fern;
    try { fern = await fernLesen(); } catch (e) { throw e; }
    if (fern.sha && veraltet.has(fern.sha)) { letzterFehler = new AblageFehler('verzögert', 'konflikt'); continue; }
    const basisRec = (await DB.lokal('syncBasis')) || null;
    const basis = basisRec ? basisRec.stand : {};
    const lok = await DB.stand();
    const keineVormerkung = !Object.values(lok.rechnungen || {}).concat(Object.values(lok.angebote || {})).some(b => !b.nr && b.festschreibenAngefordert);
    if (!opt.op && keineVormerkung && basisRec && fern.sha === basisRec.sha && gleich(lok, basis)) return { unveraendert: true };

    const { stand: neu, konflikte } = zusammenfuehren(basis, lok, fern.stand);
    let ergebnis = null;
    if (opt.op) ergebnis = opt.op(neu);           // z. B. Nummer vergeben – auf dem zusammengeführten, zentralen Stand
    const vorgemerkt = vorgemerkteFestschreiben(neu);
    // Original-PDFs der in diesem Vorgang festgeschriebenen Belege: erst auf dem Gerät und in der zentralen Ablage sichern
    // (jeweils durch Zurücklesen geprüft), danach wird der Stand mit den Nummern geschrieben. Fehler → nichts festgeschrieben.
    await O.originaleSichern(neu, [lok, fern.stand], async d => { await O.lokalSichernGeprueft(d); await dateiHochladenGeprueft(d); });

    let neuSha = fern.sha;
    if (!fern.sha || !gleich(neu, fern.stand)) {
      const bytes = await K.verschluesseln({ format: 'derletal-sync', version: 1, geraet: konfig.geraet, zeit: new Date().toISOString(), stand: neu }, key);
      try { neuSha = await gh.schreiben(PFAD, bytes, fern.sha, 'Abgleich · ' + konfig.geraet); }
      catch (e) { if (e.art === 'konflikt') { letzterFehler = e; continue; } throw e; }
      if (fern.sha) veraltet.add(fern.sha);
    }
    const zeit = new Date().toISOString();
    const res = await DB.standUebernehmen(neu, lok, {
      art: 'abgleich',
      zusatz: async t => {
        t.objectStore('lokal').put({ sha: neuSha, stand: neu, zeit }, 'syncBasis');
        const ks = t.objectStore('konflikte');
        for (const k of gruppieren(konflikte, lok, fern)) ks.put(k);
      },
    });
    return { ergebnis, konflikte, vorgemerkt, uebersprungen: res.uebersprungen, geaendert: res.geaendert, gesendet: neuSha !== fern.sha };
  }
  throw letzterFehler || new Error('Abgleich nicht möglich');
}

// Konflikte je Datensatz zusammenfassen (mit vollständiger eigener Fassung, damit nichts verloren geht)
function gruppieren(liste, lok, fern) {
  const map = new Map();
  for (const k of liste) {
    const schl = k.store + '/' + k.id;
    if (!map.has(schl)) map.set(schl, { id: 'k' + uid(), store: k.store, satzId: k.id, zeit: new Date().toISOString(), geraet: konfig.geraet, fernGeraet: fern.geraet || '',
      lokal: klon((lok[k.store] || {})[k.id]), fern: klon((fern.stand[k.store] || {})[k.id]), felder: [], art: 'feld' });
    const g = map.get(schl);
    if (k.art && k.art !== 'feld') g.art = k.art;
    g.felder.push({ pfad: k.pfad, lokal: k.lokal, fern: k.fern });
  }
  return [...map.values()];
}

export function abgleichen(opt = {}) {
  if (!aktiv()) return Promise.resolve({ aus: true });
  if (laeuft) {
    if (opt.op) return laeuft.catch(() => {}).then(() => abgleichen(opt));   // Vorgänge nacheinander
    nochmal = true; return laeuft;
  }
  status.set({ laeuft: true, zustand: 'laeuft', text: 'Wird abgeglichen …' });
  laeuft = (async () => {
    try {
      const r = await lauf(opt);
      if (r.gesendet || r.geaendert || !dateienGeprueft) await dateienAbgleichen().catch(e => console.warn('Dokumente', e));
      status.set({ zustand: 'ok', text: 'Abgeglichen', letzter: new Date().toISOString(), fehler: null });
      return r;
    } catch (e) {
      const offline = e.art === 'offline' || (typeof navigator !== 'undefined' && navigator.onLine === false);
      status.set({ zustand: offline ? 'offline' : 'fehler', text: offline ? 'Offline – Änderungen werden später abgeglichen' : 'Abgleich fehlgeschlagen', fehler: offline ? null : (e.message || String(e)) });
      throw e;
    } finally {
      laeuft = null;
      status.set({ laeuft: false });
      await zaehlen().catch(() => {});
      if (nochmal) { nochmal = false; setTimeout(() => abgleichen().catch(() => {}), 50); }
    }
  })();
  return laeuft;
}

/* ---------- Dokumente (Original-PDFs, Scans) – einzeln verschlüsselt ---------- */
// Eine Datei verschlüsselt in die zentrale Ablage schreiben und durch Zurücklesen prüfen (für Original-PDFs beim Festschreiben)
async function dateiHochladenGeprueft(d) {
  const pfad = DATEI_ORDNER + '/' + d.id + '.enc';
  await gh.schreiben(pfad, await K.verschluesseln(d, key), null, 'Original-PDF · ' + konfig.geraet);
  const f = await gh.lesen(pfad);
  const z = f ? await K.entschluesseln(f.bytes, key) : null;
  if (!z || z.hash !== d.hash || z.base64 !== d.base64) throw new Error('Das Original-PDF konnte nicht sicher in der zentralen Ablage gespeichert werden. Es wurde nichts gespeichert.');
}
// Eine fehlende Datei aus der zentralen Ablage holen (und auf dem Gerät ablegen) → Datei oder null
export async function dateiHolen(id) {
  if (!aktiv()) return null;
  const f = await gh.lesen(DATEI_ORDNER + '/' + id + '.enc');
  if (!f) return null;
  const d = await K.entschluesseln(f.bytes, key);
  await DB.dateiSpeichern(d);
  return d;
}
let dateienGeprueft = false;
// Datei-IDs aus aktiven, endgültigen Einträgen des Löschregisters, die kein vorhandener Beleg mehr verwendet
async function verwaisteDateien() {
  const reg = loeschRegister(await DB.meta('geloescht'));
  const kandidaten = Object.values(reg).filter(e => e.endgueltig && loeschAktiv(e)).flatMap(e => e.dateien || []);
  if (!kandidaten.length) return new Set();
  const st = await DB.stand();
  const noch = new Set([...Object.values(st.rechnungen || {}), ...Object.values(st.angebote || {})]
    .flatMap(r => [r.dateiId, r.original && r.original.id, r.rekonstruktion && r.rekonstruktion.id,
      ...(r.vorFassungen || []).flatMap(v => [v.original && v.original.id, v.rekonstruktion && v.rekonstruktion.id])]).filter(Boolean));
  return new Set(kandidaten.filter(id => !noch.has(id)));
}
async function dateienAbgleichen() {
  const fern = new Set((await gh.ordner(DATEI_ORDNER)).filter(n => n.endsWith('.enc')).map(n => n.slice(0, -4)));
  const lokalIds = new Set(await DB.dateiIds());
  const verwaist = await verwaisteDateien();
  for (const id of lokalIds) {
    if (fern.has(id) || verwaist.has(id)) continue;   // PDFs endgültig gelöschter Belege nicht wieder hochladen
    const d = await DB.datei(id);
    try { await gh.schreiben(DATEI_ORDNER + '/' + id + '.enc', await K.verschluesseln(d, key), null, 'Dokument · ' + konfig.geraet); }
    catch (e) { if (e.art !== 'konflikt') throw e; }
  }
  const st = await DB.stand();
  const benoetigt = new Set([...Object.values(st.rechnungen || {}), ...Object.values(st.angebote || {})]
    .flatMap(r => [r.dateiId, r.original && r.original.id, r.rekonstruktion && r.rekonstruktion.id,
      ...(r.vorFassungen || []).flatMap(v => [v.original && v.original.id, v.rekonstruktion && v.rekonstruktion.id])]).filter(Boolean));   // v3.3: auch PDFs früherer Fassungen
  // v3.3: PDFs endgültig gelöschter Belege – auf diesem Gerät und in der zentralen Ablage entfernen. Nur Dateien, die im Löschregister
  // stehen UND von keinem vorhandenen Beleg (auch keiner früheren Fassung) mehr gebraucht werden; ein Fehler hier stört den Abgleich nicht.
  for (const id of verwaist) {
    if (benoetigt.has(id)) continue;
    try {
      if (lokalIds.has(id)) await DB.tx(['dateien'], 'readwrite', t => { t.objectStore('dateien').delete(id); });
      if (fern.has(id)) { const f = await gh.lesen(DATEI_ORDNER + '/' + id + '.enc'); if (f) await gh.entfernen(DATEI_ORDNER + '/' + id + '.enc', f.sha, 'Dokument gelöscht · ' + konfig.geraet); }
    } catch (e) { if (e.art === 'offline' || e.art === 'zugang') throw e; console.warn('PDF aufräumen', id, e); }
  }
  for (const id of benoetigt) {
    if (lokalIds.has(id) || !fern.has(id) || verwaist.has(id)) continue;
    const f = await gh.lesen(DATEI_ORDNER + '/' + id + '.enc');
    if (f) await DB.dateiSpeichern(await K.entschluesseln(f.bytes, key));
  }
  dateienGeprueft = true;
}

/* ---------- Vorgänge mit Nummernvergabe ----------
   Mit Abgleich: nur online, auf dem zentralen Stand (eindeutig). Ohne Abgleich: lokal in einem Schreibvorgang. */
export class OfflineFehler extends Error { constructor() { super('Keine Verbindung zur zentralen Ablage.'); this.name = 'OfflineFehler'; } }
// Vorgang nur auf dem Gerät (ohne Nummernvergabe, z. B. neue Fassung eines gespeicherten Belegs): Original-PDF zuerst lokal sichern,
// dann den Stand schreiben. Die zentrale Ablage erhält Stand und PDF beim nächsten Abgleich.
export async function vorgangLokal(op) {
  const lok = await DB.stand();
  const neu = klon(lok);
  const erg = op(neu);
  await O.originaleSichern(neu, [lok], O.lokalSichernGeprueft);
  const r = await DB.standUebernehmen(neu, lok, { art: 'vorgang' });
  if (r.uebersprungen.length) throw new Error('Die Daten wurden gleichzeitig geändert – bitte erneut versuchen.');
  return erg;
}
export async function vorgang(op) {
  if (!aktiv()) {
    const lok = await DB.stand();
    const neu = klon(lok);
    const erg = op(neu);
    await O.originaleSichern(neu, [lok], O.lokalSichernGeprueft);   // ohne Synchronisierung: Original zuerst auf dem Gerät sichern
    const r = await DB.standUebernehmen(neu, lok, { art: 'vorgang' });
    if (r.uebersprungen.length) throw new Error('Die Daten wurden gleichzeitig geändert – bitte erneut versuchen.');
    return erg;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new OfflineFehler();
  try { const r = await abgleichen({ op }); return r.ergebnis; }
  catch (e) { if (e.art === 'offline') throw new OfflineFehler(); throw e; }
}

/* ---------- Einrichtung ---------- */
async function zugangPruefen(z) {
  const g = ablage(z);
  const info = await g.pruefen();
  if (!info.privat) throw new Error('Das Repository ist öffentlich. Bitte ein PRIVATES Repository verwenden.');
  if (!info.schreiben) throw new Error('Der Zugangsschlüssel hat kein Schreibrecht für dieses Repository.');
  return g;
}
async function speichernKonfig(z, k) {
  await DB.setLokal('sync', { owner: z.owner.trim(), repo: z.repo.trim(), token: z.token.trim(), api: z.api || '', geraet: (z.geraet || geraetVorschlag()).trim() });
  await DB.setLokal('syncSchluessel', k);
  await laden();
}
// Zustand der Ablage: 'leer' (noch nicht eingerichtet) oder 'eingerichtet'
export async function ablageStatus(z) {
  const g = await zugangPruefen(z);
  const s = await g.lesen(SCHLUESSEL_PFAD);
  return { eingerichtet: !!s };
}
export async function einrichtenNeu(z, passwort) {
  if (!passwort || passwort.length < 10) throw new Error('Bitte ein Passwort mit mindestens 10 Zeichen wählen.');
  const g = await zugangPruefen(z);
  if (await g.lesen(SCHLUESSEL_PFAD)) throw new Error('In diesem Repository ist bereits eine Derletal-Ablage eingerichtet. Bitte „Mit bestehender Ablage verbinden“ wählen.');
  const { key: k, beschreibung } = await K.schluesselBeschreibung(passwort);
  await g.schreiben(SCHLUESSEL_PFAD, enc.encode(JSON.stringify(beschreibung, null, 1)), null, 'Derletal: zentrale Ablage eingerichtet');
  await DB.setLokal('syncBasis', undefined);
  await speichernKonfig(z, k);
  return abgleichen();
}
// Mit bestehender Ablage verbinden. modus 'zusammenfuehren' (Standard) oder 'ersetzen' (lokale Daten durch zentrale ersetzen)
export async function verbinden(z, passwort, modus) {
  const g = await zugangPruefen(z);
  const s = await g.lesen(SCHLUESSEL_PFAD);
  if (!s) throw new Error('In diesem Repository ist noch keine Derletal-Ablage eingerichtet.');
  const k = await K.schluesselPruefen(passwort, JSON.parse(dec.decode(s.bytes)));
  await DB.setLokal('syncBasis', undefined);
  await speichernKonfig(z, k);
  if (modus === 'ersetzen') {
    const fern = await fernLesen();
    await DB.allesErsetzen(fern.stand, { art: 'abgleich' });
    await DB.setLokal('syncBasis', { sha: fern.sha, stand: fern.stand, zeit: new Date().toISOString() });
  }
  return abgleichen();
}
export async function trennen() {
  await DB.setLokal('sync', undefined); await DB.setLokal('syncSchluessel', undefined); await DB.setLokal('syncBasis', undefined);
  await laden();
}
export async function zugangAendern(token) {
  const z = { ...konfig, token };
  await zugangPruefen(z);
  await DB.setLokal('sync', { ...konfig, token: token.trim() });
  await laden();
}
export async function passwortPruefen(passwort) {
  const s = await gh.lesen(SCHLUESSEL_PFAD);
  return K.schluesselPruefen(passwort, JSON.parse(dec.decode(s.bytes)));
}
export async function codeErzeugen(passwort) {
  await passwortPruefen(passwort);
  return K.einrichtungscode({ owner: konfig.owner, repo: konfig.repo, token: konfig.token, api: konfig.api || '' }, passwort);
}
export const codeLesen = (code, passwort) => K.einrichtungscodeLesen(code, passwort);

/* ---------- Versionsverlauf der zentralen Ablage (jede Änderung ist eine Version) ---------- */
export const verlauf = () => gh.verlauf(PFAD);
export async function versionLesen(sha) {
  const f = await gh.lesen(PFAD, sha);
  if (!f) throw new Error('Version nicht gefunden');
  const doc = await K.entschluesseln(f.bytes, key);
  return { stand: doc.stand || {}, zeit: doc.zeit, geraet: doc.geraet };
}
// Eine frühere Version wird zum aktuellen Stand (als neue Version, die frühere bleibt im Verlauf). Nummernregister bleibt vollständig.
export async function versionWiederherstellen(sha) {
  const alt = (await versionLesen(sha)).stand;
  return vorgang(st => {
    for (const s of DB.DATEN) {
      const jetzt = st[s] || {};
      st[s] = klon(alt[s] || {});
      // festgeschriebene Belege, die es in der früheren Version noch nicht gab, bleiben erhalten
      if (s === 'rechnungen' || s === 'angebote')
        for (const [id, b] of Object.entries(jetzt)) if (b && b.nr && !b.historisch && !st[s][id]) st[s][id] = klon(b);
    }
    st.meta = st.meta || {};
    const alteMeta = alt.meta || {};
    if (alteMeta.einstellungen) st.meta.einstellungen = klon(alteMeta.einstellungen);
    if (alteMeta.logo) st.meta.logo = klon(alteMeta.logo); else delete st.meta.logo;
    const reg = klon((st.meta.nummern && st.meta.nummern.wert) || { RE: {}, ANG: {} });
    const ar = (alteMeta.nummern && alteMeta.nummern.wert) || {};
    for (const art of ['RE', 'ANG']) reg[art] = Object.assign({}, ar[art] || {}, reg[art] || {});
    st.meta.nummern = { id: 'nummern', wert: reg };
    return true;
  });
}

/* ---------- Automatik ---------- */
let gestartet = false, timer = 0, ersteAenderung = 0, intervall = 0;
export function starten() {
  if (gestartet) return;
  gestartet = true;
  const bald = (ms) => {
    if (!aktiv()) return;
    clearTimeout(timer);
    const jetzt = Date.now();
    if (!ersteAenderung) ersteAenderung = jetzt;
    const warten = Math.min(ms, Math.max(0, ersteAenderung + 30000 - jetzt));
    timer = setTimeout(() => { ersteAenderung = 0; abgleichen().catch(() => {}); }, warten);
  };
  DB.beobachten(info => {
    if (info.quelle === 'abgleich') { zaehlen().catch(() => {}); return; }
    zaehlen().catch(() => {});
    bald(4000);
  });
  addEventListener('online', () => { if (aktiv()) abgleichen().catch(() => {}); });
  addEventListener('offline', () => { if (aktiv()) status.set({ zustand: 'offline', text: 'Offline – Änderungen werden später abgeglichen' }); });
  document.addEventListener('visibilitychange', () => {
    if (!aktiv()) return;
    if (document.hidden) { if (zustand.ausstehend) abgleichen().catch(() => {}); }
    else abgleichen().catch(() => {});
  });
  intervall = setInterval(() => { if (aktiv() && !document.hidden) abgleichen().catch(() => {}); }, 60000);
  if (aktiv()) setTimeout(() => abgleichen().catch(() => {}), 800);
}
