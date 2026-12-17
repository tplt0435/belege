/* Lokale Datenhaltung im Browser (IndexedDB). Keine Übertragung an Server. */
(function (root) {
  'use strict';
  const NAME = 'belege', VERSION = 1;
  const STORES = ['kunden', 'leistungen', 'angebote', 'rechnungen'];
  let dbP = null;
  function open() {
    if (dbP) return dbP;
    dbP = new Promise((res, rej) => {
      const r = indexedDB.open(NAME, VERSION);
      r.onupgradeneeded = () => {
        const db = r.result;
        for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbP;
  }
  function tx(stores, mode, fn) {
    return open().then(db => new Promise((res, rej) => {
      const t = db.transaction(stores, mode);
      let out;
      Promise.resolve(fn(t)).then(v => { out = v; });
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error('Abgebrochen'));
    }));
  }
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const DB = {
    STORES,
    alle: s => tx([s], 'readonly', t => req(t.objectStore(s).getAll())),
    hole: (s, id) => tx([s], 'readonly', t => req(t.objectStore(s).get(id))),
    speichere: (s, obj) => tx([s, 'meta'], 'readwrite', t => {
      t.objectStore(s).put(obj);
      const m = t.objectStore('meta');
      return req(m.get('aenderungen')).then(n => m.put((n || 0) + 1, 'aenderungen'));
    }),
    loesche: (s, id) => tx([s], 'readwrite', t => req(t.objectStore(s).delete(id))),
    meta: k => tx(['meta'], 'readonly', t => req(t.objectStore('meta').get(k))),
    setMeta: (k, v) => tx(['meta'], 'readwrite', t => req(t.objectStore('meta').put(v, k))),
    // Gesamte Sicherung (alle Daten + Einstellungen + Logo)
    exportieren: async () => {
      const d = { format: 'belege-backup', version: 1, erstellt: new Date().toISOString() };
      for (const s of STORES) d[s] = await DB.alle(s);
      d.einstellungen = await DB.meta('einstellungen');
      d.logo = await DB.meta('logo') || null;
      return d;
    },
    importieren: d => tx(STORES.concat('meta'), 'readwrite', t => {
      for (const s of STORES) {
        const st = t.objectStore(s);
        st.clear();
        for (const o of (d[s] || [])) st.put(o);
      }
      const m = t.objectStore('meta');
      m.put(d.einstellungen, 'einstellungen');
      m.put(d.logo || null, 'logo');
      m.put(0, 'aenderungen');
    })
  };
  root.DB = DB;
})(self);
