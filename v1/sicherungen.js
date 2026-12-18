/* Automatische Sicherungspunkte – NUR auf diesem Gerät, zusätzlich zum Live-Datenspeicher.
   - Entstehen automatisch nach jeder erfolgreich gespeicherten Datenänderung (nie bei fehlgeschlagenen/abgebrochenen
     Vorgängen, denn die Datenbank meldet Änderungen erst nach abgeschlossenem Schreibvorgang).
   - Mehrere Änderungen kurz hintereinander ergeben einen Sicherungspunkt; Tippen in einem Entwurf höchstens
     ein Sicherungspunkt pro Minute. Unveränderter Datenstand (gleiche Prüfsumme) → kein neuer Sicherungspunkt.
   - Aufbewahrung: die letzten 30 Sicherungspunkte + je Tag der jeweils letzte für 14 Tage. Ältere werden gelöscht.
   - Original-Dokumente werden nicht kopiert, sondern referenziert (sie bleiben erhalten, solange ein Sicherungspunkt sie braucht).
   - Kein Schutz bei Verlust/Zurücksetzen des iPhones oder Löschen der App → dafür das exportierte Backup. */
(function (root) {
  'use strict';
  const MAX_NEUESTE = 30, TAGE = 14, VERZOEGERUNG = 1500, ENTWURF_ABSTAND = 60000;
  let timer = 0, faellig = 0, anlaesse = [], nurEntwurf = true, letzteZeit = 0, laeuft = Promise.resolve(), beschreiben = null, ausgesetzt = 0;
  const beobachter = [];

  function pruefsumme(str) {   // FNV-1a (64 Bit über zwei 32-Bit-Hälften) + Länge
    let h1 = 0x811c9dc5, h2 = 0x01000193 ^ str.length;
    for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519); }
    return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0') + '-' + str.length;
  }
  const tag = iso => iso.slice(0, 10);

  // Welche Sicherungspunkte gelöscht werden (Liste neueste zuerst)
  function aufbewahrung(liste, jetzt) {
    const behalten = new Set(liste.slice(0, MAX_NEUESTE).map(x => x.id));
    const grenze = new Date((jetzt || Date.now()) - TAGE * 86400000).toISOString();
    const tage = new Set();
    for (const s of liste) {
      const t = tag(s.erstellt);
      if (s.erstellt >= grenze && !tage.has(t)) { tage.add(t); behalten.add(s.id); }
    }
    return liste.filter(x => !behalten.has(x.id)).map(x => x.id);
  }

  async function erstellen(anlass, erzwingen) {
    const d = await DB.sicherungsDaten();
    const referenziert = new Set((d.rechnungen || []).map(r => r.dateiId).filter(Boolean));
    const daten = { kunden: d.kunden, leistungen: d.leistungen, angebote: d.angebote, rechnungen: d.rechnungen, einstellungen: d.einstellungen, logo: d.logo, nummern: d.nummern };
    if (!daten.einstellungen && !(d.kunden.length + d.rechnungen.length + d.angebote.length)) return null;   // noch keine Daten
    const json = JSON.stringify(daten);
    const ps = pruefsumme(json);
    const liste = (await DB.sicherungen()).sort((a, b) => b.erstellt.localeCompare(a.erstellt));
    if (liste[0] && liste[0].pruefsumme === ps && !erzwingen) return null;   // Datenstand unverändert
    const jetzt = new Date();
    const rec = {
      id: 's' + jetzt.getTime().toString(36) + Math.random().toString(36).slice(2, 6), erstellt: jetzt.toISOString(), anlass: anlass || 'Änderung',
      pruefsumme: ps, groesse: json.length,
      anzahl: { kunden: d.kunden.length, leistungen: d.leistungen.length, angebote: d.angebote.filter(a => a.nr).length, rechnungen: d.rechnungen.filter(r => r.nr).length,
        entwuerfe: d.angebote.filter(a => !a.nr).length + d.rechnungen.filter(r => !r.nr).length, dokumente: referenziert.size },
      dateiIds: [...referenziert], daten
    };
    const loeschen = aufbewahrung([rec].concat(liste), jetzt.getTime());
    await DB.sicherungHinzufuegen(rec, loeschen);
    if (loeschen.length) await DB.dateienAufraeumen().catch(() => 0);
    letzteZeit = jetzt.getTime();
    for (const f of beobachter) { try { f(rec); } catch (e) { /* ignorieren */ } }
    return rec;
  }

  function ausfuehren() {
    clearTimeout(timer); timer = 0; faellig = 0;
    if (!anlaesse.length) return laeuft;
    const texte = [...new Set(anlaesse)];
    anlaesse = []; nurEntwurf = true;
    const anlass = texte.slice(0, 3).join(' · ') + (texte.length > 3 ? ' · +' + (texte.length - 3) + ' weitere' : '');
    laeuft = laeuft.then(() => erstellen(anlass)).catch(e => { if (root.console) console.warn('Sicherungspunkt fehlgeschlagen', e); return null; });
    return laeuft;
  }
  function vormerken(info) {
    if (ausgesetzt) return;
    const entwurf = (info.store === 'rechnungen' || info.store === 'angebote') && info.art === 'speichern' && info.obj && !info.obj.nr;
    anlaesse.push(beschreiben ? beschreiben(info) : 'Änderung');
    if (!entwurf) nurEntwurf = false;
    const warten = nurEntwurf ? Math.max(VERZOEGERUNG, ENTWURF_ABSTAND - (Date.now() - letzteZeit)) : VERZOEGERUNG;
    const ziel = Date.now() + warten;
    if (timer && faellig && faellig <= ziel && !nurEntwurf) return;
    clearTimeout(timer);
    faellig = ziel;
    timer = setTimeout(ausfuehren, warten);
  }

  const Sicherungen = {
    MAX_NEUESTE, TAGE, aufbewahrung, pruefsumme,
    start(beschreibenFn) {
      beschreiben = beschreibenFn;
      DB.beobachten(vormerken);
      // Beim Wechsel in eine andere App oder Schließen: ausstehenden Sicherungspunkt sofort anlegen
      document.addEventListener('visibilitychange', () => { if (document.hidden && anlaesse.length) ausfuehren(); });
      window.addEventListener('pagehide', () => { if (anlaesse.length) ausfuehren(); });
    },
    beobachten: f => beobachter.push(f),
    ausstehend: () => anlaesse.length > 0,
    jetzt: () => ausfuehren(),
    erstellen: (anlass, erzwingen) => { laeuft = laeuft.then(() => erstellen(anlass, erzwingen)); return laeuft; },
    liste: async () => (await DB.sicherungen()).sort((a, b) => b.erstellt.localeCompare(a.erstellt)),
    // Wiederherstellen: vorher den aktuellen Stand sichern (falls er noch nicht gesichert ist)
    async wiederherstellen(id) {
      await ausfuehren();
      const rec = (await DB.sicherungen()).find(x => x.id === id);
      if (!rec) throw new Error('Sicherungspunkt nicht gefunden');
      await erstellen('Stand vor der Wiederherstellung', true);   // immer eigener, klar benannter Eintrag zum Rückgängigmachen
      ausgesetzt++;
      try { await DB.sicherungWiederherstellen(rec); } finally { ausgesetzt--; }
      await erstellen('Wiederhergestellt: Stand vom ' + new Date(rec.erstellt).toLocaleString('de-DE'));
      return rec;
    },
    // Für Export/Import des vollständigen Backups: Sicherungspunkte für die Dauer aussetzen
    aussetzen: () => { ausgesetzt++; }, fortsetzen: () => { ausgesetzt = Math.max(0, ausgesetzt - 1); }
  };
  root.Sicherungen = Sicherungen;
  if (typeof module !== 'undefined') module.exports = Sicherungen;
})(typeof self !== 'undefined' ? self : this);
