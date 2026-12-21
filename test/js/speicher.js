// Lokale Datenhaltung (IndexedDB „derletal“). Jede Änderung wird in einem eigenen, abgeschlossenen
// Schreibvorgang gespeichert (alles oder nichts, durability strict). Erst danach gilt sie als gespeichert.
// Die Datenbank der bisherigen App („belege“) wird hier NIE geöffnet oder verändert – siehe uebernahme.js.

import { papierkorbZusammen, loeschRegister, loeschSchluessel, endgueltigLoeschbar, loeschAktiv, loeschungGilt } from './merge.js';

export const NAME = 'derletal-test';
const VERSION = 1;
export const DATEN = ['kunden', 'leistungen', 'angebote', 'rechnungen', 'vertraege'];   // Geschäftsdaten (werden abgeglichen)
export const META_SYNC = ['einstellungen', 'logo', 'nummern', 'geloescht'];                          // abgeglichene Werte in „meta“
const ALLE = [...DATEN, 'meta', 'dateien', 'sicherungen', 'konflikte', 'lokal'];

let dbP = null;
const beobachter = new Set();
export const beobachten = f => { beobachter.add(f); return () => beobachter.delete(f); };
const melden = info => { for (const f of beobachter) { try { f(info); } catch (e) { console.warn(e); } } };

export function oeffnen() {
  if (dbP) return dbP;
  dbP = new Promise((res, rej) => {
    const r = indexedDB.open(NAME, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const s of [...DATEN, 'dateien', 'sicherungen', 'konflikte']) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      for (const s of ['meta', 'lokal']) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
    };
    r.onsuccess = () => { const db = r.result; db.onversionchange = () => { db.close(); dbP = null; }; res(db); };
    r.onerror = () => { dbP = null; rej(r.error); };
  });
  return dbP;
}

export function tx(stores, mode, fn) {
  return oeffnen().then(db => new Promise((res, rej) => {
    let t;
    try { t = mode === 'readwrite' ? db.transaction(stores, mode, { durability: 'strict' }) : db.transaction(stores, mode); }
    catch (e) { try { t = db.transaction(stores, mode); } catch (e2) { rej(e2); return; } }
    let out;
    let p;
    try { p = Promise.resolve(fn(t)); } catch (e) { p = Promise.reject(e); }
    p.then(v => { out = v; }, e => { try { t.abort(); } catch (x) { /* schon beendet */ } rej(e); });
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('Speichern abgebrochen'));
  }));
}
export const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

/* ---------- Schutz gespeicherter Belege ----------
   Ein Beleg mit Nummer darf nie durch einen Entwurf oder einen Beleg mit anderer Nummer ersetzt werden. Sein Inhalt ändert sich
   nur über eine neue Fassung (v3.3: „Bearbeiten“ → „Speichern“, b.fassung steigt, das alte Original-PDF bleibt in b.vorFassungen).
   Ohne neue Fassung sind nur Zahlungen, Status, Notiz, Papierkorb-Vermerke usw. änderbar. */
