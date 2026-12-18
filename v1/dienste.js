/* Interne Geschäftsfunktionen („Dienste“) – vorbereitete Schnittstelle für einen späteren Assistenten (Derletal AI).
   Es gibt KEINE KI, keinen Chat und keine Verbindung zu externen Diensten.

   Aufbau (Trennung der Schichten):
     logic.js / pdf.js      Geschäftslogik: Berechnung, Nummern, PDF (unverändert genutzt)
     db.js                  Datenhaltung (IndexedDB, Live-Speicherung, Sicherungspunkte greifen automatisch)
     dienste.js             definierte Funktionen mit Eingabeprüfung, Protokoll und Freigaben  ← diese Datei
     app.js                 Oberfläche; verbindet sich über Dienste.verbinden() und zeigt Freigaben zur Bestätigung an

   Arten von Funktionen:
     'lesen'     liest nur
     'entwurf'   legt nur Entwürfe an (ohne Nummer, jederzeit änderbar/löschbar)
     'freigabe'  wird NICHT ausgeführt, sondern als Vorschlag abgelegt. Ausführung erst nach Bestätigung durch den Benutzer
                 in der App (Dialog). Betrifft: Festschreiben (Nummernvergabe) und Zahlungen.
   Löschen, Stornieren, Wiederherstellen und Backups sind bewusst NICHT über diese Schnittstelle erreichbar.
   Hinweis: Im Browser gibt es zwischen Skripten derselben Seite keine Sicherheitsgrenze. Die Schnittstelle ordnet die Zugriffe
   und erzwingt Bestätigungen in der Oberfläche; sie ist kein Schutz gegen fremden Code (die App lädt keinen fremden Code). */
