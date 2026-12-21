// Drei-Wege-Zusammenführung für den Abgleich zwischen Geräten (rein, ohne Browser-Abhängigkeiten).
// basis  = Stand beim letzten erfolgreichen Abgleich (auf beiden Seiten gleich)
// lokal  = Stand dieses Geräts, fern = aktueller Stand in der zentralen Ablage
// Regeln:
//  • Nur auf einer Seite geändert → diese Änderung gilt.
//  • Auf beiden Seiten verschiedene Felder geändert → beide Änderungen werden übernommen.
//  • Dasselbe Feld unterschiedlich geändert → KONFLIKT: der zentrale Wert bleibt vorerst, der eigene Wert
//    wird im Konflikt gespeichert (nichts geht verloren, der Inhaber entscheidet).
//  • Gelöscht auf einer Seite, geändert auf der anderen → der geänderte Datensatz bleibt erhalten (Konflikt-Hinweis).
//  • Listen mit IDs (Zahlungen, Objekte, Ansprechpartner) werden elementweise zusammengeführt.
//  • Gespeicherte Belege (mit Nummer): der Inhalt kommt aus der jüngsten „Fassung“ (v3.3: gespeicherte Belege lassen
//    sich bearbeiten; jede neue Speicherung erhöht b.fassung). Gleichzeitig auf zwei Geräten bearbeitet → Konflikt,
//    die zentrale Fassung bleibt, die eigene steht vollständig unter „Abweichungen“.
//  • Gelöscht wird ein gespeicherter Beleg nur über das Löschregister (Papierkorb → endgültig löschen).

export const DATEN = ['kunden', 'leistungen', 'angebote', 'rechnungen', 'vertraege'];
const BELEG_ERLAUBT = new Set(['zahlungen', 'storniertDurch', 'status', 'geaendert', 'dateiId', 'dateiName', 'erinnerung', 'notizIntern', 'versendet', 'entfernt', 'wiederhergestellt', 'entferntGeraet', 'entferntStatus', 'rekonstruktion']);

export function gleich(a, b) {
  if (a === b) return true;
  if (a === undefined || b === undefined || a === null || b === null) return a === b;
  if (typeof a !== typeof b) return false;
  if (typeof a !== 'object') return a === b || (Number.isNaN(a) && Number.isNaN(b));
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (!gleich(a[i], b[i])) return false; return true; }
  const ka = Object.keys(a).filter(k => a[k] !== undefined), kb = Object.keys(b).filter(k => b[k] !== undefined);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!gleich(a[k], b[k])) return false;
  return true;
}
const istObjekt = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const idListe = v => Array.isArray(v) && v.length > 0 && v.every(x => istObjekt(x) && typeof x.id === 'string' && x.id);
const klon = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));