export const BELEG_ERLAUBT = new Set(['zahlungen', 'storniertDurch', 'status', 'geaendert', 'dateiId', 'dateiName', 'erinnerung', 'notizIntern', 'versendet', 'entfernt', 'wiederhergestellt', 'entferntGeraet', 'entferntStatus', 'rekonstruktion']);
const nrKey = nr => String(nr || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function pruefeBeleg(alt, neu, opt) {
  if (!alt || !alt.nr) return;
  if (opt && opt.nrFrei && nrKey(opt.nrFrei) === nrKey(alt.nr)) return;      // „Rechnung zurücknehmen“
  if (alt.historisch && neu && neu.historisch) return;                        // Korrektur importierter Rechnungen
  if (!neu || nrKey(neu.nr) !== nrKey(alt.nr)) throw new Error('Der gespeicherte Beleg ' + alt.nr + ' kann nicht durch einen anderen ersetzt werden');
  if ((neu.fassung || 1) > (alt.fassung || 1)) return;                         // neue Fassung (bearbeitet und neu gespeichert)
  for (const k of new Set([...Object.keys(alt), ...Object.keys(neu)])) {
    if (BELEG_ERLAUBT.has(k)) continue;
    if (JSON.stringify(alt[k]) !== JSON.stringify(neu[k])) throw new Error('Der gespeicherte Beleg ' + alt.nr + ' lässt sich nur über „Bearbeiten“ ändern (Feld „' + k + '“)');
  }
}
const istBeleg = s => s === 'rechnungen' || s === 'angebote';

/* ---------- Lesen ---------- */
export const alle = s => tx([s], 'readonly', t => req(t.objectStore(s).getAll()));
export const hole = (s, id) => tx([s], 'readonly', t => req(t.objectStore(s).get(id)));
export const meta = k => tx(['meta'], 'readonly', t => req(t.objectStore('meta').get(k)));
export const lokal = k => tx(['lokal'], 'readonly', t => req(t.objectStore('lokal').get(k)));
export const setLokal = (k, v) => tx(['lokal'], 'readwrite', t => { if (v === undefined) t.objectStore('lokal').delete(k); else t.objectStore('lokal').put(v, k); });

/* ---------- Schreiben ----------
   aenderungen: [{ s: store, obj } | { s, id, loeschen: true } | { meta: key, wert }]  – alles in EINEM Vorgang */
export async function schreiben(aenderungen, opt = {}) {
  const stores = new Set(['meta']);
  for (const a of aenderungen) if (a.s) stores.add(a.s);
  if (aenderungen.some(a => a.datei)) stores.add('dateien');
  await tx([...stores], 'readwrite', async t => {
    for (const a of aenderungen) {
      if (a.meta) { t.objectStore('meta').put(a.wert, a.meta); continue; }
      if (a.datei) { t.objectStore('dateien').put(a.datei); continue; }
      const st = t.objectStore(a.s);
      if (istBeleg(a.s) && !opt.ohneSchutz) {
        const alt = await req(st.get(a.loeschen ? a.id : a.obj.id));
        if (a.loeschen && opt.endgueltig) { if (alt && !endgueltigLoeschbar(alt)) throw new Error('Endgültig gelöscht werden nur Belege im Papierkorb.'); }
        else if (a.loeschen) { if (alt && alt.nr && !alt.historisch && !opt.nrFrei) throw new Error('Gespeicherte Belege werden zuerst in den Papierkorb verschoben.'); }
        else pruefeBeleg(alt, a.obj, opt);
      }
      if (a.loeschen) st.delete(a.id); else st.put(a.obj);
    }
    const m = t.objectStore('meta');
    const n = (await req(m.get('aenderungen'))) || 0;
    m.put(n + 1, 'aenderungen');
    const r = (await req(m.get('revision'))) || 0;
    m.put(r + 1, 'revision');
  });
  melden({ art: opt.art || 'speichern', aenderungen, quelle: opt.quelle || 'lokal' });
}
export const speichere = (s, obj, opt) => schreiben([{ s, obj }], opt);
export const loesche = (s, id, opt) => schreiben([{ s, id, loeschen: true }], opt);
export const setMeta = (k, wert, opt) => schreiben([{ meta: k, wert }], opt);
// Interne Werte (z. B. Zeitpunkt des letzten Exports) – zählen nicht als Datenänderung
export const setMetaIntern = (k, v) => tx(['meta'], 'readwrite', t => { t.objectStore('meta').put(v, k); });

/* ---------- Dateien (Original-PDFs, Scans) ---------- */
export const datei = id => tx(['dateien'], 'readonly', t => req(t.objectStore('dateien').get(id)));
export const dateiIds = () => tx(['dateien'], 'readonly', t => req(t.objectStore('dateien').getAllKeys()));
export const dateiInfos = () => alle('dateien').then(l => l.map(d => ({ id: d.id, name: d.name, hash: d.hash, groesse: d.groesse, originale: (d.originale || []).map(o => o.hash) })));
export const dateiSpeichern = d => tx(['dateien'], 'readwrite', t => { t.objectStore('dateien').put(d); });

/* ---------- Gesamtstand (für Abgleich, Sicherung, Export) ----------
   Form: { kunden: {id: rec}, …, meta: { einstellungen: {id, wert}, logo: {…}, nummern: {…} } } */
export async function stand() {
  const d = {};
  await tx([...DATEN, 'meta'], 'readonly', t => Promise.all([
    ...DATEN.map(s => req(t.objectStore(s).getAll()).then(l => { d[s] = Object.fromEntries(l.map(x => [x.id, x])); })),
    Promise.all(META_SYNC.map(k => req(t.objectStore('meta').get(k)).then(v => [k, v]))).then(l => {
      d.meta = {};
      for (const [k, v] of l) if (v !== undefined && v !== null) d.meta[k] = { id: k, wert: v };
    }),
  ]));
  return d;
}

// Übernimmt einen Gesamtstand. erwartet: Stand, auf dem die Berechnung beruht – Datensätze, die seitdem
// lokal geändert wurden, werden NICHT überschrieben (Rückgabe: Liste der übersprungenen Schlüssel).
// zusatz(t): weitere Schreibvorgänge im selben Vorgang (z. B. Abgleich-Basis).
export async function standUebernehmen(neu, erwartet, opt = {}) {
  const uebersprungen = [];
  let geaendert = 0;
  await tx([...DATEN, 'meta', 'lokal', 'konflikte'], 'readwrite', async t => {
    const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    for (const s of DATEN) {
      const st = t.objectStore(s);
      const ids = new Set([...Object.keys(neu[s] || {}), ...Object.keys((erwartet && erwartet[s]) || {})]);
      for (const id of ids) {
        const soll = (neu[s] || {})[id];
        const vorher = erwartet ? (erwartet[s] || {})[id] : undefined;
        if (erwartet && gleich(soll, vorher)) continue;
        const jetzt = await req(st.get(id));
        if (erwartet && !gleich(jetzt, vorher)) { uebersprungen.push(s + '/' + id); continue; }
        if (soll === undefined) st.delete(id); else st.put(soll);
        geaendert++;
      }
    }
    const m = t.objectStore('meta');
    for (const k of META_SYNC) {
      const soll = ((neu.meta || {})[k] || {}).wert;
      const vorher = erwartet ? (((erwartet.meta || {})[k]) || {}).wert : undefined;
      if (erwartet && gleich(soll, vorher)) continue;
      const jetzt = await req(m.get(k));
      if (erwartet && !gleich(jetzt === null ? undefined : jetzt, vorher)) { uebersprungen.push('meta/' + k); continue; }
      if (soll === undefined) m.delete(k); else m.put(soll, k);
      geaendert++;
    }
    if (geaendert) { const r = (await req(m.get('revision'))) || 0; m.put(r + 1, 'revision'); }
    if (opt.zusatz) await opt.zusatz(t);
  });
  if (geaendert) melden({ art: opt.art || 'abgleich', quelle: 'abgleich' });
  return { uebersprungen, geaendert };
}

/* ---------- Konflikte (aus dem Abgleich) ---------- */
export const konflikte = () => alle('konflikte');
export const konfliktLoeschen = id => tx(['konflikte'], 'readwrite', t => { t.objectStore('konflikte').delete(id); }).then(() => melden({ art: 'konflikt' }));

/* ---------- Automatische Sicherungspunkte ---------- */
export const sicherungen = () => alle('sicherungen');
export const sicherungHinzufuegen = (rec, loeschen) => tx(['sicherungen'], 'readwrite', t => {
  const st = t.objectStore('sicherungen');
  st.put(rec);
  for (const id of (loeschen || [])) st.delete(id);
});

// Ersetzt alle Geschäftsdaten durch einen Stand (Wiederherstellung). Das Nummernregister (Protokoll) wird zusammengeführt.
// Gespeicherte Belege, die im Stand fehlen, bleiben erhalten (außer beim Ersetzen durch den zentralen Stand).
// Papierkorb-Markierungen des aktuellen Stands bleiben dabei erhalten (je Zeitstempel der jüngste Wert): ein älterer Stand holt
// gelöschte Angebote nicht unbemerkt zurück – dafür gibt es den Papierkorb und die Einzelwiederherstellung.
export async function allesErsetzen(d, opt = {}) {
  await tx([...DATEN, 'meta', 'dateien'], 'readwrite', async t => {
    // Endgültige Löschungen überstehen jede Wiederherstellung: aktuelles Register ∪ Register des Stands
    const tot = loeschRegister(await req(t.objectStore('meta').get('geloescht')), ((d.meta || {}).geloescht || {}).wert);
    for (const s of DATEN) {
      const st = t.objectStore(s);
      const jetzt = s === 'angebote' || s === 'rechnungen' ? new Map((await req(st.getAll())).map(o => [o.id, o])) : null;
      st.clear();
      for (const o of Object.values(d[s] || {})) {
        const e = tot[loeschSchluessel(s, o.id)];
        if (loeschAktiv(e)) {
          if (loeschungGilt(e, null, [o, jetzt && jetzt.get(o.id)])) continue;
          tot[loeschSchluessel(s, o.id)] = Object.assign({}, e, { aufgehoben: new Date().toISOString() });
        }
        if (jetzt && jetzt.has(o.id)) { const x = Object.assign({}, o); papierkorbZusammen(x, [jetzt.get(o.id), o], []); st.put(x); }
        else st.put(o);
      }
      // v3.4: Gespeicherte Belege, die im eingespielten Stand fehlen (neuer als das Backup), bleiben erhalten – sonst würden
      // ihre Nummern frei und könnten ein zweites Mal vergeben werden. Entfernen nur bewusst über den Papierkorb.
      if (jetzt && opt.art !== 'abgleich') for (const [id, o] of jetzt) {
        if (!o || !o.nr || (d[s] || {})[id] || loeschAktiv(tot[loeschSchluessel(s, id)])) continue;
        st.put(o);
      }
    }
    for (const x of (opt.dateien || [])) t.objectStore('dateien').put(x);
    const m = t.objectStore('meta');
    const dm = d.meta || {};
    if (dm.einstellungen) m.put(dm.einstellungen.wert, 'einstellungen');
    m.put(dm.logo ? dm.logo.wert : null, 'logo');
    if (Object.keys(tot).length) m.put(tot, 'geloescht');
    const reg = (await req(m.get('nummern'))) || { RE: {}, ANG: {} };
    const neu = (dm.nummern && dm.nummern.wert) || {};
    for (const art of ['RE', 'ANG']) reg[art] = Object.assign({}, reg[art] || {}, neu[art] || {});
    for (const r of Object.values(d.rechnungen || {})) if (r.nr) reg.RE[nrKey(r.nr)] = r.nr;
    for (const a of Object.values(d.angebote || {})) if (a.nr) reg.ANG[nrKey(a.nr)] = a.nr;
    m.put(reg, 'nummern');
    const r = (await req(m.get('revision'))) || 0; m.put(r + 1, 'revision');
    m.put(((await req(m.get('aenderungen'))) || 0) + 1, 'aenderungen');
  });
  melden({ art: opt.art || 'wiederherstellung', quelle: 'lokal' });
}
