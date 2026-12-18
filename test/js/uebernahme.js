// Übernahme der Daten aus der bisherigen App (IndexedDB „belege“, gleiche Adresse).
// Die alte Datenbank wird nur LESEND geöffnet und nie verändert; sie bleibt als Rückfall vollständig erhalten.
import * as DB from './speicher.js';
import { standAusAlt, anzahl, exportBestaetigt, jetztSichern } from './sicherung.js';

const ALT = 'derletal-test-ohne-altdaten';
const STORES = ['kunden', 'leistungen', 'angebote', 'rechnungen'];

async function existiert() {
  if (indexedDB.databases) {
    try { return (await indexedDB.databases()).some(d => d.name === ALT); } catch (e) { /* unbekannt */ }
  }
  return null;
}

// Liest die alte Datenbank vollständig (ohne sie anzulegen, falls sie fehlt). Ergebnis im Backup-Format der alten App oder null.
export async function altLesen() {
  const da = await existiert();
  if (da === false) return null;
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open(ALT);
    let neu = false;
    r.onupgradeneeded = () => { neu = true; r.transaction.abort(); };   // gab es nicht → nichts anlegen
    r.onsuccess = () => res(r.result);
    r.onerror = () => (neu ? res(null) : rej(r.error));
    r.onblocked = () => rej(new Error('Die bisherige App ist noch in einem anderen Fenster geöffnet. Bitte dort schließen.'));
  });
  if (!db) return null;
  try {
    const namen = [...db.objectStoreNames];
    if (!STORES.every(s => namen.includes(s))) return null;
    const lesen = (s, fn) => new Promise((res, rej) => {
      const t = db.transaction([s], 'readonly');
      const r = fn(t.objectStore(s));
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    const d = { format: 'belege-backup', art: 'vollbackup', version: 3, erstellt: new Date().toISOString(), quelleApp: 'bisherige App' };
    for (const s of STORES) d[s] = await lesen(s, st => st.getAll());
    d.dateien = namen.includes('dateien') ? await lesen('dateien', st => st.getAll()) : [];
    d.einstellungen = namen.includes('meta') ? await lesen('meta', st => st.get('einstellungen')) : null;
    d.logo = namen.includes('meta') ? (await lesen('meta', st => st.get('logo'))) || null : null;
    d.nummern = namen.includes('meta') ? (await lesen('meta', st => st.get('nummern'))) || null : null;
    if (!d.einstellungen && !d.kunden.length && !d.rechnungen.length && !d.angebote.length) return null;
    return d;
  } finally { db.close(); }
}

export function altZusammenfassung(d) {
  return { kunden: d.kunden.length, leistungen: d.leistungen.length, rechnungen: d.rechnungen.filter(r => r.nr).length, angebote: d.angebote.filter(a => a.nr).length,
    entwuerfe: d.rechnungen.filter(r => !r.nr).length + d.angebote.filter(a => !a.nr).length, dokumente: (d.dateien || []).length,
    zahlungen: d.rechnungen.reduce((s, r) => s + (r.zahlungen || []).length, 0) };
}

// Übernimmt in die neue Datenbank. Nur erlaubt, wenn die neue App noch keine Geschäftsdaten hat (nichts wird überschrieben).
export async function uebernehmen(d) {
  const jetzt = await DB.stand();
  const a = anzahl(jetzt);
  if (a.kunden + a.rechnungen + a.angebote + a.entwuerfe > 0) throw new Error('In der neuen App sind bereits Daten vorhanden. Die Übernahme ist nur in eine leere App möglich.');
  const { stand, dateien } = standAusAlt(d);
  await DB.allesErsetzen(stand, { dateien, art: 'import' });
  // Kontrolle: alles angekommen?
  const neu = await DB.stand();
  const fehlt = [];
  for (const s of STORES) for (const x of (d[s] || [])) if (!neu[s][x.id]) fehlt.push(s + ' ' + (x.nr || x.name || x.id));
  if (fehlt.length) throw new Error('Kontrolle fehlgeschlagen, nicht übernommen: ' + fehlt.slice(0, 5).join(', '));
  await DB.setMetaIntern('uebernahme', { zeit: new Date().toISOString(), anzahl: altZusammenfassung(d) });
  await jetztSichern('Übernahme aus der bisherigen App');
  return altZusammenfassung(d);
}
export const backupBestaetigt = exportBestaetigt;