(function (root) {
  'use strict';
  const L = root.Logik;
  let A = null;                       // von der App bereitgestellte Funktionen (verbinden)
  const vorschlaege = [];             // offene Freigaben (nur im Arbeitsspeicher)
  const MAX_PROTOKOLL = 300;

  const fehler = (...f) => ({ ok: false, fehler: f });
  const ok = daten => ({ ok: true, daten });
  const txt = v => String(v === undefined || v === null ? '' : v).trim();
  const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  function verbunden() { if (!A) throw new Error('Dienste sind noch nicht mit der App verbunden'); return A; }

  async function protokollieren(funktion, art, parameter, ergebnis) {
    try {
      const alt = (await root.DB.meta('protokoll')) || [];
      const p = JSON.stringify(parameter || {});
      alt.push({ zeit: new Date().toISOString(), funktion, art, parameter: p.length > 400 ? p.slice(0, 400) + '…' : p, ergebnis });
      await root.DB.setMeta('protokoll', alt.slice(-MAX_PROTOKOLL));
    } catch (e) { /* Protokoll darf die Funktion nicht verhindern */ }
  }

  // ---------------------------------------------------------------- Lesen
  function kundenSuchen(p) {
    const S = verbunden().S();
    const q = txt(p && p.text).toLowerCase();
    const liste = S.kunden.filter(k => (p && p.mitInaktiven) || k.aktiv !== false).filter(k => !q || [k.name, k.zusatz, k.nr, k.ort, k.strasse, ...(k.ansprechpartner || []).map(a => a.name)]
      .some(v => txt(v).toLowerCase().includes(q)));
    return ok(liste.map(k => ({ id: k.id, nr: k.nr, name: k.name, zusatz: k.zusatz || '', ort: k.ort || '', ansprechpartner: (k.ansprechpartner || []).map(a => a.name).filter(Boolean) })));
  }
  function kundeLesen(p) {
    const S = verbunden().S();
    const k = S.kunden.find(x => x.id === txt(p && p.id));
    if (!k) return fehler('Kunde nicht gefunden.');
    const re = S.rechnungen.filter(r => r.kundeId === k.id && r.nr);
    const offen = re.map(r => A.reInfo(r)).filter(i => i.offen > 0);
    return ok({ kunde: JSON.parse(JSON.stringify(k)), rechnungen: re.length, offeneRechnungen: offen.length, offenerBetrag: L.round2(offen.reduce((s, i) => s + i.offen, 0)) });
  }
  function dokumenteSuchen(p) {
    const S = verbunden().S();
    const q = txt(p && p.text).toLowerCase(), jahr = p && p.jahr ? Number(p.jahr) : null, typ = p && p.typ;
    const passt = b => (!jahr || L.jahr(b.datum) === jahr) && (!q || [b.nr, b.kunde && b.kunde.name, (A.kundeVon(b.kundeId) || {}).name, b.objekt, ...(b.positionen || []).map(x => x.text)]
      .some(v => txt(v).toLowerCase().includes(q)));
    const out = [];
    if (typ !== 'ANG') for (const r of S.rechnungen.filter(passt)) {
      const i = A.reInfo(r);
      out.push({ typ: 'RE', id: r.id, nr: r.nr || '', datum: r.datum, kunde: (r.kunde && r.kunde.name) || (A.kundeVon(r.kundeId) || {}).name || '', betrag: i.gesamt, status: i.status, historisch: !!r.historisch, originalDatei: !!r.dateiId });
    }
    if (typ !== 'RE') for (const a of S.angebote.filter(passt)) out.push({ typ: 'ANG', id: a.id, nr: a.nr || '', datum: a.datum, kunde: (a.kunde && a.kunde.name) || (A.kundeVon(a.kundeId) || {}).name || '', status: L.angebotStatus(a) });
    return ok(out.sort((x, y) => String(y.datum).localeCompare(String(x.datum))));
  }
  function auswertung(p) {
    const S = verbunden().S();
    const j = Number((p && p.jahr) || new Date().getFullYear());
    const re = S.rechnungen.filter(r => r.nr && L.jahr(r.datum) === j).map(r => ({ r, i: A.reInfo(r) }));
    const sum = f => L.round2(re.reduce((s, x) => s + f(x), 0));
    return ok({ jahr: j, rechnungen: re.length, rechnungsvolumen: sum(x => x.i.gesamt), bezahlt: sum(x => x.i.bezahlt), offen: sum(x => x.i.offen),
      ueberfaellig: re.filter(x => x.i.status === 'Überfällig').length, importiert: re.filter(x => x.r.historisch).length,
      angebote: S.angebote.filter(a => a.nr && L.jahr(a.datum) === j).length });
  }
  // PDF erzeugen (nur erzeugen – nichts wird versendet)
  function pdfErstellen(p) {
    const S = verbunden().S();
    const typ = p && p.typ === 'ANG' ? 'ANG' : 'RE';
    const b = (typ === 'RE' ? S.rechnungen : S.angebote).find(x => x.id === txt(p && p.id));
    if (!b) return fehler('Beleg nicht gefunden.');
    if (b.historisch) return fehler('Importierte Rechnungen haben ihr Original-Dokument; es wird keine neue PDF erzeugt.');
    return ok({ datei: A.pdfDatei(typ, typ === 'RE' ? A.rechnungVoll(b) : A.angebotVoll(b)), entwurf: !b.nr });
  }

  // ---------------------------------------------------------------- Entwürfe (ohne Nummer)
  function positionenPruefen(liste, typ, kunde) {
    const S = A.S(), f = [], out = [];
    if (!Array.isArray(liste) || !liste.length) return { f: ['Mindestens eine Position angeben.'], out };
    liste.forEach((x, i) => {
      const n = 'Position ' + (i + 1) + ': ';
      const l = x.leistungId ? S.leistungen.find(y => y.id === x.leistungId) : null;
      if (x.leistungId && !l) { f.push(n + 'Leistung nicht gefunden.'); return; }
      const menge = x.menge === undefined || x.menge === '' ? 1 : Number(x.menge);
      if (!(menge > 0)) f.push(n + 'Menge ungültig.');
      let preis = x.preis;
      if (preis === undefined || preis === '' || preis === null) preis = l ? L.kundenPreis(kunde, l).preis : '';
      if (preis !== '' && isNaN(Number(preis))) f.push(n + 'Preis ungültig.');
      const text = txt(x.text) || (l ? l.beschreibung || l.bezeichnung : '');
      if (!text) f.push(n + 'Beschreibung fehlt.');
      out.push({ leistungId: l ? l.id : '', text, menge, einheit: txt(x.einheit) || (l ? l.einheit || '' : ''), preis: preis === '' ? '' : L.round2(Number(preis)),
        intervall: typ === 'ANG' ? txt(x.intervall) || (l ? l.intervall || '' : '') : '' });
    });
    return { f, out };
  }
  async function entwurf(typ, p) {
    const app = verbunden(), S = app.S();
    p = p || {};
    const k = S.kunden.find(x => x.id === txt(p.kundeId));
    const f = [];
    if (!k) f.push('Kunde nicht gefunden.');
    const datum = txt(p.datum) || L.heute();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) f.push('Datum ungültig (JJJJ-MM-TT).');
    const pos = positionenPruefen(p.positionen, typ, k);
    f.push(...pos.f);
    if (typ === 'RE' && p.von && p.bis && p.bis < p.von) f.push('Leistungszeitraum ungültig.');
    if (f.length) { await protokollieren(typ === 'RE' ? 'rechnungVorbereiten' : 'angebotVorbereiten', 'entwurf', p, 'abgelehnt: ' + f.join(' ')); return fehler(...f); }
    const b = app.neuerBeleg(typ);
    Object.assign(b, { kundeId: k.id, datum, positionen: pos.out, objekt: txt(p.objekt), quelle: 'dienste' });
    if (typ === 'RE') Object.assign(b, { von: txt(p.von), bis: txt(p.bis) || (p.von ? L.monatsende(p.von) : '') });
    b.nr = null;   // Entwürfe haben nie eine Nummer
    await root.DB.speichere(typ === 'RE' ? 'rechnungen' : 'angebote', b);
    await app.laden();
    const summe = typ === 'RE' ? app.reInfo(b).gesamt : null;
    await protokollieren(typ === 'RE' ? 'rechnungVorbereiten' : 'angebotVorbereiten', 'entwurf', p, 'Entwurf ' + b.id + ' angelegt');
    return ok({ id: b.id, typ, entwurf: true, gesamt: summe });
  }

  // ---------------------------------------------------------------- Freigabepflichtig: nur Vorschlag
  async function vorschlagen(aktion, parameter, text) {
    const v = { id: 'f' + id(), aktion, parameter, text, erstellt: new Date().toISOString(), status: 'offen' };
    vorschlaege.push(v);
    await protokollieren(aktion, 'freigabe', parameter, 'Vorschlag ' + v.id + ' – wartet auf Bestätigung');
    return { ok: true, freigabeErforderlich: true, vorschlag: Object.assign({}, v) };
  }
  async function festschreibenVorschlagen(p) {
    const S = verbunden().S();
    const typ = p && p.typ === 'ANG' ? 'ANG' : 'RE';
    const b = (typ === 'RE' ? S.rechnungen : S.angebote).find(x => x.id === txt(p && p.id));
    if (!b) return fehler('Beleg nicht gefunden.');
    if (b.nr) return fehler('Der Beleg ist bereits festgeschrieben (' + b.nr + ').');
    const f = A.pruefen(typ, b);
    if (f.length) return fehler(...f);
    return vorschlagen('festschreiben', { typ, id: b.id }, (typ === 'RE' ? 'Rechnung' : 'Angebot') + ' für ' + ((A.kundeVon(b.kundeId) || {}).name || '') + ' festschreiben (Nummer wird beim Bestätigen vergeben)');
  }
  async function zahlungErfassen(p) {
    const S = verbunden().S();
    p = p || {};
    const r = S.rechnungen.find(x => x.id === txt(p.rechnungId));
    if (!r) return fehler('Rechnung nicht gefunden.');
    if (!r.nr) return fehler('Zahlungen nur für festgeschriebene Rechnungen.');
    if (r.art === 'storno' || r.storniertDurch) return fehler('Für stornierte Rechnungen werden keine Zahlungen erfasst.');
    const betrag = L.round2(Number(p.betrag));
    const datum = txt(p.datum) || L.heute();
    const i = A.reInfo(r);
    if (!(betrag > 0)) return fehler('Betrag ungültig.');
    if (betrag > i.offen + 0.005) return fehler('Der Betrag ist höher als der offene Betrag (' + L.eur(i.offen) + ').');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) return fehler('Datum ungültig (JJJJ-MM-TT).');
    return vorschlagen('zahlungErfassen', { rechnungId: r.id, betrag, datum, notiz: txt(p.notiz) }, 'Zahlung ' + L.eur(betrag) + ' am ' + L.dt(datum) + ' zu Rechnung ' + r.nr + ' erfassen');
  }
  // Ausführen eines Vorschlags – nur nach Bestätigung in der App (Dialog der Oberfläche)
  async function freigeben(vid) {
    const app = verbunden();
    const v = vorschlaege.find(x => x.id === vid && x.status === 'offen');
    if (!v) return fehler('Vorschlag nicht gefunden oder bereits erledigt.');
    let erg;
    if (v.aktion === 'festschreiben') {
      const okFest = await app.festschreiben(v.parameter.typ, v.parameter.id);   // zeigt den Bestätigungsdialog mit Nummer und Betrag
      if (!okFest) { await protokollieren('freigeben', 'freigabe', { vorschlag: vid }, 'nicht bestätigt'); return fehler('Nicht bestätigt.'); }
      const b = (v.parameter.typ === 'RE' ? app.S().rechnungen : app.S().angebote).find(x => x.id === v.parameter.id);
      erg = { nr: b && b.nr };
    } else if (v.aktion === 'zahlungErfassen') {
      const p = v.parameter;
      const r = app.S().rechnungen.find(x => x.id === p.rechnungId);
      if (!r) return fehler('Rechnung nicht gefunden.');
      const best = await app.bestaetigen('Zahlung erfassen?', `${L.eur(p.betrag)} am ${L.dt(p.datum)} zu Rechnung <b>${r.nr}</b>`, 'Erfassen');
      if (!best) { await protokollieren('freigeben', 'freigabe', { vorschlag: vid }, 'nicht bestätigt'); return fehler('Nicht bestätigt.'); }
      if (p.betrag > app.reInfo(r).offen + 0.005) return fehler('Der Betrag ist inzwischen höher als der offene Betrag.');
      const neu = JSON.parse(JSON.stringify(r));
      neu.zahlungen = (neu.zahlungen || []).concat({ datum: p.datum, betrag: p.betrag, notiz: p.notiz });
      neu.geaendert = new Date().toISOString();
      await root.DB.speichere('rechnungen', neu); await app.laden();
      erg = { zahlungen: neu.zahlungen.length };
    } else return fehler('Unbekannte Aktion.');
    v.status = 'ausgefuehrt';
    await protokollieren('freigeben', 'freigabe', { vorschlag: vid, aktion: v.aktion }, 'ausgeführt ' + JSON.stringify(erg));
    return ok(erg);
  }
  async function ablehnen(vid) {
    const v = vorschlaege.find(x => x.id === vid && x.status === 'offen');
    if (!v) return fehler('Vorschlag nicht gefunden.');
    v.status = 'abgelehnt';
    await protokollieren('ablehnen', 'freigabe', { vorschlag: vid }, 'abgelehnt');
    return ok(true);
  }

  // ---------------------------------------------------------------- Verzeichnis (Beschreibung für einen späteren Assistenten)
  const KATALOG = [
    { name: 'kundenSuchen', art: 'lesen', beschreibung: 'Kunden nach Name, Nummer, Ort oder Ansprechpartner suchen', parameter: { text: 'Suchtext (optional)', mitInaktiven: 'true/false' }, fn: kundenSuchen },
    { name: 'kundeLesen', art: 'lesen', beschreibung: 'Stammdaten eines Kunden mit offenen Beträgen', parameter: { id: 'Kunden-ID' }, fn: kundeLesen },
    { name: 'dokumenteSuchen', art: 'lesen', beschreibung: 'Rechnungen und Angebote suchen', parameter: { text: 'Suchtext', jahr: 'Jahr (optional)', typ: 'RE | ANG (optional)' }, fn: dokumenteSuchen },
    { name: 'auswertung', art: 'lesen', beschreibung: 'Jahreszahlen: Rechnungsvolumen, bezahlt, offen', parameter: { jahr: 'Jahr' }, fn: auswertung },
    { name: 'pdfErstellen', art: 'lesen', beschreibung: 'PDF eines Belegs erzeugen (wird nicht versendet)', parameter: { typ: 'RE | ANG', id: 'Beleg-ID' }, fn: pdfErstellen },
    { name: 'rechnungVorbereiten', art: 'entwurf', beschreibung: 'Rechnungsentwurf ohne Nummer anlegen (Kundenpreise werden vorgeschlagen)', parameter: { kundeId: 'Kunden-ID', positionen: '[{ leistungId | text, menge, einheit, preis }]', datum: 'JJJJ-MM-TT', von: 'JJJJ-MM-TT', bis: 'JJJJ-MM-TT', objekt: 'Text' }, fn: p => entwurf('RE', p) },
    { name: 'angebotVorbereiten', art: 'entwurf', beschreibung: 'Angebotsentwurf ohne Nummer anlegen', parameter: { kundeId: 'Kunden-ID', positionen: '[{ leistungId | text, menge, einheit, preis, intervall }]', datum: 'JJJJ-MM-TT', objekt: 'Text' }, fn: p => entwurf('ANG', p) },
    { name: 'festschreiben', art: 'freigabe', beschreibung: 'Festschreiben vorschlagen (Nummernvergabe nur nach Bestätigung in der App)', parameter: { typ: 'RE | ANG', id: 'Beleg-ID' }, fn: festschreibenVorschlagen },
    { name: 'zahlungErfassen', art: 'freigabe', beschreibung: 'Zahlungseingang vorschlagen (Erfassung nur nach Bestätigung in der App)', parameter: { rechnungId: 'Rechnungs-ID', betrag: 'Zahl', datum: 'JJJJ-MM-TT', notiz: 'Text' }, fn: zahlungErfassen }
  ];

  const Dienste = {
    version: 1,
    verbinden: app => { A = app; },
    katalog: () => KATALOG.map(({ fn, ...x }) => JSON.parse(JSON.stringify(x))),
    // einheitlicher Aufruf: Ergebnis { ok, daten } | { ok:false, fehler } | { ok, freigabeErforderlich, vorschlag }
    async ausfuehren(name, parameter) {
      const f = KATALOG.find(x => x.name === name);
      if (!f) return fehler('Unbekannte Funktion: ' + name);
      try {
        const r = await f.fn(parameter || {});
        if (f.art === 'lesen' && name !== 'pdfErstellen') await protokollieren(name, 'lesen', parameter, r.ok ? 'ok' : 'Fehler: ' + r.fehler.join(' '));
        return r;
      } catch (e) {
        await protokollieren(name, f.art, parameter, 'Fehler: ' + (e.message || e));
        return fehler(e.message || String(e));
      }
    },
    freigaben: () => vorschlaege.filter(v => v.status === 'offen').map(v => Object.assign({}, v)),
    freigeben, ablehnen,
    protokoll: async () => (await root.DB.meta('protokoll')) || []
  };
  root.Dienste = Dienste;
})(typeof self !== 'undefined' ? self : this);