// Zusammenführung eines Werts. konflikte: Array, in das Pfade mit Konflikten geschrieben werden.
export function wert3(basis, lokal, fern, pfad, konflikte) {
  if (gleich(lokal, fern)) return klon(lokal);
  if (gleich(basis, lokal)) return klon(fern);
  if (gleich(basis, fern)) return klon(lokal);
  // beide Seiten geändert
  if (istObjekt(lokal) && istObjekt(fern) && (basis === undefined || istObjekt(basis))) {
    const b = basis || {};
    const out = {};
    for (const k of new Set([...Object.keys(b), ...Object.keys(lokal), ...Object.keys(fern)])) {
      const v = wert3(b[k], lokal[k], fern[k], pfad.concat(k), konflikte);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  const lListe = Array.isArray(lokal) && (idListe(lokal) || lokal.length === 0);
  const fListe = Array.isArray(fern) && (idListe(fern) || fern.length === 0);
  const bListe = basis === undefined || (Array.isArray(basis) && (idListe(basis) || basis.length === 0));
  if (lListe && fListe && bListe && (idListe(lokal) || idListe(fern))) return liste3(basis || [], lokal, fern, pfad, konflikte);
  konflikte.push({ pfad, lokal: klon(lokal), fern: klon(fern), basis: klon(basis) });
  return klon(fern === undefined ? lokal : fern);   // nie durch Löschen verlieren
}

// Listen mit IDs: Elemente einzeln zusammenführen, Reihenfolge der zentralen Liste, neue eigene Elemente hinten
function liste3(basis, lokal, fern, pfad, konflikte) {
  const map = l => new Map(l.map(x => [x.id, x]));
  const B = map(basis), Lm = map(lokal), F = map(fern);
  const reihenfolge = [...fern.map(x => x.id), ...lokal.map(x => x.id).filter(id => !F.has(id))];
  for (const x of basis) if (!reihenfolge.includes(x.id)) reihenfolge.push(x.id);
  const out = [];
  for (const id of reihenfolge) {
    const v = wert3(B.get(id), Lm.get(id), F.get(id), pfad.concat(id), konflikte);
    if (v !== undefined) out.push(v);
  }
  return out;
}

// Ein Datensatz: Löschkonflikte → Datensatz bleibt erhalten. Festgeschriebene Belege → Inhalt geschützt.
export function datensatz3(store, basis, lokal, fern, konflikte) {
  const k = [];
  let erg;
  if ((lokal === undefined || fern === undefined) && !gleich(lokal, fern) && !gleich(basis, lokal) && !gleich(basis, fern)) {
    // gelöscht auf einer Seite, geändert (oder neu) auf der anderen → behalten
    erg = klon(lokal === undefined ? fern : lokal);
    k.push({ pfad: [], art: 'loeschen', lokal: klon(lokal), fern: klon(fern), basis: klon(basis) });
  } else erg = wert3(basis, lokal, fern, [], k);

  // Festgeschriebene Belege (mit Nummer, nicht nachträglich erfasst) werden durch den Abgleich nie gelöscht:
  // fehlt ein solcher Beleg auf einer Seite (z. B. nach Einspielen eines älteren Stands), bleibt er erhalten.
  if (erg === undefined && (store === 'rechnungen' || store === 'angebote')) {
    const fest = [fern, lokal, basis].find(x => x && x.nr && !x.historisch);
    if (fest) { erg = klon(fest); k.push({ pfad: [], art: 'erhalten', lokal: klon(lokal), fern: klon(fern), basis: klon(basis) }); }
  }

  if ((store === 'rechnungen' || store === 'angebote') && erg) {
    // Welche Seite hat die verbindliche (festgeschriebene) Fassung?
    const fass = x => (x && x.nr ? (x.fassung || 1) : 0);
    const quelle = fass(lokal) > fass(fern) ? lokal : (fern && fern.nr ? fern : (lokal && lokal.nr ? lokal : null));
    if (quelle) {
      const andere = quelle === fern ? lokal : fern;
      for (const f of new Set([...Object.keys(erg), ...Object.keys(quelle)])) {
        if (BELEG_ERLAUBT.has(f)) continue;
        if (!gleich(erg[f], quelle[f])) {
          if (quelle[f] === undefined) delete erg[f]; else erg[f] = klon(quelle[f]);
        }
      }
      // eigene Entwurfsänderungen an einem inzwischen festgeschriebenen Beleg melden
      if (andere && !andere.nr && basis && !gleich(basis, andere) && !k.some(x => x.art === 'festgeschrieben')) {
        k.length = 0;
        k.push({ pfad: [], art: 'festgeschrieben', lokal: klon(lokal), fern: klon(fern), basis: klon(basis) });
      } else {
        // Konflikte in geschützten Feldern sind damit entschieden
        for (let i = k.length - 1; i >= 0; i--) if (k[i].pfad.length && !BELEG_ERLAUBT.has(k[i].pfad[0])) k.splice(i, 1);
      }
      // beide Seiten haben seit dem letzten Abgleich unterschiedlich neu gespeichert (gleiche Fassung) → Konflikt melden
      if (fern && fern.nr && lokal && lokal.nr && fass(lokal) === fass(fern) && fass(lokal) > fass(basis) && !gleich(lokal.festgeschrieben, fern.festgeschrieben))
        k.push({ pfad: [], art: 'fassung', lokal: klon(lokal), fern: klon(fern), basis: klon(basis) });
      if (fern && fern.nr && lokal && lokal.nr && fern.nr !== lokal.nr) k.push({ pfad: ['nr'], art: 'nummer', lokal: klon(lokal), fern: klon(fern), basis: klon(basis) });
    }
  }
  if ((store === 'angebote' || store === 'rechnungen') && erg) papierkorbZusammen(erg, [basis, lokal, fern], k);
  for (const x of k) konflikte.push(Object.assign({ store }, x));
  return erg;
}

/* Papierkorb (Angebote): zwei Zeitstempel „entfernt“ und „wiederhergestellt“. Je Zeitstempel gilt immer der jüngste vorhandene
   Wert aus Basis, eigenem und zentralem Stand – ein fehlender Wert (älterer Datenstand, älteres Backup, Statusänderung auf einem
   anderen Gerät) kann eine Markierung nie entfernen. Im Papierkorb liegt ein Angebot, wenn „entfernt“ jünger ist als
   „wiederhergestellt“. Gerät und Status der Löschung gehören zur jüngsten Löschung. */
/* Endgültige Löschungen (v3.2): Register „geloescht“ in meta – Schlüssel „store/id“ → { z: Zeitpunkt, nr }.
   Es wächst nur: beim Abgleich und beim Einspielen eines Backups wird es vereinigt (auch mit der Basis), und Datensätze,
   die darin stehen, werden nie wieder angelegt – weder durch einen älteren Stand noch durch ein anderes Gerät. */
export const loeschSchluessel = (s, id) => s + '/' + id;
const nrNorm = nr => String(nr || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// Register-Einträge: { z, nr, endgueltig?, aufgehoben? }. Vereinigung über alle Stände: jüngstes z, jüngstes „aufgehoben“.
// „aufgehoben“ (Löschung verworfen, weil der Beleg auf dem anderen Gerät inzwischen bearbeitet wurde) gilt nur für Löschungen
// bis zu diesem Zeitpunkt – eine spätere, erneute Löschung desselben Belegs (jüngeres z) ist wieder wirksam.
export function loeschRegister(...staende) {
  const out = {};
  for (const x of staende) { const w = x && (x.wert || x); if (!w || typeof w !== 'object') continue;
    for (const [k, v] of Object.entries(w)) { if (k === 'id' || k === 'wert' || !v || typeof v !== 'object') continue;
      const a = out[k];
      if (!a) { out[k] = Object.assign({}, v); continue; }
      const n = Object.assign({}, v.z && (!a.z || v.z > a.z) ? v : a);
      const auf = [a.aufgehoben, v.aufgehoben].filter(Boolean).sort().pop();
      if (auf) n.aufgehoben = auf; else delete n.aufgehoben;
      if (a.endgueltig || v.endgueltig) n.endgueltig = true;
      const dat = [...new Set([...(a.dateien || []), ...(v.dateien || [])])]; if (dat.length) n.dateien = dat; else delete n.dateien;
      out[k] = n; } }
  return out;
}
export const loeschAktiv = e => !!(e && (!e.aufgehoben || (e.z && e.z > e.aufgehoben)));
export const heuteLokal = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
// Darf ein Registereintrag angewendet werden? (v3.3: jeder Beleg ist löschbar, keine Aufbewahrungssperre mehr)
// Ja – außer die andere Seite hat den Beleg seit dem letzten gemeinsamen Abgleich verändert (bearbeitet, neu gespeichert,
// wiederhergestellt, Zahlung erfasst …): dann bleibt er erhalten (Sicherheitsvorrang, nichts geht unbemerkt verloren) und
// der Eintrag wird als „aufgehoben“ vermerkt. Ohne gemeinsame Basis (Backup einspielen, erster Abgleich) gilt die Löschung immer:
// ein älterer Datenbestand holt einen endgültig gelöschten Beleg nie zurück.
export function loeschungGilt(e, basis, fassungen) {
  if (!loeschAktiv(e)) return false;
  if (!basis) return true;   // kein gemeinsamer Stand (Backup, erster Abgleich): die Löschung gilt
  if (e.endgueltig) {
    // Endgültig gelöscht (aus dem Papierkorb): Nur eine bewusste Gegenhandlung auf dem anderen Gerät hält den Beleg –
    // Wiederherstellen nach dem Löschzeitpunkt oder eine neu gespeicherte Fassung. Sonstige Abweichungen (Dateiabgleich,
    // Notizen, Zeitstempel) holen ihn nicht zurück.
    const fb = basis.nr ? (basis.fassung || 1) : 0;
    for (const v of fassungen) if (v && ((v.wiederhergestellt && v.wiederhergestellt > e.z && !imPapierkorb(v)) || (v.nr ? (v.fassung || 1) : 0) > fb)) return false;
    return true;
  }
  for (const v of fassungen) if (v && JSON.stringify(v) !== JSON.stringify(basis)) return false;
  return true;
}
/* Aufbewahrungsfrist (nur noch zur Information): Ende des 8. Kalenderjahres nach dem Belegdatum (§ 147 AO, § 14b UStG).
   v3.3: Sie sperrt nichts mehr – der Inhaber entscheidet selbst; die App weist beim endgültigen Löschen kurz darauf hin. */
export const AUFBEWAHRUNG_JAHRE = 8;
export function aufbewahrtBis(b) {
  if (!b || !b.nr) return null;
  const j = parseInt(String(b.datum || '').slice(0, 4), 10);
  return j > 1900 ? (j + AUFBEWAHRUNG_JAHRE) + '-12-31' : '9999-12-31';
}
export const endgueltigLoeschbar = b => !!b && imPapierkorb(b);
export const nochAufbewahren = (b, heute = heuteLokal()) => !!(b && b.nr && aufbewahrtBis(b) >= heute);

export const PAPIERKORB_FELDER = ['entfernt', 'wiederhergestellt', 'entferntGeraet', 'entferntStatus'];
export const imPapierkorb = b => !!(b && b.entfernt && (!b.wiederhergestellt || b.entfernt > b.wiederhergestellt));
export function papierkorbZusammen(erg, fassungen, k) {
  const max = f => fassungen.filter(Boolean).map(x => x[f]).filter(Boolean).sort().pop();
  const e = max('entfernt'), w = max('wiederhergestellt');
  if (e) {
    erg.entfernt = e;
    const von = fassungen.find(x => x && x.entfernt === e);
    for (const f of ['entferntGeraet', 'entferntStatus']) { if (von && von[f] !== undefined) erg[f] = von[f]; }
  }
  if (w) erg.wiederhergestellt = w;
  for (let i = k.length - 1; i >= 0; i--) if (k[i].pfad && PAPIERKORB_FELDER.includes(k[i].pfad[0])) k.splice(i, 1);
  // auf einer Seite gelöscht, auf der anderen gleichzeitig wiederhergestellt → das Spätere gilt; Hinweis unter „Abweichungen“
  const [b, l, f] = [0, 1, 2].map(i => fassungen[i] || {});
  const neu = (x, feld) => (x[feld] || '') !== (b[feld] || '');
  if ((neu(l, 'entfernt') && neu(f, 'wiederhergestellt')) || (neu(f, 'entfernt') && neu(l, 'wiederhergestellt')))
    k.push({ pfad: ['entfernt'], art: 'papierkorb', lokal: klon(fassungen[1]), fern: klon(fassungen[2]), basis: klon(fassungen[0]) });
}

// Gesamtstand zusammenführen. Rückgabe { stand, konflikte }
export function zusammenfuehren(basis, lokal, fern) {
  basis = basis || {}; lokal = lokal || {}; fern = fern || {};
  const stand = {}, konflikte = [];
  const tot = loeschRegister((basis.meta || {}).geloescht, (lokal.meta || {}).geloescht, (fern.meta || {}).geloescht);
  for (const s of DATEN.concat('meta')) {
    const B = basis[s] || {}, Lc = lokal[s] || {}, F = fern[s] || {};
    stand[s] = {};
    const bewahrt = [];
    for (const id of new Set([...Object.keys(B), ...Object.keys(Lc), ...Object.keys(F)])) {
      const ks = [];
      let v;
      const sl = s !== 'meta' && loeschSchluessel(s, id);
      if (sl && loeschAktiv(tot[sl])) {
        if (loeschungGilt(tot[sl], B[id], [Lc[id], F[id]])) continue;   // endgültig gelöscht: kommt nie zurück
        bewahrt.push({ id, eintrag: tot[sl] });
        tot[sl] = Object.assign({}, tot[sl], { aufgehoben: new Date().toISOString() });   // Beleg geschützt/bearbeitet → bleibt
      }
      if (s === 'meta' && id === 'nummern') v = nummern3(B[id], Lc[id], F[id]);
      else if (s === 'meta' && id === 'geloescht') v = Object.keys(tot).length ? { id: 'geloescht', wert: tot } : undefined;
      else v = datensatz3(s, B[id], Lc[id], F[id], ks);
      for (const x of ks) konflikte.push(Object.assign({ id }, x));
      if (v !== undefined) stand[s][id] = v;
    }
    // v3.4: Endgültig gelöschte Nummern werden wieder vergeben. Hat ein Gerät einen endgültig gelöschten Beleg
    // inzwischen wiederhergestellt oder neu gespeichert, während seine Nummer schon an einen neuen Beleg ging, gilt die
    // Löschung trotzdem – sonst trügen zwei Belege dieselbe Nummer. Die eigene Fassung bleibt unter „Abweichungen“.
    if (s === 'rechnungen' || s === 'angebote') for (const { id, eintrag } of bewahrt) {
      const v = stand[s][id], n = v && nrNorm(v.nr);
      if (!n || !Object.keys(stand[s]).some(x => x !== id && nrNorm(stand[s][x].nr) === n)) continue;
      delete stand[s][id];
      tot[loeschSchluessel(s, id)] = eintrag;
      for (let i = konflikte.length - 1; i >= 0; i--) if (konflikte[i].id === id && konflikte[i].store === s) konflikte.splice(i, 1);
      konflikte.push({ id, store: s, pfad: [], art: 'nummerVergeben', lokal: klon(Lc[id] || v), fern: klon(F[id]), basis: klon(B[id]) });
    }
  }
  return { stand, konflikte };
}

// Nummernregister (seit v3.4 nur Protokoll der je vergebenen Nummern, belegt nichts): Einträge werden zusammengeführt; freigegeben wird eine Nummer nur, wenn beide Seiten zustimmen
// (d. h. die andere Seite sie seit dem letzten Abgleich nicht verändert hat). Doppelte Vergabe ist ausgeschlossen,
// weil Nummern nur im Abgleich mit der zentralen Ablage vergeben werden.
function nummern3(b, l, f) {
  const leer = { RE: {}, ANG: {} };
  const W = x => (x && x.wert) || leer;
  const out = { RE: {}, ANG: {} };
  for (const art of ['RE', 'ANG']) {
    const B = W(b)[art] || {}, Lw = W(l)[art] || {}, F = W(f)[art] || {};
    for (const key of new Set([...Object.keys(B), ...Object.keys(Lw), ...Object.keys(F)])) {
      const inL = key in Lw, inF = key in F, inB = key in B;
      if (inL && inF) out[art][key] = F[key];
      else if (inL || inF) {
        // nur auf einer Seite vorhanden: neu hinzugekommen (behalten) oder auf der anderen Seite freigegeben
        if (!inB) out[art][key] = inL ? Lw[key] : F[key];
        // inB und auf einer Seite entfernt → freigegeben
      }
    }
  }
  if (!l && !f) return undefined;
  return { id: 'nummern', wert: out };
}
