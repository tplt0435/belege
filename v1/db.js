/* Lokale Datenhaltung im Browser (IndexedDB). Keine Übertragung an Server.
   LIVE-DATENSPEICHER: Jede Änderung wird sofort in einem eigenen, abgeschlossenen Schreibvorgang gespeichert
   (alles oder nichts). Erst wenn der Vorgang abgeschlossen ist, gilt die Änderung als gespeichert.
   Zusätzlich (getrennt davon): automatische Sicherungspunkte im Speicher „sicherungen“ – siehe app.js. */
(function (root) {
  'use strict';
  const NAME = 'belege', VERSION = 3;   // v2: Speicher „dateien“ (Original-Dokumente) · v3: Speicher „sicherungen“ (automatische Sicherungspunkte)
  const STORES = ['kunden', 'leistungen', 'angebote', 'rechnungen'];
  const BELEG = { rechnungen: 'RE', angebote: 'ANG' };
  let dbP = null;
  const beobachter = [];   // werden NACH jedem erfolgreich abgeschlossenen Schreibvorgang informiert
  const melden = info => { for (const f of beobachter) { try { f(info); } catch (e) { /* ignorieren */ } } };
  function open() {
    if (dbP) return dbP;
    dbP = new Promise((res, rej) => {
      const r = indexedDB.open(NAME, VERSION);
      r.onupgradeneeded = () => {
        const db = r.result;
        // Nur ergänzen – vorhandene Speicher und Daten bleiben unverändert
        for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
        if (!db.objectStoreNames.contains('dateien')) db.createObjectStore('dateien', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('sicherungen')) db.createObjectStore('sicherungen', { keyPath: 'id' });
      };
      r.onsuccess = () => {
        const db = r.result;
        // Andere geöffnete Fenster mit älterer Version blockieren kein Update: Verbindung schließen, Seite lädt neu
        db.onversionchange = () => { db.close(); dbP = null; };
        res(db);
      };
      r.onerror = () => { dbP = null; rej(r.error); };
      r.onblocked = () => { /* wartet, bis andere Fenster geschlossen sind */ };
    });
    return dbP;
  }
  function tx(stores, mode, fn) {
    return open().then(db => new Promise((res, rej) => {
      let t;
      try { t = mode === 'readwrite' ? db.transaction(stores, mode, { durability: 'strict' }) : db.transaction(stores, mode); }
      catch (e) { try { t = db.transaction(stores, mode); } catch (e2) { rej(e2); return; } }
      let out, p;
      try { p = Promise.resolve(fn(t)); } catch (e) { p = Promise.reject(e); }
      p.then(v => { out = v; }, e => { try { t.abort(); } catch (x) { /* schon beendet */ } rej(e); });
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error('Speichern abgebrochen'));
    }));
  }
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const nrSchluessel = nr => String(nr || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  // Änderungszähler (seit letztem Backup) und Revision (für die Erkennung veralteter Datenstände) im selben Vorgang erhöhen
  function zaehlen(t) {
    const m = t.objectStore('meta');
    return Promise.all([req(m.get('aenderungen')), req(m.get('revision'))]).then(([n, r]) => {
      m.put((n || 0) + 1, 'aenderungen');
      m.put((r || 0) + 1, 'revision');
      return (r || 0) + 1;
    });
  }
  // Register aller jemals vergebenen Beleg-Nummern: verhindert, dass nach einer Wiederherstellung eine bereits
  // vergebene Nummer erneut vergeben wird. Wird im selben Vorgang wie der Beleg gespeichert.
  function registrieren(t, store, obj, frei) {
    const art = BELEG[store];
    if (!art || (!(obj && obj.nr) && !frei)) return Promise.resolve();
    const m = t.objectStore('meta');
    return req(m.get('nummern')).then(reg => {
      reg = reg || { RE: [], ANG: [] };
      reg[art] = reg[art] || [];
      if (obj && obj.nr && !reg[art].some(x => nrSchluessel(x) === nrSchluessel(obj.nr))) reg[art].push(obj.nr);
      if (frei) reg[art] = reg[art].filter(x => nrSchluessel(x) !== nrSchluessel(frei));
      m.put(reg, 'nummern');
    });
  }

  // Schutz festgeschriebener Belege: Ein Beleg mit vergebener Nummer darf nie durch einen Entwurf (ohne Nummer)
  // oder einen Beleg mit anderer Nummer ersetzt werden. Ausnahmen: „Rechnung zurücknehmen“ (opt.nrFrei = bisherige
  // Nummer) und die Korrektur importierter historischer Rechnungen.
  function schuetzen(t, s, obj, opt) {
    if (!BELEG[s] || !obj || !obj.id) return Promise.resolve();
    return req(t.objectStore(s).get(obj.id)).then(alt => {
      if (!alt || !alt.nr) return;
      if (obj.nr && nrSchluessel(obj.nr) === nrSchluessel(alt.nr)) return;
      if (opt && opt.nrFrei && nrSchluessel(opt.nrFrei) === nrSchluessel(alt.nr)) return;
      if (alt.historisch && obj.historisch) return;
      throw new Error('Der festgeschriebene Beleg ' + alt.nr + ' kann nicht überschrieben werden');
    });
  }

  const DB = {
    STORES,
    beobachten: f => beobachter.push(f),
    alle: s => tx([s], 'readonly', t => req(t.objectStore(s).getAll())),
    hole: (s, id) => tx([s], 'readonly', t => req(t.objectStore(s).get(id))),
    // opt.nrFrei: Nummer, die im selben Vorgang wieder freigegeben wird (Rechnung zurücknehmen)
    speichere: (s, obj, opt) => tx([s, 'meta'], 'readwrite', t => schuetzen(t, s, obj, opt).then(() => {
      t.objectStore(s).put(obj);
      return Promise.all([zaehlen(t), registrieren(t, s, obj, opt && opt.nrFrei)]);
    })).then(() => melden({ art: 'speichern', store: s, obj })),
    // Mehrere Datensätze eines Speichers in EINEM Vorgang (z. B. Storno: Stornorechnung + Original)
    speichereMehrere: (s, objs) => tx([s, 'meta'], 'readwrite', t => Promise.all(objs.map(o => schuetzen(t, s, o))).then(() => {
      for (const o of objs) t.objectStore(s).put(o);
      return Promise.all([zaehlen(t)].concat(objs.map(o => registrieren(t, s, o)))).then(() => {});
    })).then(() => { for (const o of objs) melden({ art: 'speichern', store: s, obj: o }); }),
    loesche: (s, id) => tx([s, 'meta'], 'readwrite', t => { t.objectStore(s).delete(id); return zaehlen(t); })
      .then(() => melden({ art: 'loeschen', store: s, id })),
    // Rechnung und zugehörige Originaldatei in EINEM Vorgang speichern (alles oder nichts)
    speichereMitDatei: (s, obj, datei) => tx([s, 'dateien', 'meta'], 'readwrite', t => schuetzen(t, s, obj).then(() => {
      if (datei) t.objectStore('dateien').put(datei);
      t.objectStore(s).put(obj);
      return Promise.all([zaehlen(t), registrieren(t, s, obj)]);
    })).then(() => melden({ art: 'speichern', store: s, obj, datei: !!datei })),
    // Die Originaldatei wird nur gelöscht, wenn kein automatischer Sicherungspunkt sie noch benötigt
    loescheMitDatei: (s, id, dateiId) => tx([s, 'dateien', 'sicherungen', 'meta'], 'readwrite', t => {
      t.objectStore(s).delete(id);
      const p = [zaehlen(t)];
      if (dateiId) p.push(req(t.objectStore('sicherungen').getAll()).then(l => {
        if (!l.some(x => (x.dateiIds || []).includes(dateiId))) t.objectStore('dateien').delete(dateiId);
      }));
      return Promise.all(p);
    }).then(() => melden({ art: 'loeschen', store: s, id })),
    datei: id => tx(['dateien'], 'readonly', t => req(t.objectStore('dateien').get(id))),
    dateiInfos: () => tx(['dateien'], 'readonly', t => req(t.objectStore('dateien').getAll())).then(l => l.map(d => ({ id: d.id, name: d.name, hash: d.hash, groesse: d.groesse, originale: (d.originale || []).map(o => o.hash) }))),
    meta: k => tx(['meta'], 'readonly', t => req(t.objectStore('meta').get(k))),
    // Geschäftsdaten in „meta“ (Einstellungen, Logo) zählen als Änderung; interne Werte (Backup-Zeitpunkt usw.) nicht
    setMeta: (k, v) => {
      const daten = k === 'einstellungen' || k === 'logo';
      return tx(['meta'], 'readwrite', t => { t.objectStore('meta').put(v, k); if (daten) return zaehlen(t); })
        .then(() => { if (daten) melden({ art: 'meta', key: k }); });
    },
    // ---------- Vollständiges Backup (Export/Import) inkl. Original-Dokumente
    exportieren: async () => {
      const d = { format: 'belege-backup', art: 'vollbackup', version: 3, erstellt: new Date().toISOString() };
      for (const s of STORES) d[s] = await DB.alle(s);
      d.dateien = await tx(['dateien'], 'readonly', t => req(t.objectStore('dateien').getAll()));
      d.einstellungen = await DB.meta('einstellungen');
      d.logo = await DB.meta('logo') || null;
      d.nummern = await DB.meta('nummern') || null;
      return d;
    },
    // Ersetzt alle Geschäftsdaten. Das Nummernregister wird ZUSAMMENGEFÜHRT (nie verkleinert),
    // automatische Sicherungspunkte und vorhandene Dokumente bleiben erhalten.
    importieren: d => tx(STORES.concat('meta', 'dateien'), 'readwrite', t => {
      const df = t.objectStore('dateien');
      for (const o of (d.dateien || [])) df.put(o);
      for (const s of STORES) {
        const st = t.objectStore(s);
        st.clear();
        for (const o of (d[s] || [])) st.put(o);
      }
      const m = t.objectStore('meta');
      m.put(d.einstellungen, 'einstellungen');
      m.put(d.logo || null, 'logo');
      m.put(0, 'aenderungen');
      return req(m.get('nummern')).then(reg => {
        reg = reg || { RE: [], ANG: [] };
        const dazu = (art, l) => { reg[art] = reg[art] || []; for (const nr of l) if (nr && !reg[art].some(x => nrSchluessel(x) === nrSchluessel(nr))) reg[art].push(nr); };
        if (d.nummern) { dazu('RE', d.nummern.RE || []); dazu('ANG', d.nummern.ANG || []); }
        dazu('RE', (d.rechnungen || []).map(r => r.nr)); dazu('ANG', (d.angebote || []).map(a => a.nr));
        m.put(reg, 'nummern');
        return req(m.get('revision')).then(r => m.put((r || 0) + 1, 'revision'));
      });
    }).then(() => melden({ art: 'import' })),
    // ---------- Automatische Sicherungspunkte (nur auf diesem Gerät, getrennt vom Live-Datenspeicher)
    // Inhalt: alle Geschäftsdaten; Original-Dokumente werden NICHT kopiert, sondern nur referenziert (Speicherplatz).
    sicherungsDaten: async () => {
      const d = {};
      await tx(STORES.concat('meta', 'dateien'), 'readonly', t => Promise.all(STORES.map(s => req(t.objectStore(s).getAll()).then(l => { d[s] = l; }))
        .concat(req(t.objectStore('meta').get('einstellungen')).then(v => { d.einstellungen = v || null; }))
        .concat(req(t.objectStore('meta').get('logo')).then(v => { d.logo = v || null; }))
        .concat(req(t.objectStore('meta').get('nummern')).then(v => { d.nummern = v || null; }))
        .concat(req(t.objectStore('dateien').getAllKeys()).then(v => { d.dateiIds = v; }))));
      return d;
    },
    sicherungen: () => tx(['sicherungen'], 'readonly', t => req(t.objectStore('sicherungen').getAll())),
    sicherungHinzufuegen: (rec, loeschen) => tx(['sicherungen'], 'readwrite', t => {
      const st = t.objectStore('sicherungen');
      st.put(rec);
      for (const id of (loeschen || [])) st.delete(id);
    }),
    // Stellt einen Sicherungspunkt wieder her (alles oder nichts). Das Nummernregister bleibt erhalten und wird ergänzt.
    sicherungWiederherstellen: rec => tx(STORES.concat('meta'), 'readwrite', t => {
      const d = rec.daten;
      for (const s of STORES) { const st = t.objectStore(s); st.clear(); for (const o of (d[s] || [])) st.put(o); }
      const m = t.objectStore('meta');
      m.put(d.einstellungen, 'einstellungen');
      m.put(d.logo || null, 'logo');
      return Promise.all([zaehlen(t), req(m.get('nummern')).then(reg => {
        reg = reg || { RE: [], ANG: [] };
        for (const art of ['RE', 'ANG']) {
          reg[art] = reg[art] || [];
          const l = ((d.nummern || {})[art] || []).concat((d[art === 'RE' ? 'rechnungen' : 'angebote'] || []).map(x => x.nr));
          for (const nr of l) if (nr && !reg[art].some(x => nrSchluessel(x) === nrSchluessel(nr))) reg[art].push(nr);
        }
        m.put(reg, 'nummern');
      })]);
    }).then(() => melden({ art: 'wiederherstellung' })),
    // Dokumente löschen, die weder von den Live-Daten noch von einem Sicherungspunkt benötigt werden
    dateienAufraeumen: () => tx(['rechnungen', 'dateien', 'sicherungen'], 'readwrite', t => Promise.all([
      req(t.objectStore('rechnungen').getAll()), req(t.objectStore('sicherungen').getAll()), req(t.objectStore('dateien').getAllKeys())
    ]).then(([re, si, keys]) => {
      const benutzt = new Set(re.map(r => r.dateiId).filter(Boolean));
      for (const s of si) for (const id of (s.dateiIds || [])) benutzt.add(id);
      let n = 0;
      for (const k of keys) if (!benutzt.has(k)) { t.objectStore('dateien').delete(k); n++; }
      return n;
    }))
  };
  root.DB = DB;
})(self);
