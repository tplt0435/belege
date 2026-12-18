/* Oberfläche (ohne Frameworks). Alle Daten bleiben lokal im Gerät (IndexedDB). */
(function () {
  'use strict';
  const L = Logik;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const klon = o => JSON.parse(JSON.stringify(o));
  const BACKUP_TAGE = 7, BACKUP_AENDERUNGEN = 15;

  // Standardtexte (allgemeine Vorschläge – keine Unternehmensdaten)
  const STANDARD = {
    firma: { name: '', inhaber: '', strasse: '', plz: '', ort: '', tel: '', mail: '', web: '', stnr: '', widnr: '', bank: '', kontoinhaber: '', iban: '', bic: '' },
    zahlungsziel: 7, gueltigkeit: 30, ku: true, ustSatz: 0.19,
    kuText: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet (Kleinunternehmerregelung).',
    angPrefix: 'ANG', rePrefix: 'RE', angKreis: { jahr: new Date().getFullYear(), letzte: 0 }, reKreis: { jahr: new Date().getFullYear(), letzte: 0 },
    texte: {
      angEinleitung: 'vielen Dank für Ihre Anfrage. Gerne unterbreiten wir Ihnen für die Reinigung Ihres Objekts folgendes Angebot:',
      angBedingungen: 'Alle Preise sind Endpreise. Regelmäßige Leistungen werden monatlich nachträglich abgerechnet; einmalige Leistungen nach Ausführung. Zusätzliche, nicht im Angebot enthaltene Leistungen werden nach vorheriger Absprache gesondert berechnet. An dieses Angebot halten wir uns bis zum angegebenen Gültigkeitsdatum gebunden.',
      angSchluss: 'Wir würden uns freuen, den Auftrag für Sie ausführen zu dürfen. Für Rückfragen stehen wir Ihnen jederzeit gerne zur Verfügung.',
      reEinleitung: 'Vielen Dank für Ihren Auftrag. Wir berechnen Ihnen folgende Leistungen:',
      gruss: 'Mit freundlichen Grüßen'
    },
    grenzeVorjahr: 25000, grenzeLfd: 100000, gruendungsjahr: '', zusatzUmsatz: {}, reFormatNeuAb: 2027
  };

  // ------------------------------------------------------------------ Zustand
  const S = { einst: null, logo: null, logoBytes: null, kunden: [], leistungen: [], angebote: [], rechnungen: [], meta: {} };
  async function laden() {
    const roh = await DB.meta('einstellungen');
    S.einst = roh;
    if (S.einst) {
      S.einst = Object.assign(klon(STANDARD), S.einst, { firma: Object.assign(klon(STANDARD.firma), S.einst.firma), texte: Object.assign(klon(STANDARD.texte), S.einst.texte) });
      // frühere Felder „Gesamtumsatz 2025“ / „Umsatz 2026 außerhalb der App“ in die neue Jahresliste übernehmen (nur Anzeige, Speichern erst über Einstellungen)
      // (auch wenn die Jahresliste schon existiert, aber für das Jahr noch kein Wert eingetragen wurde)
      const z = Object.assign({}, roh.zusatzUmsatz || {});
      if (L.num(roh.umsatzVorjahr2025) && z[2025] === undefined) z[2025] = L.num(roh.umsatzVorjahr2025);
      if (L.num(roh.altumsatz2026) && z[2026] === undefined) z[2026] = L.num(roh.altumsatz2026);
      S.einst.zusatzUmsatz = z;
    }
    S.logo = await DB.meta('logo') || null;
    S.logoBytes = S.logo ? Uint8Array.from(atob(S.logo.base64), c => c.charCodeAt(0)) : null;
    for (const s of DB.STORES) S[s] = await DB.alle(s);
    S.meta.letztesBackup = await DB.meta('letztesBackup') || null;
    S.meta.aenderungen = await DB.meta('aenderungen') || 0;
    S.meta.revision = await DB.meta('revision') || 0;
    // Nummernregister (alle jemals vergebenen Nummern) – beim ersten Start aus den vorhandenen Belegen aufbauen
    let reg = await DB.meta('nummern');
    if (!reg) {
      reg = { RE: S.rechnungen.filter(x => x.nr).map(x => x.nr), ANG: S.angebote.filter(x => x.nr).map(x => x.nr) };
      await DB.setMeta('nummern', reg);
    }
    S.meta.nummern = reg;
  }
  // Belegte Nummern = vorhandene Belege + Register (auch nach Wiederherstellung älterer Stände nie doppelt)
  function belegteNummern(typ) {
    const l = (typ === 'RE' ? S.rechnungen : S.angebote).filter(x => x.nr).map(x => x.nr);
    const reg = (S.meta.nummern && S.meta.nummern[typ]) || [];
    const k = new Set(l.map(L.nrSchluessel));
    return l.concat(reg.filter(x => !k.has(L.nrSchluessel(x))));
  }
  const kundeVon = id => S.kunden.find(k => k.id === id);
  const leistungVon = id => S.leistungen.find(l => l.id === id);
  const pdfCtx = () => ({ firma: S.einst.firma, logo: S.logoBytes ? { w: S.logo.w, h: S.logo.h, bytes: S.logoBytes } : null });

  // ------------------------------------------------------------------ Belege: Berechnung & Ansicht
  function objektText(o) {
    return [o.bezeichnung, o.strasse, [o.plz, o.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  }
  function kundeSnap(k) {
    return k ? { nr: k.nr, name: k.name, zusatz: k.zusatz, anrede: k.anrede, strasse: k.strasse, plz: k.plz, ort: k.ort } : {};
  }
  function texteSnap() {
    const t = S.einst.texte;
    return { einleitung: t.reEinleitung, kuText: S.einst.kuText, gruss: t.gruss, bedingungen: t.angBedingungen, schluss: t.angSchluss, zahlungsziel: S.einst.zahlungsziel };
  }
  // Vollständiger Beleg für PDF/Anzeige (Entwurf: aktuelle Stammdaten, festgeschrieben: gespeicherter Stand)
  function rechnungVoll(r) {
    if (r.nr) return r;
    const k = kundeVon(r.kundeId);
    const d = L.rechnungDaten({ datum: r.datum, von: r.von, bis: r.bis, ziel: r.zielEingabe }, S.einst, k);
    return Object.assign({}, r, d, { kunde: kundeSnap(k), ku: S.einst.ku, ustSatz: S.einst.ustSatz, texte: texteSnap(), firma: S.einst.firma });
  }
  function angebotVoll(a) {
    if (a.nr) return a;
    const k = kundeVon(a.kundeId);
    const datum = a.datum || L.heute();
    const tage = a.tage !== '' && a.tage !== undefined && a.tage !== null ? L.num(a.tage) : S.einst.gueltigkeit;
    return Object.assign({}, a, { datum, gueltigBis: L.plusTage(datum, tage), kunde: kundeSnap(k), ku: S.einst.ku, ustSatz: S.einst.ustSatz,
      betreff: a.betreff || 'Angebot über Reinigungsleistungen', einleitung: a.einleitung || S.einst.texte.angEinleitung, texte: texteSnap(), firma: S.einst.firma });
  }
  const aktivePos = b => (b.positionen || []).filter(p => String(p.text || '').trim() || L.num(p.menge) || p.leistungId);
  function reSumme(r) {
    if (r.historisch) return histSumme(r);
    const v = rechnungVoll(r); return L.rechnungSummen(aktivePos(v), v.ku !== false, v.ustSatz);
  }
  // Importierte Rechnung: Rechnungsbetrag ist der Originalbetrag (Positionen nur zur Information)
  function histSumme(r) {
    const gesamt = L.round2(L.num(r.betrag));
    const satz = r.ku ? 0 : L.num(r.ustSatz);
    const netto = r.netto !== '' && r.netto !== null && r.netto !== undefined ? L.round2(L.num(r.netto)) : (satz ? L.round2(gesamt / (1 + satz)) : gesamt);
    return { zeilen: (r.positionen || []).map(p => ({ betrag: L.posBetrag(p) })), netto, ust: L.round2(gesamt - netto), satz, gesamt };
  }
  function reInfo(r) {
    const s = reSumme(r);
    const v = rechnungVoll(r);
    return { s, gesamt: s.gesamt, status: L.rechnungStatus(v, s.gesamt), offen: L.offen(v, s.gesamt), bezahlt: L.bezahlt(r) };
  }
  function angSumme(a) { return L.angebotSummen(aktivePos(angebotVoll(a))); }
  function angBetragText(s) {
    const z = L.angebotSummenZeilen(s);
    return z.map(x => (x[0] === 'Summe monatlich' ? L.eur(x[1]) + ' / Monat' : x[0] === 'Summe jährlich' ? L.eur(x[1]) + ' / Jahr' : L.eur(x[1]))).join(' · ');
  }

  // Prüfung wie Excel-Spalte „Prüfung“ + Kopfdaten
  function pruefen(typ, b) {
    const f = [];
    const k = kundeVon(b.kundeId);
    if (!k) f.push('Bitte einen Kunden auswählen.');
    else if ((k.objekte || []).length > 1 && !b.objekt) f.push('Der Kunde hat mehrere Objekte – bitte eines auswählen.');
    const pos = aktivePos(b);
    if (!pos.length) f.push('Bitte mindestens eine Position erfassen.');
    pos.forEach((p, i) => {
      const n = 'Position ' + (i + 1) + ': ';
      if (!String(p.text || '').trim()) f.push(n + 'Beschreibung fehlt');
      else if (!L.num(p.menge)) f.push(n + 'Menge fehlt');
      else if (!p.einheit) f.push(n + 'Einheit fehlt');
      else if (p.preis === '' || p.preis === null || p.preis === undefined) f.push(n + 'Preis fehlt');
      else if (typ === 'ANG' && !p.intervall) f.push(n + 'Intervall fehlt');
    });
    if (typ === 'RE') {
      if (b.bis && !b.von) f.push('Leistungszeitraum: bitte auch „von“ angeben.');
      if (b.von && b.bis && b.bis < b.von) f.push('Leistungszeitraum: „bis“ liegt vor „von“.');
    }
    return f;
  }

  // ------------------------------------------------------------------ Hilfen UI
  function toast(text, art) {
    $$('.toast').forEach(x => x.parentNode.removeChild(x));
    const t = document.createElement('div');
    t.className = 'toast ' + (art || '');
    t.textContent = text;
    document.body.appendChild(t);
    setTimeout(() => t.classList.add('weg'), 2600);
    setTimeout(() => t.remove(), 3200);
  }
  // ------------------------------------------------------------------ Live-Speicherung
  // Jede Eingabe wird kurz nach dem Tippen sofort dauerhaft gespeichert (IndexedDB). Beim Verlassen der Seite,
  // beim Wechsel in eine andere App und beim Schließen wird ausstehendes sofort gespeichert.
  // Statusanzeige: „Gespeichert“ erst nach erfolgreich abgeschlossenem Speichervorgang.
  let aktiverSpeicher = null;
  function speicherStatus(text, art) {
    let el = document.getElementById('sstatus');
    if (!el) { el = document.createElement('div'); el.id = 'sstatus'; $('#kopf').appendChild(el); }
    el.className = art || '';
    el.textContent = text;
  }
  function autoSpeicher(opt) {
    // opt.pruefen(): null = speicherbar, sonst Text (warum noch nicht gespeichert wird)
    // opt.speichern(): async, speichert dauerhaft · opt.leer: Text, solange noch nichts geändert wurde
    let offen = false, timer = 0, laeuft = null, fehler = false;
    const A = {
      get offen() { return offen; },
      get fehler() { return fehler; },
      aendern() {
        offen = true;
        clearTimeout(timer);
        const grund = opt.pruefen ? opt.pruefen() : null;
        if (grund) { speicherStatus(grund, 'warn'); return; }
        speicherStatus('Änderung wird gespeichert …', 'laeuft');
        timer = setTimeout(() => A.jetzt(), opt.verzoegerung || 600);
      },
      async jetzt() {
        clearTimeout(timer);
        if (laeuft) await laeuft.catch(() => {});
        if (!offen) return true;
        const grund = opt.pruefen ? opt.pruefen() : null;
        if (grund) { speicherStatus(grund, 'warn'); return false; }
        offen = false;
        speicherStatus('Speichert …', 'laeuft');
        laeuft = (async () => opt.speichern())();
        try {
          await laeuft;
          fehler = false;
          speicherStatus('✓ Gespeichert ' + new Date().toTimeString().slice(0, 5), 'ok');
          return true;
        } catch (e) {
          offen = true; fehler = true;
          speicherStatus('Speichern fehlgeschlagen – Änderung NICHT gespeichert', 'rot');
          toast('Speichern fehlgeschlagen: ' + (e && e.message ? e.message : 'unbekannter Fehler'), 'rot');
          return false;
        } finally { laeuft = null; }
      }
    };
    aktiverSpeicher = A;
    speicherStatus(opt.leer || 'Änderungen werden automatisch gespeichert', '');
    seite.verlassen = async () => { await A.jetzt(); if (aktiverSpeicher === A) aktiverSpeicher = null; };
    return A;
  }
  // Wechsel in eine andere App / Schließen: ausstehende Änderung sofort speichern
  document.addEventListener('visibilitychange', () => { if (document.hidden && aktiverSpeicher) aktiverSpeicher.jetzt(); });
  window.addEventListener('pagehide', () => { if (aktiverSpeicher) aktiverSpeicher.jetzt(); });

  function dialog(titel, html, knoepfe) {
    return new Promise(res => {
      const d = document.createElement('div');
      d.className = 'modal';
      d.innerHTML = `<div class="sheet"><h3>${esc(titel)}</h3><div class="sheet-body">${html}</div><div class="sheet-btns">${
        knoepfe.map((k, i) => `<button class="btn ${k.art || ''}" data-i="${i}">${esc(k.text)}</button>`).join('')}</div></div>`;
      document.body.appendChild(d);
      const inp = $('input,textarea,select', d);
      if (inp) setTimeout(() => inp.focus(), 50);
      d.addEventListener('click', e => {
        const b = e.target.closest('button[data-i]');
        if (!b) return;
        const k = knoepfe[Number(b.dataset.i)];
        const werte = {};
        $$('[name]', d).forEach(x => { werte[x.name] = x.type === 'checkbox' ? x.checked : x.value; });
        if (k.pruefe && !k.pruefe(werte, d)) return;
        d.remove();
        res(k.wert === undefined ? null : (k.wert === 'werte' ? werte : k.wert));
      });
    });
  }
  const bestaetigen = (titel, text, ok, gefahr) =>
    dialog(titel, `<p>${text}</p>`, [{ text: 'Abbrechen', wert: false, art: 'hell' }, { text: ok || 'OK', wert: true, art: gefahr ? 'rot' : 'primaer' }]);
  const datumZeit = iso => { const d = new Date(iso); return L.dt(L.iso(d)) + ', ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ' Uhr'; };

  function chip(status) {
    const k = { 'Bezahlt': 'ok', 'Angenommen': 'ok', 'Überfällig': 'rot', 'Abgelehnt': 'rot', 'Teilweise bezahlt': 'warn', 'Offen': 'blau', 'Entwurf': 'grau', 'Storno': 'grau', 'Storniert': 'grau', 'Abgelaufen': 'warn' }[status] || 'grau';
    return `<span class="chip ${k}">${esc(status)}</span>`;
  }
  const ICON = {
    start: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
    re: '<path d="M6 2h9l5 5v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
    ang: '<path d="M4 4h16v16H4z"/><path d="M8 9h8M8 13h8M8 17h4"/>',
    kunden: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-7 7-7s7 3 7 7M16 4a4 4 0 0 1 0 8M22 21c0-3-2-6-5-7"/>',
    mehr: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>'
  };
  const svg = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;

  function seite(titel, inhalt, opt) {
    opt = opt || {};
    const logo = opt.logo && S.logo && S.logo.base64 ? `<span class="kopf-logo"><img src="data:${S.logo.mime || 'image/jpeg'};base64,${S.logo.base64}" alt="Firmenlogo"></span>` : '';
    aktiverSpeicher = null;
    $('#kopf').innerHTML = `${opt.zurueck ? `<a class="zurueck" href="${opt.zurueck}">‹ Zurück</a>` : '<span></span>'}<h1>${esc(titel)}</h1>${opt.rechts || logo || '<span></span>'}`;
    $('#inhalt').innerHTML = inhalt;
    // Aktionsleiste aus dem Inhalt in den festen Rahmenteil #leiste (zwischen Inhalt und Navigation) verschieben
    const leiste = $('#inhalt .leiste'), platz = $('#leiste');
    if (platz) { platz.innerHTML = ''; if (leiste) platz.appendChild(leiste); }
    $('#inhalt').scrollTop = 0;
    window.scrollTo(0, 0);
    const tab = opt.tab || '';
    $$('#tabs a').forEach(a => a.classList.toggle('aktiv', a.dataset.tab === tab));
  }

  // ------------------------------------------------------------------ Backup-Status
  function backupAlterTage() {
    if (!S.meta.letztesBackup) return Infinity;
    return (Date.now() - new Date(S.meta.letztesBackup).getTime()) / 86400000;
  }
  function backupFaellig() {
    const hatDaten = S.rechnungen.length + S.angebote.length + S.kunden.length > 0;
    return hatDaten && (backupAlterTage() > BACKUP_TAGE || S.meta.aenderungen >= BACKUP_AENDERUNGEN);
  }
  function backupText() {
    if (!S.meta.letztesBackup) return 'Noch kein Backup erstellt';
    const t = Math.floor(backupAlterTage());
    return 'Letztes Backup: ' + datumZeit(S.meta.letztesBackup) + (t >= 1 ? ' (vor ' + t + (t === 1 ? ' Tag)' : ' Tagen)') : ' (heute)');
  }
  function backupBanner() {
    if (!backupFaellig()) return '';
    return `<a class="banner warn" href="#/sicherung"><b>Bitte Backup erstellen</b><span>${esc(backupText())}${S.meta.aenderungen ? ' · ' + S.meta.aenderungen + ' Änderungen seitdem' : ''}. Ihre Daten liegen nur auf diesem iPhone.</span></a>`;
  }

  // ------------------------------------------------------------------ Dashboard
  function monatsKandidaten() {
    // je Kunde+Objekt die letzte monatlich wiederkehrende Rechnung; fällig, wenn der Folgemonat bereits begonnen hat
    const serien = {};
    for (const r of S.rechnungen) {
      if (!r.nr || !r.monatlich || r.art === 'storno' || r.storniertDurch) continue;
      const key = r.kundeId + '|' + (r.objekt || '');
      const ref = r.von || r.datum;
      if (!serien[key] || ref > (serien[key].von || serien[key].datum)) serien[key] = r;
    }
    const offeneEntwuerfe = S.rechnungen.filter(r => !r.nr);
    const out = [];
    for (const r of Object.values(serien)) {
      const ref = L.parseIso(r.von || r.datum);
      const naechster = new Date(ref.getFullYear(), ref.getMonth() + 1, 1);
      const ende = new Date(naechster.getFullYear(), naechster.getMonth() + 1, 1);
      if (ende > new Date()) continue;   // Folgemonat noch nicht abgeschlossen
      const von = L.iso(naechster);
      if (S.rechnungen.some(x => x.kundeId === r.kundeId && (x.objekt || '') === (r.objekt || '') && x.von === von && x.art !== 'storno' && !x.storniertDurch)) continue;
      if (offeneEntwuerfe.some(x => x.kundeId === r.kundeId && (x.objekt || '') === (r.objekt || '') && x.von === von)) continue;
      out.push({ r, von });
    }
    return out;
  }

  function dashboard() {
    if (!S.einst) return willkommen();
    const j = new Date().getFullYear();
    const res = S.rechnungen.filter(r => r.nr).map(r => Object.assign({ r }, reInfo(r)));
    const offen = res.filter(x => x.offen > 0);
    const ueber = res.filter(x => x.status === 'Überfällig');
    let einJahr = 0, einMonat = 0;
    const mon = L.heute().slice(0, 7);
    for (const r of S.rechnungen) for (const z of (r.zahlungen || [])) {
      if (L.jahr(z.datum) === j) einJahr += L.num(z.betrag);
      if (z.datum.slice(0, 7) === mon) einMonat += L.num(z.betrag);
    }
    const umsatz = y => L.round2(res.filter(x => L.jahr(x.r.datum) === y).reduce((a, x) => a + x.gesamt, 0));
    const angOffen = S.angebote.filter(a => L.angebotStatus(a) === 'Offen').length;
    const angAnge = S.angebote.filter(a => a.status === 'Angenommen' && L.jahr(a.datum) === j).length;
    const entwuerfe = S.rechnungen.filter(r => !r.nr).length + S.angebote.filter(a => !a.nr).length;
    // Kleinunternehmer-Grenzen
    const ku = S.einst.ku ? kuKarte(j, res, einJahr) : '';
    const kand = monatsKandidaten();
    const monats = kand.length ? `<div class="karte"><div class="k-titel">Monatsrechnungen fällig</div>
      ${kand.map((x, i) => `<div class="listzeile"><div><b>${esc(x.r.kunde.name)}</b><small>${esc(x.r.objekt || '')} · ${L.MONATE[L.parseIso(x.von).getMonth()]} ${x.von.slice(0, 4)}</small></div>
        <button class="btn klein" data-folge="${i}">Entwurf</button></div>`).join('')}
      ${kand.length > 1 ? '<button class="btn hell voll" data-folge="alle">Alle als Entwurf anlegen</button>' : ''}</div>` : '';
    const letzte = S.rechnungen.concat(S.angebote.map(a => Object.assign({ _ang: true }, a)))
      .sort((a, b) => String(b.geaendert || '').localeCompare(String(a.geaendert || ''))).slice(0, 5);
    seite('Übersicht', `
      ${backupBanner()}
      <div class="schnell">
        <a class="btn gross primaer" href="#/rechnung/neu">+ Neue Rechnung</a>
        <a class="btn gross hell" href="#/angebot/neu">+ Neues Angebot</a>
      </div>
      <div class="kacheln">
        <a class="kachel ${ueber.length ? 'rot' : ''}" href="#/rechnungen?f=offen"><small>Offene Rechnungen</small><b>${L.eur(offen.reduce((a, x) => a + x.offen, 0))}</b><span>${offen.length} offen${ueber.length ? ' · ' + ueber.length + ' überfällig' : ''}</span></a>
        <div class="kachel"><small>Einnahmen ${j}</small><b>${L.eur(einJahr)}</b><span>davon dieser Monat ${L.eur(einMonat)}</span></div>
        <a class="kachel" href="#/rechnungen"><small>Rechnungen ${j}</small><b>${L.eur(umsatz(j))}</b><span>${res.filter(x => L.jahr(x.r.datum) === j && x.r.art !== 'storno').length} Rechnung(en)</span></a>
        <a class="kachel" href="#/angebote"><small>Angebote</small><b>${angOffen} offen</b><span>${angAnge} angenommen ${j}</span></a>
      </div>
      ${entwuerfe ? `<a class="banner" href="#/rechnungen?f=entwurf"><b>${entwuerfe} Entwurf/Entwürfe</b><span>noch nicht festgeschrieben</span></a>` : ''}
      ${monats}${ku}
      <div class="karte"><div class="k-titel">Zuletzt bearbeitet</div>
        ${letzte.length ? letzte.map(b => b._ang ? angZeile(b) : reZeile(b)).join('') : '<p class="leer">Noch keine Belege.</p>'}</div>
      <p class="fuss">${esc(backupText())}</p>`, { tab: 'start', logo: true });
    $$('[data-folge]').forEach(b => b.onclick = async () => {
      const liste = b.dataset.folge === 'alle' ? kand : [kand[Number(b.dataset.folge)]];
      let id;
      for (const x of liste) id = await folgeEntwurf(x.r);
      toast(liste.length + ' Entwurf/Entwürfe angelegt');
      gehe(liste.length === 1 ? '#/rechnung/' + id : '#/rechnungen?f=entwurf');
    });
  }

  // Kleinunternehmerregelung (§ 19 UStG): maßgeblich ist der Gesamtumsatz nach vereinnahmten Entgelten.
  // Unterschieden werden Rechnungsvolumen (nach Rechnungsdatum), Zahlungseingänge (brutto) und vereinnahmte Entgelte.
  function kuKarte(j, res, zahlungenJ) {
    const zusatz = y => L.num((S.einst.zusatzUmsatz || {})[y]);
    const entgelte = y => L.round2(res.reduce((a, x) => a + L.vereinnahmt(x.r, x.gesamt, x.s.netto, y), 0) + zusatz(y));
    const p = L.kuPruefung(j, S.einst.gruendungsjahr, entgelte, S.einst.grenzeVorjahr, S.einst.grenzeLfd);
    if (p.art === 'vorGruendung') return '';
    const volumen = L.round2(res.filter(x => L.jahr(x.r.datum) === j).reduce((a, x) => a + x.gesamt, 0));
    const offen = L.round2(res.reduce((a, x) => a + x.offen, 0));
    const balken = (w, g) => `<div class="balken"><i style="width:${Math.min(100, Math.max(0, w / g * 100))}%"></i></div>`;
    let kopf, warn = [];
    if (p.art === 'gruendungsjahr') {
      kopf = `<div class="zeile"><span>Maßgeblicher Umsatz ${j}</span><b>${L.eur(p.lfd)}</b></div>${balken(p.lfd, p.grenzeLfd)}
        <div class="zeile klein"><span>Grenze im Gründungsjahr</span><b>${L.eur(p.grenzeLfd)}</b></div>`;
      if (!p.ok) warn.push(`Die Grenze von ${L.eur(p.grenzeLfd)} im Gründungsjahr ist überschritten. Ab dem Umsatz, mit dem sie überschritten wurde, gilt die Kleinunternehmerregelung nicht mehr – bitte steuerlich prüfen lassen.`);
      else if (p.lfd + offen > p.grenzeLfd) warn.push(`Werden die offenen Rechnungen (${L.eur(offen)}) bezahlt, wird die Grenze von ${L.eur(p.grenzeLfd)} überschritten.`);
    } else {
      kopf = `<div class="zeile"><span>Vorjahr ${p.vorjahr}${p.vorjahrGruendung ? ' (Gründungsjahr)' : ''}</span><b>${L.eur(p.vj)}</b></div>${balken(p.vj, p.grenzeVorjahr)}
        <div class="zeile klein"><span>Vorjahresgrenze</span><b>${L.eur(p.grenzeVorjahr)} ${p.vjOk ? '· eingehalten' : '· überschritten'}</b></div>
        <div class="zeile"><span>Laufendes Jahr ${j}</span><b>${L.eur(p.lfd)}</b></div>${balken(p.lfd, p.grenzeLfd)}
        <div class="zeile klein"><span>Grenze laufendes Jahr</span><b>${L.eur(p.grenzeLfd)}</b></div>`;
      if (!p.vjOk) warn.push(`Der Umsatz ${p.vorjahr} liegt über ${L.eur(p.grenzeVorjahr)}: Für ${j} ist die Kleinunternehmerregelung nicht mehr anwendbar – bitte steuerlich prüfen lassen.`);
      if (!p.lfdOk) warn.push(`Die Grenze von ${L.eur(p.grenzeLfd)} ist ${j} überschritten – ab diesem Umsatz gilt die Regelung nicht mehr.`);
    }
    for (const y of [j - 1, j]) if (zusatz(y) && S.rechnungen.some(r => r.historisch && L.jahr(r.datum) === y))
      warn.push(`Für ${y} sind zusätzlich manuell eingetragene Umsätze (${L.eur(zusatz(y))}) hinterlegt und es gibt importierte Rechnungen. Bitte in den Einstellungen prüfen, dass nichts doppelt gezählt wird.`);
    return `<div class="karte ${p.ok ? '' : 'warnrand'}"><div class="k-titel">Kleinunternehmerregelung ${j}${p.art === 'gruendungsjahr' ? ' · Gründungsjahr' : ''}</div>
      ${kopf}
      <div class="ku-arten klein"><div class="zeile"><span>Rechnungsvolumen ${j}</span><span>${L.eur(volumen)}</span></div>
        <div class="zeile"><span>Zahlungseingänge ${j}</span><span>${L.eur(zahlungenJ)}</span></div>
        <div class="zeile"><span>Offene Forderungen</span><span>${L.eur(offen)}</span></div></div>
      ${warn.map(w => `<p class="rottext klein">${esc(w)}</p>`).join('')}
      <p class="klein grau">Maßgeblich ist der Gesamtumsatz nach vereinnahmten Entgelten (bezahlte Rechnungsbeträge ohne Storno, bei Umsatzsteuer netto)${zusatz(j) || zusatz(j - 1) ? ' einschließlich der in den Einstellungen eingetragenen weiteren Umsätze' : ''}.
        ${S.einst.gruendungsjahr ? '' : ' <a href="#/einstellungen">Gründungsjahr eintragen</a>'}</p></div>`;
  }

  function willkommen() {
    seite('Willkommen', `
      <div class="karte">
        <p>Diese App speichert alle Daten <b>nur auf diesem Gerät</b>. Es gibt keinen Server und keine Cloud.</p>
        <p><b>Erster Start:</b> Importieren Sie Ihre Startdaten-Datei (Unternehmensdaten, Logo, Kunden, Leistungen). Diese Datei liegt nur bei Ihnen und ist nicht Teil der öffentlichen App.</p>
        <button class="btn gross primaer voll" id="imp">Startdaten / Backup importieren</button>
        <button class="btn gross hell voll" id="leer">Ohne Daten beginnen</button>
      </div>
      <div class="karte"><p class="klein">Tipp: Die App zuerst über „Teilen → Zum Home-Bildschirm“ installieren und dann <b>nur noch vom Home-Bildschirm</b> öffnen – Safari und die Home-Bildschirm-App haben getrennte Speicher.</p></div>`);
    $('#imp').onclick = () => importDialog();
    $('#leer').onclick = async () => {
      await DB.setMeta('einstellungen', klon(STANDARD));
      await laden();
      toast('Bitte zuerst die Unternehmensdaten eintragen');
      gehe('#/einstellungen');
    };
  }

  // ------------------------------------------------------------------ Listen
  function reZeile(r) {
    const i = reInfo(r);
    const k = r.nr ? r.kunde : kundeSnap(kundeVon(r.kundeId));
    return `<a class="listzeile" href="#/rechnung/${r.id}"><div><b>${esc(k.name || '–')}</b><small>${esc(r.nr || 'Rechnungsentwurf')} · ${L.dt(r.nr ? r.datum : (r.datum || L.heute()))}${r.historisch ? ' · importiert' : ''}${r.objekt ? ' · ' + esc(r.objekt) : ''}</small></div>
      <div class="rechts"><b>${L.eur(i.gesamt)}</b>${chip(i.status)}</div></a>`;
  }
  function angZeile(a) {
    const s = angSumme(a);
    const k = a.nr ? a.kunde : kundeSnap(kundeVon(a.kundeId));
    return `<a class="listzeile" href="#/angebot/${a.id}"><div><b>${esc(k.name || '–')}</b><small>${esc(a.nr || 'Angebotsentwurf')} · ${L.dt(a.datum || L.heute())}</small></div>
      <div class="rechts"><b>${s.monat ? L.eur(s.monat) + ' / Mon.' : L.eur(s.einmalig)}</b>${chip(L.angebotStatus(a))}</div></a>`;
  }
  function filterLeiste(filter, aktiv, basis) {
    return `<div class="filter">${filter.map(f => `<a href="${basis}?f=${f[0]}" class="${f[0] === aktiv ? 'aktiv' : ''}">${f[1]}</a>`).join('')}</div>`;
  }
  const sortDatum = (a, b) => String(b.datum || '9999').localeCompare(String(a.datum || '9999')) || String(b.nr || '').localeCompare(String(a.nr || ''));
  function rechnungsListe(f) {
    f = f || 'alle';
    let liste = S.rechnungen.slice().sort((a, b) => (!a.nr) - (!b.nr) || sortDatum(a, b));
    liste = liste.filter(r => {
      const st = reInfo(r).status;
      return f === 'alle' || (f === 'offen' && ['Offen', 'Überfällig', 'Teilweise bezahlt'].includes(st)) || (f === 'bezahlt' && st === 'Bezahlt') || (f === 'entwurf' && st === 'Entwurf');
    });
    seite('Rechnungen', `${filterLeiste([['alle', 'Alle'], ['offen', 'Offen'], ['bezahlt', 'Bezahlt'], ['entwurf', 'Entwürfe']], f, '#/rechnungen')}
      <div class="karte liste">${liste.length ? liste.map(reZeile).join('') : '<p class="leer">Keine Rechnungen.</p>'}</div>
      <div class="schnell"><a class="btn gross hell" href="#/scan">Rechnung scannen</a><a class="btn gross hell" href="#/import">PDF importieren</a></div>`,
    { tab: 're', rechts: '<a class="kopf-btn" href="#/rechnung/neu">+ Neu</a>' });
  }
  function angebotsListe(f) {
    f = f || 'alle';
    const liste = S.angebote.slice().sort((a, b) => (!a.nr) - (!b.nr) || sortDatum(a, b)).filter(a => {
      const st = L.angebotStatus(a);
      return f === 'alle' || (f === 'offen' && st === 'Offen') || (f === 'angenommen' && st === 'Angenommen') || (f === 'entwurf' && st === 'Entwurf');
    });
    seite('Angebote', `${filterLeiste([['alle', 'Alle'], ['offen', 'Offen'], ['angenommen', 'Angenommen'], ['entwurf', 'Entwürfe']], f, '#/angebote')}
      <div class="karte liste">${liste.length ? liste.map(angZeile).join('') : '<p class="leer">Keine Angebote.</p>'}</div>`,
    { tab: 'ang', rechts: '<a class="kopf-btn" href="#/angebot/neu">+ Neu</a>' });
  }

  // ------------------------------------------------------------------ Beleg-Editor (Angebot & Rechnung)
  function neuerBeleg(typ) {
    const b = { id: uid(), nr: null, kundeId: '', objekt: '', datum: L.heute(), positionen: [leerePos()], erstellt: new Date().toISOString() };
    if (typ === 'RE') Object.assign(b, { art: 'rechnung', von: '', bis: '', zielEingabe: '', angebotNr: '', hinweis: '', monatlich: false, zahlungen: [] });
    else Object.assign(b, { tage: '', betreff: '', einleitung: '', hinweise: '', status: '' });
    return b;
  }
  function leerePos() { return { leistungId: '', text: '', menge: '', einheit: '', preis: '', intervall: '' }; }

  function editor(typ, beleg, istNeu) {
    const E = klon(beleg);
    const re = typ === 'RE';
    const store = re ? 'rechnungen' : 'angebote';
    let vorherKunde = E.kundeId;
    // Hinweis am Einzelpreis: Kundenpreis aus der Kundenverwaltung
    function preisHinweis(p) {
      const kat = leistungVon(p.leistungId);
      const kp = kat ? L.kundenPreis(kundeVon(E.kundeId), kat) : null;
      if (!kp || kp.quelle !== 'kunde' || p.preis === '' || p.preis === null) return '';
      return Number(p.preis) === kp.preis ? 'Kundenpreis' + (kat.preis !== '' && kat.preis !== null && kat.preis !== undefined ? ' (Standard ' + L.eur(kat.preis) + ')' : '') : 'Kundenpreis wäre ' + L.eur(kp.preis);
    }
    const kOpts = () => '<option value="">– Kunde wählen –</option>' + S.kunden.filter(k => k.aktiv !== false || k.id === E.kundeId)
      .sort((a, b) => a.name.localeCompare(b.name, 'de')).map(k => `<option value="${k.id}" ${k.id === E.kundeId ? 'selected' : ''}>${esc(k.name)}${k.zusatz ? ' · ' + esc(k.zusatz) : ''}</option>`).join('');
    function objOpts() {
      const k = kundeVon(E.kundeId);
      if (!k) return '<option value="">–</option>';
      const liste = (k.objekte || []).map(objektText);
      if (!liste.length && k.strasse) liste.push(objektText({ strasse: k.strasse, plz: k.plz, ort: k.ort }));
      if (E.objekt && !liste.includes(E.objekt)) liste.push(E.objekt);
      return `<option value="">${liste.length > 1 ? '– Objekt wählen –' : '– ohne Objektangabe –'}</option>` +
        liste.map(o => `<option ${o === E.objekt ? 'selected' : ''}>${esc(o)}</option>`).join('');
    }
    function standardObjekt() {
      const k = kundeVon(E.kundeId);
      if (!k) return '';
      if ((k.objekte || []).length === 1) return objektText(k.objekte[0]);
      if (!(k.objekte || []).length && k.strasse) return objektText({ strasse: k.strasse, plz: k.plz, ort: k.ort });
      return '';
    }
    const angOpts = () => '<option value="">– kein Bezug –</option>' + S.angebote.filter(a => a.nr && (!E.kundeId || a.kundeId === E.kundeId))
      .sort(sortDatum).map(a => `<option ${a.nr === E.angebotNr ? 'selected' : ''}>${esc(a.nr)}</option>`).join('');

    const kopf = re ? `
      <label>Rechnungsdatum<input type="date" data-f="datum" value="${esc(E.datum)}"></label>
      <div class="feld"><span class="lbl">Leistungszeitraum</span>
        <div class="zwei"><label>von<input type="date" data-f="von" value="${esc(E.von)}"></label><label>bis<input type="date" data-f="bis" value="${esc(E.bis)}"></label></div>
        <span class="feld-hinweis">„bis“ leer lassen = bis Monatsende</span>
        <div class="mini-btns"><button type="button" class="btn mini" data-zr="vormonat">Vormonat</button><button type="button" class="btn mini" data-zr="monat">Dieser Monat</button><button type="button" class="btn mini" data-zr="keiner">Kein Zeitraum</button></div></div>
      <label>Zahlungsziel in Tagen<input type="number" inputmode="numeric" min="0" max="365" data-f="zielEingabe" value="${esc(E.zielEingabe)}" placeholder="Standard"></label>
      <label>Bezug: Angebot (optional)<select data-f="angebotNr">${angOpts()}</select></label>
      <label>Hinweis auf der Rechnung (optional)<textarea data-f="hinweis" rows="2">${esc(E.hinweis)}</textarea></label>
      <label class="schalter"><input type="checkbox" data-f="monatlich" ${E.monatlich ? 'checked' : ''}><span>Monatlich wiederkehrend (Erinnerung für Folgerechnung)</span></label>`
      : `
      <label>Angebotsdatum<input type="date" data-f="datum" value="${esc(E.datum)}"></label>
      <label>Gültigkeit in Tagen<input type="number" inputmode="numeric" min="1" max="365" data-f="tage" value="${esc(E.tage)}" placeholder="Standard: ${S.einst.gueltigkeit}"></label>
      <label>Betreff<input data-f="betreff" value="${esc(E.betreff)}" placeholder="Angebot über Reinigungsleistungen"></label>
      <label>Einleitungstext<textarea data-f="einleitung" rows="3" placeholder="${esc(S.einst.texte.angEinleitung)}">${esc(E.einleitung)}</textarea></label>
      <label>Individuelle Hinweise / Konditionen<textarea data-f="hinweise" rows="2">${esc(E.hinweise)}</textarea></label>`;

    seite(istNeu ? (re ? 'Neue Rechnung' : 'Neues Angebot') : (re ? 'Rechnungsentwurf' : 'Angebotsentwurf'), `
      <div class="karte form">
        <div class="k-titel">Kunde</div>
        <label>Kunde<select data-f="kundeId" id="kundeSel">${kOpts()}</select></label>
        <a class="link" href="#/kunde/neu?zurueck=${encodeURIComponent(location.hash)}">+ Neuen Kunden anlegen</a>
        <label>Objekt / Leistungsort<select data-f="objekt" id="objSel">${objOpts()}</select></label>
        <div class="klein grau" id="kundeInfo"></div>
      </div>
      <div class="karte form"><div class="k-titel">${re ? 'Rechnungsdaten' : 'Angebotsdaten'}</div>${kopf}</div>
      <div class="k-titel aussen">Positionen</div>
      <div id="posListe"></div>
      <button class="btn gross hell voll" id="posNeu">+ Position hinzufügen</button>
      <div class="karte" id="summen"></div>
      <div id="fehler"></div>
      ${istNeu ? '' : '<button class="btn rot-text voll" id="loeschen">Entwurf löschen</button>'}
      <div class="leiste"><button class="btn hell" id="vorschau">Vorschau</button><button class="btn hell" id="speichern">Speichern</button><button class="btn primaer" id="fest">Festschreiben</button></div>`,
    { zurueck: re ? '#/rechnungen' : '#/angebote', tab: re ? 're' : 'ang', leiste: true });

    let geaendert = false;
    function kundeInfo() {
      const k = kundeVon(E.kundeId);
      const v = re ? rechnungVoll(E) : angebotVoll(E);
      $('#kundeInfo').innerHTML = !k ? '' : esc([k.nr, [k.strasse, [k.plz, k.ort].join(' ')].join(', ')].join(' · ')) + (re ? '<br>Fällig am ' + L.dt(v.faellig) + ' (' + v.ziel + ' Tage)' : '<br>Gültig bis ' + L.dt(v.gueltigBis)) + (k.hinweis ? '<br>Hinweis: ' + esc(k.hinweis) : '');
    }
    function summen() {
      const v = re ? rechnungVoll(E) : angebotVoll(E);
      const pos = aktivePos(v);
      let html;
      if (re) {
        const s = L.rechnungSummen(pos, v.ku !== false, v.ustSatz);
        html = L.rechnungSummenZeilen(s, v.ku !== false).map((z, i, a) => `<div class="zeile ${i === a.length - 1 ? 'gesamt' : ''}"><span>${esc(z[0])}</span><b>${L.eur(z[1])}</b></div>`).join('');
        if (v.ku !== false) html += '<div class="klein grau">Kleinunternehmer: keine Umsatzsteuer (§ 19 UStG)</div>';
      } else {
        const s = L.angebotSummen(pos);
        html = `<div class="zeile"><span>Einmalige Leistungen</span><b>${L.eur(s.einmalig)}</b></div><div class="zeile"><span>Regelmäßig pro Monat</span><b>${L.eur(s.monat)}</b></div><div class="zeile"><span>Regelmäßig pro Jahr</span><b>${L.eur(s.jahr)}</b></div>
          <div class="klein grau">Jahreswert = Betrag × Einsätze pro Jahr · Monatswert = Jahreswert ÷ 12</div>`;
      }
      $('#summen').innerHTML = html;
      $$('.pos').forEach((el, i) => {
        const p = E.positionen[i];
        $('.betrag', el).textContent = L.eur(L.posBetrag(p));
        const ph = $('.preis-hinweis', el); if (ph) ph.textContent = preisHinweis(p);
        const pr = $('.vorschautext', el);
        if (pr) pr.textContent = /\[Monat(sname)?\]/.test(p.text || '') ? '→ ' + (re ? L.platzhalterRechnung(p.text, v.von || v.datum) : L.platzhalterAngebot(p.text)) : '';
      });
      kundeInfo();
    }
    function posHtml(p, i) {
      const lOpts = '<option value="">Freie Position</option>' + S.leistungen.slice().sort((a, b) => a.bezeichnung.localeCompare(b.bezeichnung, 'de'))
        .map(l => `<option value="${l.id}" ${l.id === p.leistungId ? 'selected' : ''}>${esc(l.bezeichnung)}${l.preis !== null && l.preis !== '' ? ' · ' + L.eur(l.preis) : ''}</option>`).join('');
      const eh = L.EINHEITEN.concat(p.einheit && !L.EINHEITEN.includes(p.einheit) ? [p.einheit] : []);
      return `<div class="karte pos form" data-i="${i}">
        <div class="pos-kopf"><b>Position ${i + 1}</b><span><button class="btn mini" data-mv="-1" ${i === 0 ? 'disabled' : ''}>↑</button><button class="btn mini" data-mv="1" ${i === E.positionen.length - 1 ? 'disabled' : ''}>↓</button><button class="btn mini rot-text" data-del>Entfernen</button></span></div>
        <label>Leistung aus Katalog<select data-p="leistungId">${lOpts}</select></label>
        <label>Beschreibung<textarea data-p="text" rows="2">${esc(p.text)}</textarea></label><div class="klein grau vorschautext"></div>
        <div class="drei"><label>Menge<input data-p="menge" inputmode="decimal" value="${esc(p.menge === '' ? '' : L.menge(p.menge))}"></label>
          <label>Einheit<select data-p="einheit"><option value="">–</option>${eh.map(e => `<option ${e === p.einheit ? 'selected' : ''}>${esc(e)}</option>`).join('')}</select></label>
          <label>Einzelpreis €<input data-p="preis" inputmode="decimal" value="${esc(p.preis === '' || p.preis === null ? '' : L.zahl(p.preis, 2))}"></label></div>
        <div class="feld-hinweis preis-hinweis">${esc(preisHinweis(p))}</div>
        ${re ? '' : `<label>Intervall<select data-p="intervall"><option value="">–</option>${L.INTERVALLE.map(x => `<option ${x[0] === p.intervall ? 'selected' : ''}>${x[0]}</option>`).join('')}</select></label>`}
        <div class="zeile"><span>Betrag</span><b class="betrag"></b></div></div>`;
    }
    function posRender() {
      $('#posListe').innerHTML = E.positionen.map(posHtml).join('');
      summen();
    }
    posRender();

    $('#inhalt').addEventListener('input', onEingabe);
    $('#inhalt').addEventListener('change', onEingabe);
    function onEingabe(e) {
      const t = e.target;
      if (!t.dataset.f && !t.dataset.p) return;
      geaendert = true;
      setTimeout(() => auto.aendern(), 0);   // nach Übernahme des Werts in E prüfen/speichern
      if (t.dataset.f) {
        E[t.dataset.f] = t.type === 'checkbox' ? t.checked : t.value;
        if (t.dataset.f === 'kundeId' && e.type === 'change') {
          // Preise aus dem Katalog an den neuen Kunden anpassen – nur, wo der Preis noch dem bisherigen Vorschlag entspricht (manuelle Preise bleiben)
          const vorher = kundeVon(vorherKunde), jetzt = kundeVon(E.kundeId);
          let n = 0;
          for (const p of E.positionen) {
            const l = leistungVon(p.leistungId);
            if (!l) continue;
            const alt = L.kundenPreis(vorher, l), neu = L.kundenPreis(jetzt, l);
            if (p.preis !== '' && Number(p.preis) === Number(alt.preis) && neu.preis !== '' && Number(neu.preis) !== Number(p.preis)) { p.preis = neu.preis; n++; }
          }
          vorherKunde = E.kundeId;
          if (n) { posRender(); toast(n === 1 ? 'Preis an den Kunden angepasst' : n + ' Preise an den Kunden angepasst'); }
          E.objekt = standardObjekt();
          $('#objSel').innerHTML = objOpts();
          if (re) $('[data-f=angebotNr]').innerHTML = angOpts();
        }
        summen();
        return;
      }
      const posEl = t.closest('.pos');
      if (!posEl || !t.dataset.p) return;
      const p = E.positionen[Number(posEl.dataset.i)];
      const k = t.dataset.p;
      if (k === 'menge') p.menge = t.value.trim() === '' ? '' : L.parseZahl(t.value);
      else if (k === 'preis') p.preis = t.value.trim() === '' ? '' : L.parseZahl(t.value);
      else p[k] = t.value;
      if (k === 'leistungId' && e.type === 'change') {
        const l = leistungVon(p.leistungId);
        if (l) {
          const kp = L.kundenPreis(kundeVon(E.kundeId), l);
          Object.assign(p, { text: l.beschreibung || l.bezeichnung, menge: p.menge === '' ? 1 : p.menge, einheit: l.einheit || '', preis: kp.preis });
          if (!re) p.intervall = l.intervall || '';
          const i = Number(posEl.dataset.i);
          posEl.outerHTML = posHtml(p, i);
        }
      }
      summen();
    }
    $('#posListe').addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      const i = Number(b.closest('.pos').dataset.i);
      if (b.dataset.mv) {
        const j = i + Number(b.dataset.mv);
        [E.positionen[i], E.positionen[j]] = [E.positionen[j], E.positionen[i]];
      } else if (b.hasAttribute('data-del')) {
        E.positionen.splice(i, 1);
        if (!E.positionen.length) E.positionen.push(leerePos());
      }
      geaendert = true; auto.aendern();
      posRender();
    });
    $('#posNeu').onclick = () => { E.positionen.push(leerePos()); posRender(); const l = $$('.pos').pop(); l.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
    $$('[data-zr]').forEach(b => b.onclick = () => {
      const h = L.parseIso(E.datum || L.heute());
      if (b.dataset.zr === 'keiner') { E.von = ''; E.bis = ''; }
      else {
        const d = b.dataset.zr === 'vormonat' ? new Date(h.getFullYear(), h.getMonth() - 1, 1) : new Date(h.getFullYear(), h.getMonth(), 1);
        E.von = L.iso(d); E.bis = L.monatsende(E.von);
      }
      $('[data-f=von]').value = E.von; $('[data-f=bis]').value = E.bis;
      geaendert = true; auto.aendern(); summen();
    });
    let abgeschlossen = false;   // nach dem Festschreiben/Löschen wird der Entwurf nicht mehr gespeichert
    async function speichern() {
      if (abgeschlossen) return;
      const db = await DB.hole(store, E.id);
      if (db && db.nr) { abgeschlossen = true; return; }   // inzwischen festgeschrieben → Entwurf nie darüber speichern
      // Leere Zusatzzeilen nicht speichern – E selbst bleibt unverändert (Eingabe läuft evtl. weiter)
      E.geaendert = new Date().toISOString();
      const rec = Object.assign({}, E, { positionen: E.positionen.filter((p, i) => i === 0 || String(p.text || '').trim() || L.num(p.menge) || p.leistungId) });
      await DB.speichere(store, klon(rec));
      await laden();
      geaendert = false;
    }
    const auto = autoSpeicher({
      speichern,
      pruefen: () => (E.kundeId || aktivePos(E).length) ? null : 'Wird gespeichert, sobald ein Kunde oder eine Position eingetragen ist',
      leer: istNeu ? 'Wird automatisch gespeichert' : 'Entwurf gespeichert · Änderungen werden automatisch gespeichert'
    });
    $('#speichern').onclick = async () => {
      if (!auto.offen && !istNeu) { gehe('#/' + (re ? 'rechnung/' : 'angebot/') + E.id); return; }
      if (!(E.kundeId || aktivePos(E).length)) { toast('Noch nichts eingetragen – nichts zu speichern'); gehe(re ? '#/rechnungen' : '#/angebote'); return; }
      auto.aendern();
      if (await auto.jetzt()) gehe('#/' + (re ? 'rechnung/' : 'angebot/') + E.id);
    };
    $('#vorschau').onclick = () => {
      const v = re ? rechnungVoll(E) : angebotVoll(E);
      pdfOeffnen(typ, v);
    };
    $('#fest').onclick = async () => {
      const f = pruefen(typ, E);
      if (f.length) {
        $('#fehler').innerHTML = `<div class="banner rot"><b>Noch nicht vollständig</b><span>${f.map(esc).join('<br>')}</span></div>`;
        $('#fehler').scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      $('#fehler').innerHTML = '';
      auto.aendern();
      if (!await auto.jetzt()) return;
      const ok = await festschreiben(typ, E.id);
      if (ok) abgeschlossen = true;
      if (ok) gehe('#/' + (re ? 'rechnung/' : 'angebot/') + E.id);
    };
    const del = $('#loeschen');
    if (del) del.onclick = async () => {
      if (!await bestaetigen('Entwurf löschen?', 'Der Entwurf wird endgültig gelöscht.', 'Löschen', true)) return;
      geaendert = false; abgeschlossen = true; aktiverSpeicher = null; seite.verlassen = null;
      await DB.loesche(store, E.id); await laden();
      toast('Entwurf gelöscht');
      gehe(re ? '#/rechnungen' : '#/angebote');
    };
  }

  // Nummer vergeben und Beleg unveränderlich speichern
  async function festschreiben(typ, id) {
    const re = typ === 'RE';
    const store = re ? 'rechnungen' : 'angebote';
    const b = klon((re ? S.rechnungen : S.angebote).find(x => x.id === id));
    const v = re ? rechnungVoll(b) : angebotVoll(b);
    const vorhandene = belegteNummern(typ);
    const nr = L.naechsteNummer(typ, v.datum, S.einst, vorhandene);
    if (vorhandene.some(x => L.nrSchluessel(x) === L.nrSchluessel(nr))) { toast('Nummer ' + nr + ' ist bereits vergeben', 'rot'); return false; }
    const summe = re ? L.eur(reSumme(b).gesamt) : angBetragText(angSumme(b));
    const ok = await bestaetigen(re ? 'Rechnung festschreiben?' : 'Angebot festschreiben?',
      `Nummer <b>${esc(nr)}</b> · ${esc(v.kunde.name)} · ${esc(summe)}<br><br>Danach ist der Beleg unveränderlich${re ? ' (Korrektur nur per Storno)' : ''}.`, 'Festschreiben');
    if (!ok) return false;
    const aktuell = (await DB.alle(store)).filter(x => x.nr && x.id !== b.id).map(x => x.nr)   // Kontrolle direkt vor dem Speichern
      .concat(((await DB.meta('nummern')) || {})[typ] || []);
    if (aktuell.some(x => L.nrSchluessel(x) === L.nrSchluessel(nr))) { toast('Nummer ' + nr + ' ist bereits vergeben – bitte erneut festschreiben', 'rot'); await laden(); return false; }
    const fest = Object.assign(v, { nr, festgeschrieben: new Date().toISOString(), geaendert: new Date().toISOString() });
    fest.positionen = aktivePos(fest).map(p => re ? Object.assign({}, p, { vorlage: p.text, text: L.platzhalterRechnung(p.text, fest.von || fest.datum) })
      : Object.assign({}, p, { text: L.platzhalterAngebot(p.text) }));
    if (re) fest.ziel = v.ziel;
    await DB.speichere(store, fest);
    const kreis = re ? 'reKreis' : 'angKreis';
    const j = L.jahr(fest.datum);
    if (j >= Number(S.einst[kreis].jahr)) {
      S.einst[kreis] = { jahr: j, letzte: L.lfdAusNummer(nr, re ? S.einst.rePrefix : S.einst.angPrefix, j) };
      await DB.setMeta('einstellungen', S.einst);
    }
    await laden();
    toast((re ? 'Rechnung ' : 'Angebot ') + nr + ' festgeschrieben', 'ok');
    return true;
  }

  // ------------------------------------------------------------------ PDF teilen / öffnen
  function pdfDatei(typ, v) {
    const bytes = PDF.erstellen(typ, v, pdfCtx());
    return new File([bytes], PDF.dateiname(typ, v), { type: 'application/pdf' });
  }
  async function teilen(datei, titel) {
    if (navigator.canShare && navigator.canShare({ files: [datei] })) {
      try { await navigator.share({ files: [datei], title: titel }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(datei); a.download = datei.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return true;
  }
  async function teilenMehrere(dateien, titel) {
    if (navigator.canShare && navigator.canShare({ files: dateien })) {
      try { await navigator.share({ files: dateien, title: titel }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
    }
    for (const d of dateien) await teilen(d, titel);
    return true;
  }
  function pdfOeffnen(typ, v) {
    const url = URL.createObjectURL(pdfDatei(typ, v));
    const w = window.open(url, '_blank');
    if (!w) location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  }

  // ------------------------------------------------------------------ Detail Rechnung
  function rechnungDetail(r) {
    if (!r.nr) return editor('RE', r, false);
    if (r.historisch) return historischDetail(r);
    const i = reInfo(r);
    const storno = r.art === 'storno';
    const letzte = S.rechnungen.filter(x => x.nr && !x.historisch && L.jahr(x.datum) === L.jahr(r.datum)).sort((a, b) => L.nrSchluessel(b.nr).localeCompare(L.nrSchluessel(a.nr)))[0];
    const darfZurueck = letzte && letzte.id === r.id && !storno && !r.storniertDurch && !(r.zahlungen || []).length;
    seite(r.nr, `
      <div class="karte">
        <div class="zeile"><span class="gross-name">${esc(r.kunde.name)}</span>${chip(i.status)}</div>
        <div class="klein grau">${storno ? 'Stornorechnung zu ' + esc(r.stornoVon) + ' · ' : ''}${L.dt(r.datum)}${r.objekt ? ' · ' + esc(r.objekt) : ''}${r.von ? '<br>Leistungszeitraum ' + L.dt(r.von) + ' – ' + L.dt(r.bis) : ''}</div>
        <div class="zeile gesamt"><span>Gesamtbetrag</span><b>${L.eur(i.gesamt)}</b></div>
        ${storno ? '' : `<div class="zeile"><span>Bezahlt</span><b>${L.eur(i.bezahlt)}</b></div><div class="zeile"><span>Offen</span><b class="${i.offen > 0 ? 'rottext' : ''}">${L.eur(i.offen)}</b></div>
        <div class="klein grau">Fällig am ${L.dt(r.faellig)}${r.storniertDurch ? ' · storniert durch ' + esc(r.storniertDurch) : ''}</div>`}
      </div>
      <div class="schnell">
        <button class="btn gross primaer" id="teilen">PDF teilen</button>
        <button class="btn gross hell" id="ansehen">PDF ansehen</button>
      </div>
      ${storno || r.storniertDurch ? '' : `<div class="karte"><div class="k-titel">Zahlungseingänge</div>
        ${(r.zahlungen || []).length ? r.zahlungen.map((z, k) => `<div class="listzeile"><div><b>${L.eur(z.betrag)}</b><small>${L.dt(z.datum)}${z.notiz ? ' · ' + esc(z.notiz) : ''}</small></div><button class="btn mini rot-text" data-zdel="${k}">Entfernen</button></div>`).join('') : '<p class="leer">Noch keine Zahlung erfasst.</p>'}
        ${i.offen > 0 ? '<button class="btn gross primaer voll" id="zahlung">Zahlung erfassen</button>' : ''}</div>`}
      <div class="karte"><div class="k-titel">Positionen</div>
        ${r.positionen.map((p, k) => `<div class="listzeile"><div><b>${esc(p.text)}</b><small>${L.menge(p.menge)} ${esc(p.einheit)} × ${L.eur(p.preis)}</small></div><b>${L.eur(L.posBetrag(p))}</b></div>`).join('')}</div>
      <div class="karte aktionen"><div class="k-titel">Weitere Aktionen</div>
        ${storno ? '' : '<button class="btn hell voll" id="kopie">Kopie für Folgemonat (Entwurf)</button>'}
        ${storno || r.storniertDurch ? '' : '<button class="btn hell voll rot-text" id="storno">Rechnung stornieren</button>'}
        ${darfZurueck ? '<button class="btn hell voll rot-text" id="zurueck">Letzte Rechnung zurücknehmen</button><p class="klein grau">Nur für versehentlich festgeschriebene Rechnungen, die noch nicht versendet wurden: Die Rechnung wird wieder zum Entwurf und die Nummer wird erneut vergeben.</p>' : ''}
      </div>`, { zurueck: '#/rechnungen', tab: 're' });
    $('#teilen').onclick = () => teilen(pdfDatei('RE', r), r.nr);
    $('#ansehen').onclick = () => pdfOeffnen('RE', r);
    const z = $('#zahlung');
    if (z) z.onclick = async () => {
      const w = await dialog('Zahlung erfassen', `<label>Betrag €<input name="betrag" inputmode="decimal" value="${L.zahl(i.offen, 2)}"></label>
        <label>Datum<input name="datum" type="date" value="${L.heute()}"></label><label>Notiz (optional)<input name="notiz"></label>`,
      [{ text: 'Abbrechen', art: 'hell' }, { text: 'Speichern', art: 'primaer', wert: 'werte', pruefe: x => L.parseZahl(x.betrag) > 0 && !!x.datum }]);
      if (!w) return;
      const neu = klon(r);
      neu.zahlungen = (neu.zahlungen || []).concat({ datum: w.datum, betrag: L.round2(L.parseZahl(w.betrag)), notiz: w.notiz });
      neu.geaendert = new Date().toISOString();
      await DB.speichere('rechnungen', neu); await laden();
      toast('Zahlung gespeichert', 'ok'); route();
    };
    $$('[data-zdel]').forEach(b => b.onclick = async () => {
      if (!await bestaetigen('Zahlung entfernen?', 'Die Zahlung wird aus der Rechnung entfernt.', 'Entfernen', true)) return;
      const neu = klon(r); neu.zahlungen.splice(Number(b.dataset.zdel), 1);
      await DB.speichere('rechnungen', neu); await laden(); route();
    });
    const kp = $('#kopie');
    if (kp) kp.onclick = async () => { const id = await folgeEntwurf(r); gehe('#/rechnung/' + id); };
    const st = $('#storno');
    if (st) st.onclick = async () => {
      const nr = L.naechsteNummer('RE', L.heute(), S.einst, belegteNummern('RE'));
      if (!await bestaetigen('Rechnung stornieren?', `Es wird die Stornorechnung <b>${esc(nr)}</b> mit negativen Beträgen erstellt. Dieser Vorgang ist endgültig.`, 'Stornieren', true)) return;
      const s = klon(r);
      Object.assign(s, { id: uid(), nr, art: 'storno', datum: L.heute(), faellig: L.heute(), stornoVon: r.nr, stornoVonDatum: r.datum, zahlungen: [], monatlich: false,
        hinweis: '', festgeschrieben: new Date().toISOString(), geaendert: new Date().toISOString(),
        positionen: r.positionen.map(p => Object.assign({}, p, { preis: -L.num(p.preis) })) });
      const o = klon(r); o.storniertDurch = nr; o.geaendert = new Date().toISOString();
      if ((((await DB.meta('nummern')) || {}).RE || []).concat((await DB.alle('rechnungen')).map(x => x.nr)).some(x => x && L.nrSchluessel(x) === L.nrSchluessel(nr))) { toast('Nummer ' + nr + ' ist bereits vergeben', 'rot'); await laden(); return; }
      await DB.speichereMehrere('rechnungen', [s, o]);   // Stornorechnung und Original in EINEM Vorgang
      const j = L.jahr(s.datum);
      if (j >= Number(S.einst.reKreis.jahr)) { S.einst.reKreis = { jahr: j, letzte: L.lfdAusNummer(nr, S.einst.rePrefix, j) }; await DB.setMeta('einstellungen', S.einst); }
      await laden(); toast('Stornorechnung ' + nr + ' erstellt', 'ok');
      gehe('#/rechnung/' + s.id);
    };
    const zr = $('#zurueck');
    if (zr) zr.onclick = async () => {
      const w = await dialog('Rechnung zurücknehmen?', `<p>Die Rechnung <b>${esc(r.nr)}</b> wird wieder zum Entwurf, die Nummer wird freigegeben. Bereits versendete Rechnungen bitte stattdessen <b>stornieren</b>.</p><label>Zur Bestätigung die Rechnungsnummer eingeben<input name="nr" autocomplete="off"></label>`,
        [{ text: 'Abbrechen', art: 'hell' }, { text: 'Zurücknehmen', art: 'rot', wert: 'werte', pruefe: x => x.nr.trim().toUpperCase() === r.nr.toUpperCase() }]);
      if (!w) return;
      const e = klon(r);
      const k = S.kunden.find(x => x.nr === r.kunde.nr);
      Object.assign(e, { nr: null, kundeId: k ? k.id : e.kundeId, festgeschrieben: null, geaendert: new Date().toISOString(),
        positionen: r.positionen.map(p => Object.assign({}, p, { text: p.vorlage || p.text })) });
      for (const x of ['kunde', 'firma', 'texte', 'ku', 'ustSatz', 'faellig', 'ziel', 'ref', 'zeitraum']) delete e[x];
      await DB.speichere('rechnungen', e, { nrFrei: r.nr });   // Nummer wird im selben Vorgang freigegeben
      const j = L.jahr(r.datum), lfd = L.lfdAusNummer(r.nr, S.einst.rePrefix, j);
      if (Number(S.einst.reKreis.jahr) === j && Number(S.einst.reKreis.letzte) === lfd) { S.einst.reKreis.letzte = lfd - 1; await DB.setMeta('einstellungen', S.einst); }
      await laden(); toast('Rechnung ist wieder ein Entwurf');
      gehe('#/rechnung/' + e.id);
    };
  }

  async function folgeEntwurf(r) {
    const ref = L.parseIso(r.von || r.datum);
    const von = L.iso(new Date(ref.getFullYear(), ref.getMonth() + 1, 1));
    const k = S.kunden.find(x => x.id === r.kundeId) || S.kunden.find(x => r.kunde && x.nr === r.kunde.nr);
    const e = neuerBeleg('RE');
    Object.assign(e, { kundeId: k ? k.id : '', objekt: r.objekt || '', von: r.von ? von : '', bis: r.von ? L.monatsende(von) : '', zielEingabe: r.zielEingabe || '',
      angebotNr: r.angebotNr || '', monatlich: !!r.monatlich, geaendert: new Date().toISOString(),
      positionen: r.positionen.map(p => ({ leistungId: p.leistungId || '', text: p.vorlage || p.text, menge: p.menge, einheit: p.einheit, preis: Math.abs(L.num(p.preis)), intervall: '' })) });
    await DB.speichere('rechnungen', e); await laden();
    return e.id;
  }

  // ------------------------------------------------------------------ Detail Angebot
  function angebotDetail(a) {
    if (!a.nr) return editor('ANG', a, false);
    const s = angSumme(a);
    const st = L.angebotStatus(a);
    seite(a.nr, `
      <div class="karte"><div class="zeile"><span class="gross-name">${esc(a.kunde.name)}</span>${chip(st)}</div>
        <div class="klein grau">${L.dt(a.datum)} · gültig bis ${L.dt(a.gueltigBis)}${a.objekt ? ' · ' + esc(a.objekt) : ''}</div>
        ${L.angebotSummenZeilen(s).map((z, i, x) => `<div class="zeile ${i === x.length - 1 ? 'gesamt' : ''}"><span>${esc(z[0])}</span><b>${L.eur(z[1])}</b></div>`).join('')}</div>
      <div class="schnell"><button class="btn gross primaer" id="teilen">PDF teilen</button><button class="btn gross hell" id="ansehen">PDF ansehen</button></div>
      <div class="karte"><div class="k-titel">Status</div><div class="seg">${['Offen', 'Angenommen', 'Abgelehnt'].map(x => `<button class="btn ${(a.status || 'Offen') === x ? 'primaer' : 'hell'}" data-st="${x}">${x}</button>`).join('')}</div></div>
      <div class="karte"><div class="k-titel">Positionen</div>${a.positionen.map((p, i) => `<div class="listzeile"><div><b>${esc(p.text)}</b><small>${L.menge(p.menge)} ${esc(p.einheit)} × ${L.eur(p.preis)} · ${esc(p.intervall)}</small></div><b>${L.eur(s.zeilen[i].betrag)}</b></div>`).join('')}</div>
      <div class="karte aktionen"><div class="k-titel">Weitere Aktionen</div>
        <button class="btn hell voll" id="zuRe">Rechnung aus Angebot erstellen</button>
        <button class="btn hell voll" id="kopie">Als neues Angebot kopieren</button></div>`, { zurueck: '#/angebote', tab: 'ang' });
    $('#teilen').onclick = () => teilen(pdfDatei('ANG', a), a.nr);
    $('#ansehen').onclick = () => pdfOeffnen('ANG', a);
    $$('[data-st]').forEach(b => b.onclick = async () => {
      const n = klon(a); n.status = b.dataset.st === 'Offen' ? '' : b.dataset.st; n.geaendert = new Date().toISOString();
      await DB.speichere('angebote', n); await laden(); route();
    });
    const k = () => S.kunden.find(x => x.id === a.kundeId) || S.kunden.find(x => x.nr === a.kunde.nr);
    $('#zuRe').onclick = async () => {
      const e = neuerBeleg('RE');
      Object.assign(e, { kundeId: k() ? k().id : '', objekt: a.objekt || '', angebotNr: a.nr, geaendert: new Date().toISOString(),
        positionen: a.positionen.map(p => ({ leistungId: p.leistungId || '', text: p.text, menge: p.menge, einheit: p.einheit, preis: p.preis, intervall: '' })) });
      await DB.speichere('rechnungen', e); await laden();
      gehe('#/rechnung/' + e.id);
    };
    $('#kopie').onclick = async () => {
      const e = neuerBeleg('ANG');
      Object.assign(e, { kundeId: k() ? k().id : '', objekt: a.objekt || '', betreff: a.betreff === 'Angebot über Reinigungsleistungen' ? '' : a.betreff, hinweise: a.hinweise || '', geaendert: new Date().toISOString(),
        positionen: a.positionen.map(p => ({ leistungId: p.leistungId || '', text: p.text, menge: p.menge, einheit: p.einheit, preis: p.preis, intervall: p.intervall })) });
      await DB.speichere('angebote', e); await laden();
      gehe('#/angebot/' + e.id);
    };
  }

  // ------------------------------------------------------------------ Kunden
  function kundenListe() {
    const liste = S.kunden.slice().sort((a, b) => (a.aktiv === false) - (b.aktiv === false) || a.name.localeCompare(b.name, 'de'));
    seite('Kunden', `<input class="suche" id="suche" type="search" placeholder="Suchen …">
      <div class="karte liste" id="kl">${liste.map(k => `<a class="listzeile" href="#/kunde/${k.id}" data-s="${esc((k.name + ' ' + k.zusatz + ' ' + k.ort + ' ' + k.nr + ' ' + (k.ansprechpartner || []).map(a => a.name + ' ' + (a.funktion || '')).join(' ')).toLowerCase())}">
        <div><b>${esc(k.name)}${k.aktiv === false ? ' (inaktiv)' : ''}</b><small>${esc(k.nr)}${k.zusatz ? ' · ' + esc(k.zusatz) : ''} · ${esc([k.strasse, k.ort].filter(Boolean).join(', '))}</small></div>
        <span class="grau">${(k.objekte || []).length ? (k.objekte.length + ' Objekt' + (k.objekte.length > 1 ? 'e' : '')) : ''}</span></a>`).join('') || '<p class="leer">Noch keine Kunden.</p>'}</div>`,
    { tab: 'kunden', rechts: '<a class="kopf-btn" href="#/kunde/neu">+ Neu</a>' });
    $('#suche').oninput = e => { const q = e.target.value.toLowerCase(); $$('#kl .listzeile').forEach(z => { z.style.display = z.dataset.s.includes(q) ? '' : 'none'; }); };
  }
  function naechsteKundenNr() {
    const max = S.kunden.reduce((m, k) => Math.max(m, Number(String(k.nr).replace(/\D/g, '')) || 0), 0);
    return 'K-' + String(max + 1).padStart(4, '0');
  }
  function kundeEditor(k, zurueck) {
    const neu = !k;
    const K = neu ? { id: uid(), nr: naechsteKundenNr(), name: '', zusatz: '', anrede: '', strasse: '', plz: '', ort: '', mail: '', tel: '', art: '', ziel: '', hinweis: '', aktiv: true, objekte: [], ansprechpartner: [], preise: [] } : klon(k);
    if (!Array.isArray(K.ansprechpartner)) K.ansprechpartner = [];
    if (!Array.isArray(K.preise)) K.preise = [];
    const belege = neu ? [] : S.rechnungen.filter(r => r.kundeId === K.id || (r.kunde && r.kunde.nr === K.nr)).map(reZeile)
      .concat(S.angebote.filter(a => a.kundeId === K.id || (a.kunde && a.kunde.nr === K.nr)).map(angZeile));
    const f = (key, label, typ, extra) => `<label>${label}<input data-k="${key}" type="${typ || 'text'}" value="${esc(K[key])}" ${extra || ''}></label>`;
    seite(neu ? 'Neuer Kunde' : K.name, `
      <div class="karte form"><div class="k-titel">${esc(K.nr)}</div>
        ${f('name', 'Name / Firma *')}${f('zusatz', 'Zusatz / Ansprechpartner')}
        <label>Anrede (für Angebote)<select data-k="anrede">${['', 'Herr', 'Frau'].map(x => `<option value="${x}" ${x === K.anrede ? 'selected' : ''}>${x || 'Sehr geehrte Damen und Herren'}</option>`).join('')}</select></label>
        ${f('strasse', 'Straße und Hausnummer')}<div class="zwei">${f('plz', 'PLZ', 'text', 'inputmode="numeric"')}${f('ort', 'Ort')}</div>
        ${f('tel', 'Telefon', 'tel')}${f('mail', 'E-Mail', 'email')}
        <div class="zwei">${f('art', 'Kundenart', 'text', 'list="arten"')}${f('ziel', 'Zahlungsziel (Tage)', 'number', 'inputmode="numeric" placeholder="Standard"')}</div>
        <datalist id="arten">${['Privat', 'Gewerbe', 'Arztpraxis', 'Hausverwaltung', 'Eigentümergemeinschaft', 'Öffentliche Einrichtung', 'Sonstige'].map(x => `<option>${x}</option>`).join('')}</datalist>
        <label>Interner Hinweis<textarea data-k="hinweis" rows="2">${esc(K.hinweis)}</textarea></label>
        <label class="schalter"><input type="checkbox" data-k="aktiv" ${K.aktiv !== false ? 'checked' : ''}><span>Aktiv (in Auswahllisten anzeigen)</span></label>
      </div>
      <div class="k-titel aussen">Objekte / Leistungsorte</div>
      <div id="objekte"></div>
      <button class="btn hell voll" id="objNeu">+ Objekt hinzufügen</button>
      <div class="k-titel aussen">Ansprechpartner</div>
      <div id="ansprech"></div>
      <button class="btn hell voll" id="apNeu">+ Ansprechpartner hinzufügen</button>
      <div class="k-titel aussen">Kundenpreise</div>
      <div id="kpreise"></div>
      <button class="btn hell voll" id="kpNeu">+ Kundenpreis hinzufügen</button>
      ${belege.length ? `<div class="karte liste"><div class="k-titel">Belege</div>${belege.join('')}</div>` : ''}
      ${neu || belege.length ? '' : '<button class="btn rot-text voll" id="kdel">Kunde löschen</button>'}
      <div class="leiste"><button class="btn primaer voll" id="ksave">Fertig</button></div>`, { zurueck: zurueck || '#/kunden', tab: 'kunden', leiste: true });
    function objRender() {
      $('#objekte').innerHTML = K.objekte.map((o, i) => `<div class="karte form" data-o="${i}"><div class="pos-kopf"><b>Objekt ${i + 1}</b><button class="btn mini rot-text" data-odel="${i}">Entfernen</button></div>
        <label>Bezeichnung (optional)<input data-ok="bezeichnung" value="${esc(o.bezeichnung)}"></label><label>Straße<input data-ok="strasse" value="${esc(o.strasse)}"></label>
        <div class="zwei"><label>PLZ<input data-ok="plz" inputmode="numeric" value="${esc(o.plz)}"></label><label>Ort<input data-ok="ort" value="${esc(o.ort)}"></label></div>
        <label>Hinweis<input data-ok="hinweis" value="${esc(o.hinweis)}"></label></div>`).join('') || '<p class="klein grau aussen">Kein Objekt hinterlegt – auf Belegen wird dann die Kundenanschrift als Objekt vorgeschlagen.</p>';
    }
    objRender();
    function apRender() {
      $('#ansprech').innerHTML = K.ansprechpartner.map((a, i) => `<div class="karte form" data-a="${i}"><div class="pos-kopf"><b class="ap-titel">${esc(a.name) || 'Ansprechpartner ' + (i + 1)}</b><button class="btn mini rot-text" data-adel="${i}">Entfernen</button></div>
        <div class="zwei"><label>Name<input data-ak="name" value="${esc(a.name)}"></label><label>Funktion<input data-ak="funktion" value="${esc(a.funktion)}" placeholder="z. B. Praxismanagerin"></label></div>
        <div class="zwei"><label>Telefon<input data-ak="tel" type="tel" value="${esc(a.tel)}"></label><label>E-Mail<input data-ak="mail" type="email" value="${esc(a.mail)}"></label></div>
        <label>Notizen<textarea data-ak="notiz" rows="2">${esc(a.notiz)}</textarea></label>
        <div class="ap-aktionen">${apAktionen(a)}</div></div>`).join('')
        || '<p class="klein grau aussen">Noch kein Ansprechpartner hinterlegt.</p>';
    }
    // Anrufen / E-Mail öffnen nur die Telefon- bzw. Mail-App des Geräts – es wird nichts automatisch gesendet
    function apAktionen(a) {
      return a.tel || a.mail ? `<div class="schnell">${a.tel ? `<a class="btn hell" href="tel:${esc(String(a.tel).replace(/[^\d+]/g, ''))}">Anrufen</a>` : ''}${a.mail ? `<a class="btn hell" href="mailto:${esc(a.mail)}">E-Mail schreiben</a>` : ''}</div>` : '';
    }
    // nur Titel und Knöpfe aktualisieren – Eingabefelder nicht neu aufbauen (Fokus bleibt erhalten)
    function apKopf(i) {
      const el = $(`#ansprech [data-a="${i}"]`), a = K.ansprechpartner[i];
      if (!el || !a) return;
      $('.ap-titel', el).textContent = a.name || 'Ansprechpartner ' + (i + 1);
      $('.ap-aktionen', el).innerHTML = apAktionen(a);
    }
    const lSort = () => S.leistungen.slice().sort((a, b) => a.bezeichnung.localeCompare(b.bezeichnung, 'de'));
    function kpRender() {
      $('#kpreise').innerHTML = K.preise.map((x, i) => {
        const l = leistungVon(x.leistungId);
        const opts = '<option value="">– Leistung wählen –</option>' + lSort().map(l2 => `<option value="${l2.id}" ${l2.id === x.leistungId ? 'selected' : ''} ${l2.id !== x.leistungId && K.preise.some(y => y.leistungId === l2.id) ? 'disabled' : ''}>${esc(l2.bezeichnung)}</option>`).join('')
          + (x.leistungId && !l ? `<option value="${esc(x.leistungId)}" selected>(Leistung gelöscht)</option>` : '');
        return `<div class="karte form" data-pr="${i}"><div class="pos-kopf"><b>Kundenpreis ${i + 1}</b><button class="btn mini rot-text" data-prdel="${i}">Entfernen</button></div>
          <label>Leistung<select data-pk="leistungId">${opts}</select></label>
          <div class="zwei"><label>Preis für diesen Kunden €<input data-pk="preis" inputmode="decimal" value="${x.preis === '' || x.preis === null || x.preis === undefined ? '' : esc(L.zahl(x.preis, 2))}"></label>
          <label>Standardpreis<input value="${l && l.preis !== '' && l.preis !== null && l.preis !== undefined ? esc(L.eur(l.preis)) + (l.einheit ? ' / ' + esc(l.einheit) : '') : '–'}" disabled></label></div></div>`;
      }).join('') || '<p class="klein grau aussen">Keine Kundenpreise – es gelten die Standardpreise aus dem Leistungskatalog. Hinterlegte Kundenpreise werden in neuen Angeboten und Rechnungen automatisch vorgeschlagen und bleiben dort änderbar.</p>';
    }
    apRender(); kpRender();
    let gespeichert = !neu;
    const auto = autoSpeicher({
      pruefen: () => K.name.trim() ? null : 'Wird gespeichert, sobald ein Name eingetragen ist',
      leer: neu ? 'Wird automatisch gespeichert' : 'Änderungen werden automatisch gespeichert',
      speichern: async () => {
        const rec = klon(K);
        rec.objekte = rec.objekte.filter(o => o.strasse || o.bezeichnung || o.plz || o.ort || o.hinweis);
        rec.ansprechpartner = rec.ansprechpartner.filter(a => [a.name, a.funktion, a.tel, a.mail, a.notiz].some(v => String(v || '').trim()));
        rec.preise = rec.preise.filter(x => x.leistungId && x.preis !== '' && x.preis !== null && !isNaN(Number(x.preis)));
        await DB.speichere('kunden', rec); await laden(); gespeichert = true;
      }
    });
    $('#inhalt').addEventListener('input', e => {
      const t = e.target;
      if (t.dataset.k) K[t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value;
      else if (t.dataset.ok) K.objekte[Number(t.closest('[data-o]').dataset.o)][t.dataset.ok] = t.value;
      else if (t.dataset.ak) K.ansprechpartner[Number(t.closest('[data-a]').dataset.a)][t.dataset.ak] = t.value;
      else if (t.dataset.pk === 'preis') { const v = t.value.trim(); K.preise[Number(t.closest('[data-pr]').dataset.pr)].preis = v === '' ? '' : L.round2(L.parseZahl(v)); }
      else return;
      auto.aendern();
    });
    $('#inhalt').addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.k) { K[t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value; auto.aendern(); }
      else if (t.dataset.pk === 'leistungId') {
        const x = K.preise[Number(t.closest('[data-pr]').dataset.pr)];
        x.leistungId = t.value;
        const l = leistungVon(t.value);
        if (l && (x.preis === '' || x.preis === null) && l.preis !== '' && l.preis !== null && l.preis !== undefined) x.preis = Number(l.preis);
        kpRender(); auto.aendern();
      } else if (t.dataset.ak) apKopf(Number(t.closest('[data-a]').dataset.a));
    });
    $('#apNeu').onclick = () => { K.ansprechpartner.push({ id: uid(), name: '', funktion: '', tel: '', mail: '', notiz: '' }); apRender(); const l = $$('#ansprech [data-a]').pop(); if (l) l.querySelector('input').focus(); };
    $('#kpNeu').onclick = () => { K.preise.push({ leistungId: '', preis: '' }); kpRender(); };
    $('#ansprech').addEventListener('click', async e => {
      const b = e.target.closest('[data-adel]'); if (!b) return;
      if (!await bestaetigen('Ansprechpartner entfernen?', '', 'Entfernen', true)) return;
      K.ansprechpartner.splice(Number(b.dataset.adel), 1); apRender(); auto.aendern();
    });
    $('#kpreise').addEventListener('click', async e => {
      const b = e.target.closest('[data-prdel]'); if (!b) return;
      if (!await bestaetigen('Kundenpreis entfernen?', 'Danach gilt wieder der Standardpreis. Bestehende Belege bleiben unverändert.', 'Entfernen', true)) return;
      K.preise.splice(Number(b.dataset.prdel), 1); kpRender(); auto.aendern();
    });
    $('#objNeu').onclick = () => { K.objekte.push({ id: uid(), bezeichnung: '', strasse: '', plz: '', ort: '', hinweis: '' }); objRender(); };
    $('#objekte').addEventListener('click', async e => {
      const b = e.target.closest('[data-odel]');
      if (!b) return;
      if (!await bestaetigen('Objekt entfernen?', 'Bereits festgeschriebene Belege behalten ihre Objektangabe.', 'Entfernen', true)) return;
      K.objekte.splice(Number(b.dataset.odel), 1); objRender(); auto.aendern();
    });
    $('#ksave').onclick = async () => {
      if (!K.name.trim()) {
        if (!gespeichert) { toast('Bitte einen Namen eingeben', 'rot'); return; }
        toast('Der Name darf nicht leer sein', 'rot'); return;
      }
      auto.aendern();
      if (!await auto.jetzt()) return;
      toast('Kunde gespeichert', 'ok');
      gehe(zurueck || '#/kunden');
    };
    const kd = $('#kdel');
    if (kd) kd.onclick = async () => {
      if (!await bestaetigen('Kunde löschen?', `<b>${esc(K.name)}</b> wird endgültig gelöscht.`, 'Löschen', true)) return;
      aktiverSpeicher = null; seite.verlassen = null;
      await DB.loesche('kunden', K.id); await laden(); gehe('#/kunden');
    };
  }

  // ------------------------------------------------------------------ Leistungen
  function leistungsListe() {
    const liste = S.leistungen.slice().sort((a, b) => (a.kategorie || '').localeCompare(b.kategorie || '', 'de') || a.bezeichnung.localeCompare(b.bezeichnung, 'de'));
    seite('Leistungen', `<div class="karte liste">${liste.map(l => `<a class="listzeile" href="#/leistung/${l.id}"><div><b>${esc(l.bezeichnung)}</b><small>${esc(l.kategorie || '')} · ${esc(l.einheit)} · ${esc(l.intervall || '')}</small></div>
      <b class="${l.preis === null || l.preis === '' ? 'rottext' : ''}">${l.preis === null || l.preis === '' ? 'Preis fehlt' : L.eur(l.preis)}</b></a>`).join('') || '<p class="leer">Noch keine Leistungen.</p>'}</div>`,
    { zurueck: '#/mehr', tab: 'mehr', rechts: '<a class="kopf-btn" href="#/leistung/neu">+ Neu</a>' });
  }
  function leistungEditor(l) {
    const neu = !l;
    const nr = 'L-' + String(S.leistungen.reduce((m, x) => Math.max(m, Number(String(x.nr).replace(/\D/g, '')) || 0), 0) + 1).padStart(3, '0');
    const X = neu ? { id: uid(), nr, kategorie: '', bezeichnung: '', beschreibung: '', einheit: 'Psch.', preis: '', intervall: 'einmalig', intern: '' } : klon(l);
    seite(neu ? 'Neue Leistung' : X.bezeichnung, `<div class="karte form"><div class="k-titel">${esc(X.nr)}</div>
      <label>Bezeichnung (Auswahlliste) *<input data-x="bezeichnung" value="${esc(X.bezeichnung)}"></label>
      <label>Text auf Angebot/Rechnung<textarea data-x="beschreibung" rows="3">${esc(X.beschreibung)}</textarea></label>
      <p class="klein grau">Platzhalter für Rechnungen: <b>[Monat]</b> → z. B. 11/2026 · <b>[Monatsname]</b> → z. B. November 2026 (Leistungsmonat). Im Angebot werden sie ausgeblendet.</p>
      <label>Kategorie<input data-x="kategorie" list="kats" value="${esc(X.kategorie)}"></label>
      <datalist id="kats">${['Büroreinigung', 'Praxisreinigung', 'Unterhaltsreinigung', 'Treppenhausreinigung', 'Sanitärreinigung', 'Glasreinigung', 'Grundreinigung', 'Bodenreinigung', 'Sonderleistung'].map(x => `<option>${x}</option>`).join('')}</datalist>
      <div class="zwei"><label>Einheit<select data-x="einheit">${L.EINHEITEN.concat(L.EINHEITEN.includes(X.einheit) ? [] : [X.einheit]).map(e => `<option ${e === X.einheit ? 'selected' : ''}>${esc(e)}</option>`).join('')}</select></label>
        <label>Standardpreis €<input data-x="preis" inputmode="decimal" value="${X.preis === null || X.preis === '' ? '' : L.zahl(X.preis, 2)}" placeholder="leer = je Beleg"></label></div>
      <label>Intervall (für Angebote)<select data-x="intervall">${L.INTERVALLE.map(x => `<option ${x[0] === X.intervall ? 'selected' : ''}>${x[0]}</option>`).join('')}</select></label>
      <label>Interne Notiz<textarea data-x="intern" rows="2">${esc(X.intern)}</textarea></label></div>
      ${neu ? '' : '<button class="btn rot-text voll" id="ldel">Leistung löschen</button>'}
      <div class="leiste"><button class="btn primaer voll" id="lsave">Fertig</button></div>`, { zurueck: '#/leistungen', tab: 'mehr', leiste: true });
    const auto = autoSpeicher({
      pruefen: () => X.bezeichnung.trim() ? null : 'Wird gespeichert, sobald eine Bezeichnung eingetragen ist',
      leer: neu ? 'Wird automatisch gespeichert' : 'Änderungen werden automatisch gespeichert',
      speichern: async () => { await DB.speichere('leistungen', klon(X)); await laden(); }
    });
    const set = e => { const t = e.target; if (!t.dataset.x) return; X[t.dataset.x] = t.dataset.x === 'preis' ? (t.value.trim() === '' ? null : L.parseZahl(t.value)) : t.value; auto.aendern(); };
    $('#inhalt').addEventListener('input', set); $('#inhalt').addEventListener('change', set);
    $('#lsave').onclick = async () => {
      if (!X.bezeichnung.trim()) { toast('Bitte eine Bezeichnung eingeben', 'rot'); return; }
      auto.aendern();
      if (!await auto.jetzt()) return;
      toast('Leistung gespeichert', 'ok'); gehe('#/leistungen');
    };
    const d = $('#ldel');
    if (d) d.onclick = async () => {
      if (!await bestaetigen('Leistung löschen?', 'Bestehende Belege bleiben unverändert.', 'Löschen', true)) return;
      aktiverSpeicher = null; seite.verlassen = null;
      await DB.loesche('leistungen', X.id); await laden(); gehe('#/leistungen');
    };
  }

  // ------------------------------------------------------------------ Mehr / Einstellungen
  function mehr() {
    seite('Mehr', `${backupBanner()}<div class="karte liste">
      <a class="listzeile" href="#/leistungen"><div><b>Leistungen</b><small>Reinigungsleistungen und Standardpreise</small></div><span>›</span></a>
      <a class="listzeile" href="#/import"><div><b>Bestehende Rechnungen importieren</b><small>Bereits geschriebene Rechnungen (PDF) übernehmen</small></div><span>›</span></a>
      <a class="listzeile" href="#/einstellungen"><div><b>Einstellungen</b><small>Unternehmen, Logo, Bank, Steuer, Nummern, Texte</small></div><span>›</span></a>
      <a class="listzeile" href="#/sicherung"><div><b>Datensicherung</b><small>${esc(backupText())}</small></div><span>›</span></a>
      <a class="listzeile" href="#/hilfe"><div><b>Hilfe</b><small>Kurzanleitung</small></div><span>›</span></a>
      <a class="listzeile" href="#/diagnose"><div><b>Anzeige prüfen</b><small>Messwerte zu Bildschirm und Navigationsleiste</small></div><span>›</span></a></div>`, { tab: 'mehr' });
  }

  // Diagnose: tatsächliche Bildschirm-/Fensterwerte dieses Geräts (für die Fehlersuche an der Navigationsleiste)
  function diagnose() {
    if (window.Rahmen) Rahmen.messen();
    const d = window.Rahmen ? Rahmen.diagnose() : {};
    const z = (a, b) => `<div class="zeile"><span>${esc(a)}</span><b class="klein" style="text-align:right">${esc(b)}</b></div>`;
    const sa = d.sicherheitszone || {};
    const rr = x => x ? x.oben + ' – ' + x.unten + ' (Höhe ' + x.hoehe + ')' : '–';
    const text = JSON.stringify(d, null, 1);
    seite('Anzeige prüfen', `<div class="karte"><div class="k-titel">Messwerte</div>
      ${z('Als Home-Bildschirm-App', d.homeBildschirm ? 'ja' : 'nein (Safari)')}${z('Bildschirm', d.bildschirm)}${z('Fenster (gemeldet)', d.fenster)}
      ${z('Sichtbarer Bereich', d.sichtbar)}${z('Dokument', d.dokument)}
      ${z('Sicherheitszone oben / unten', sa.oben + ' / ' + sa.unten + ' px')}${z('App-Rahmen', rr(d.rahmen))}${z('Aktionsleiste', rr(d.aktionsleiste))}${z('Navigationsleiste', rr(d.navigation))}
      ${z('CSS-Höhen', d.einheiten)}${z('Ganzer Bildschirm genutzt', d.vollbild)}</div>
      <div class="karte"><p class="klein">Die Navigationsleiste muss unten genau dort enden, wo das Fenster endet (Wert „Navigationsleiste“ … bis = zweite Zahl bei „Fenster“). Bei Problemen bitte einen Screenshot dieser Seite schicken.</p>
      <p class="klein grau" style="word-break:break-all">${esc(d.geraet || '')}</p>
      <button class="btn hell voll" id="diagKopie">Messwerte kopieren</button></div>`, { zurueck: '#/mehr', tab: 'mehr' });
    $('#diagKopie').onclick = async () => {
      try { await navigator.clipboard.writeText(text); toast('Messwerte kopiert', 'ok'); } catch (e) { toast('Kopieren nicht möglich', 'rot'); }
    };
  }

  function einstellungen() {
    const E = klon(S.einst);
    E.zusatzUmsatz = E.zusatzUmsatz || {};
    const f = (pfad, label, typ, extra) => {
      const v = pfad.split('.').reduce((o, k) => (o ? o[k] : ''), E);
      return `<label>${label}<input data-e="${pfad}" type="${typ || 'text'}" value="${esc(v)}" ${extra || ''}></label>`;
    };
    const t = (pfad, label) => `<label>${label}<textarea data-e="${pfad}" rows="3">${esc(pfad.split('.').reduce((o, k) => o[k], E))}</textarea></label>`;
    const j = new Date().getFullYear();
    seite('Einstellungen', `
      <div class="karte form"><div class="k-titel">Unternehmen</div>
        ${f('firma.name', 'Firmenname')}${f('firma.inhaber', 'Inhaber')}${f('firma.strasse', 'Straße und Hausnummer')}
        <div class="zwei">${f('firma.plz', 'PLZ', 'text', 'inputmode="numeric"')}${f('firma.ort', 'Ort')}</div>
        ${f('firma.tel', 'Telefon', 'tel')}${f('firma.mail', 'E-Mail', 'email')}${f('firma.web', 'Website (optional)')}</div>
      <div class="karte form"><div class="k-titel">Logo</div>
        <div id="logoVorschau">${S.logo ? `<img src="data:${S.logo.mime};base64,${S.logo.base64}" alt="Logo">` : '<p class="klein grau">Kein Logo hinterlegt.</p>'}</div>
        <label class="btn hell voll datei">Logo auswählen<input type="file" accept="image/*" id="logoDatei"></label>
        ${S.logo ? '<button class="btn rot-text voll" id="logoWeg">Logo entfernen</button>' : ''}</div>
      <div class="karte form"><div class="k-titel">Bankverbindung</div>
        ${f('firma.bank', 'Bank')}${f('firma.kontoinhaber', 'Kontoinhaber')}${f('firma.iban', 'IBAN')}${f('firma.bic', 'BIC')}</div>
      <div class="karte form"><div class="k-titel">Steuer</div>
        ${f('firma.stnr', 'Steuernummer')}${f('firma.widnr', 'Wirtschafts-Identifikationsnummer (optional)')}
        <label class="schalter"><input type="checkbox" data-e="ku" ${E.ku ? 'checked' : ''}><span>Kleinunternehmerregelung nach § 19 UStG</span></label>
        ${f('kuText', 'Hinweistext Kleinunternehmer')}
        ${f('ustSatzProzent', 'Umsatzsteuersatz in % (nur ohne Kleinunternehmerregelung)', 'text', 'inputmode="decimal"').replace('value=""', `value="${L.zahl(E.ustSatz * 100, 0)}"`)}
        ${f('gruendungsjahr', 'Gründungsjahr des Unternehmens', 'number', 'inputmode="numeric" placeholder="z. B. 2026"')}
        <p class="klein grau">Im Gründungsjahr gilt nur die Umsatzgrenze von ${L.eur(E.grenzeVorjahr)}. Ab dem Folgejahr: Umsatz im Vorjahr höchstens ${L.eur(E.grenzeVorjahr)} und im laufenden Jahr höchstens ${L.eur(E.grenzeLfd)}. Gerechnet wird mit den vereinnahmten Entgelten aus den gespeicherten Rechnungen.</p>
        <div class="zwei">${f('zusatzUmsatz.' + (j - 1), 'Weitere Umsätze ' + (j - 1) + ' €', 'text', 'inputmode="decimal" placeholder="0"').replace('value="0"', 'value=""')}${f('zusatzUmsatz.' + j, 'Weitere Umsätze ' + j + ' €', 'text', 'inputmode="decimal" placeholder="0"').replace('value="0"', 'value=""')}</div>
        <p class="klein grau">Nur Einnahmen eintragen, die <b>nicht</b> als Rechnung in der App erfasst oder importiert sind – sonst werden sie doppelt gezählt.</p></div>
      <div class="karte form"><div class="k-titel">Rechnungen</div>
        <div class="zwei">${f('rePrefix', 'Präfix')}${f('zahlungsziel', 'Zahlungsziel (Tage)', 'number', 'inputmode="numeric"')}</div>
        <div class="zwei">${f('reKreis.jahr', 'Nummernkreis Jahr', 'number', 'inputmode="numeric"')}${f('reKreis.letzte', 'Zuletzt vergebene Nr.', 'number', 'inputmode="numeric"')}</div>
        ${f('reFormatNeuAb', 'Neues Nummernformat ab Jahr', 'number', 'inputmode="numeric"')}
        <p class="klein grau">Vor diesem Jahr: Präfix + Jahr + 3 Stellen (z. B. RE2026020). Ab diesem Jahr: Präfix + Jahr + Bindestrich + 3 Stellen (z. B. RE2027-001). Die Jahreszahl kommt aus dem Rechnungsdatum, die Zählung beginnt jedes Jahr bei 001. Bereits vergebene und importierte Nummern werden nie erneut vergeben.</p>
        <p class="klein grau">Nächste Rechnungsnummer: <b id="reNext"></b></p>
        <div id="nrUebersicht" class="klein"></div>
        ${t('texte.reEinleitung', 'Einleitungstext Rechnung')}</div>
      <div class="karte form"><div class="k-titel">Angebote</div>
        <div class="zwei">${f('angPrefix', 'Präfix')}${f('gueltigkeit', 'Gültigkeit (Tage)', 'number', 'inputmode="numeric"')}</div>
        <div class="zwei">${f('angKreis.jahr', 'Nummernkreis Jahr', 'number', 'inputmode="numeric"')}${f('angKreis.letzte', 'Zuletzt vergebene Nr.', 'number', 'inputmode="numeric"')}</div>
        <p class="klein grau">Nächste Angebotsnummer: <b id="angNext"></b></p>
        ${t('texte.angEinleitung', 'Einleitungstext Angebot')}${t('texte.angBedingungen', 'Angebotsbedingungen')}${t('texte.angSchluss', 'Schlusssatz Angebot')}</div>
      <div class="karte form"><div class="k-titel">Allgemein</div>${f('texte.gruss', 'Grußformel')}</div>
      <div class="leiste"><button class="btn primaer voll" id="esave">Fertig</button></div>`, { zurueck: '#/mehr', tab: 'mehr', leiste: true });
    function naechste() {
      const ex = typ => belegteNummern(typ);
      $('#reNext').textContent = L.naechsteNummer('RE', L.iso(new Date()), E, ex('RE'));
      const jahre = {};
      for (const r of S.rechnungen.filter(x => x.nr)) {
        const tl = L.nummerTeile(r.nr), y = tl ? tl.jahr : L.jahr(r.datum);
        const o = jahre[y] = jahre[y] || { n: 0, imp: 0, max: null };
        o.n++; if (r.historisch) o.imp++;
        if (!o.max || (tl && (!o.maxT || tl.lfd > o.maxT))) { o.max = r.nr; o.maxT = tl ? tl.lfd : 0; }
      }
      const zeilenNr = Object.keys(jahre).sort().map(y => `<div class="zeile"><span>${y}: ${jahre[y].n} Rechnung(en)${jahre[y].imp ? ' (davon ' + jahre[y].imp + ' importiert)' : ''}</span><span>höchste ${esc(jahre[y].max)}</span></div>`);
      const nj = new Date().getFullYear() + 1;
      zeilenNr.push(`<div class="zeile"><span>Nächste Nummer ${nj}</span><b>${esc(L.naechsteNummer('RE', nj + '-01-01', E, ex('RE')))}</b></div>`);
      $('#nrUebersicht').innerHTML = zeilenNr.join('');
      $('#angNext').textContent = L.naechsteNummer('ANG', L.iso(new Date()), E, ex('ANG'));
    }
    naechste();
    const set = e => {
      const el = e.target;
      if (!el.dataset.e) return;
      const teile = el.dataset.e.split('.');
      let o = E;
      for (const k of teile.slice(0, -1)) o = o[k];
      const k = teile[teile.length - 1];
      if (el.type === 'checkbox') o[k] = el.checked;
      else if (['zahlungsziel', 'gueltigkeit', 'jahr', 'letzte', 'reFormatNeuAb'].includes(k)) o[k] = Number(el.value) || 0;
      else if (k === 'gruendungsjahr') o[k] = Number(el.value) || '';
      else if (teile[0] === 'zusatzUmsatz') o[k] = L.parseZahl(el.value);
      else if (k === 'ustSatzProzent') E.ustSatz = L.parseZahl(el.value) / 100;
      else o[k] = el.value;
      naechste();
      auto.aendern();
    };
    let verringernOk = false;
    const kleiner = k => Number(E[k].jahr) === Number(S.einst[k].jahr) && Number(E[k].letzte) < Number(S.einst[k].letzte);
    const auto = autoSpeicher({
      pruefen: () => !verringernOk && (kleiner('reKreis') || kleiner('angKreis')) ? 'Nicht gespeichert: Nummernkreis verringert – bitte „Fertig“ antippen und bestätigen' : null,
      speichern: async () => { const rec = klon(E); delete rec.ustSatzProzent; await DB.setMeta('einstellungen', rec); await laden(); verringernOk = false; }
    });
    $('#inhalt').addEventListener('input', set); $('#inhalt').addEventListener('change', set);
    $('#esave').onclick = async () => {
      if ((kleiner('reKreis') || kleiner('angKreis'))) {
        if (!await bestaetigen('Nummernkreis verringern?', 'Die zuletzt vergebene Nummer wird verringert. Doppelte Nummern verhindert die App, trotzdem nur ändern, wenn Sie sicher sind.', 'Trotzdem speichern', true)) return;
        verringernOk = true;
      }
      auto.aendern();
      if (!await auto.jetzt()) return;
      toast('Einstellungen gespeichert', 'ok');
    };
    $('#logoDatei').onchange = async e => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const logo = await logoLesen(file);
        await DB.setMeta('logo', logo); await laden();
        toast('Logo gespeichert', 'ok'); einstellungen();
      } catch (err) { toast('Bild konnte nicht gelesen werden', 'rot'); }
    };
    const lw = $('#logoWeg');
    if (lw) lw.onclick = async () => {
      if (!await bestaetigen('Logo entfernen?', 'Das Logo erscheint dann nicht mehr auf neuen PDFs.', 'Entfernen', true)) return;
      await DB.setMeta('logo', null); await laden(); einstellungen();
    };
  }
  // Bild -> JPEG (weißer Hintergrund) für das PDF
  function logoLesen(file) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1200 / img.naturalWidth);
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        const url = c.toDataURL('image/jpeg', 0.9);
        URL.revokeObjectURL(img.src);
        res({ mime: 'image/jpeg', w: c.width, h: c.height, base64: url.split(',')[1] });
      };
      img.onerror = rej;
      img.src = URL.createObjectURL(file);
    });
  }

  // ------------------------------------------------------------------ Datensicherung
  async function sicherung() {
    let persist = '', speicher = '';
    if (navigator.storage && navigator.storage.persisted) persist = await navigator.storage.persisted() ? 'Dauerhafter Speicher ist aktiv (iOS löscht die Daten nicht bei Speicherknappheit).' : 'Hinweis: Der Browser darf die Daten bei Speicherknappheit löschen – darum ist das exportierte Backup wichtig.';
    if (navigator.storage && navigator.storage.estimate) {
      try {
        const e = await navigator.storage.estimate();
        const mb = x => (x / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' MB';
        const ant = e.quota ? Math.min(100, e.usage / e.quota * 100) : 0;
        speicher = `<div class="zeile"><span>Belegter Speicher</span><b>${mb(e.usage || 0)}${e.quota ? ' von ' + mb(e.quota) : ''}</b></div>
          ${e.quota ? `<div class="speicherbalken"><i style="width:${Math.max(1, ant).toFixed(1)}%"></i></div>` : ''}${ant > 80 ? '<p class="klein rottext"><b>Speicher fast voll.</b> Bitte ein Backup exportieren.</p>' : ''}`;
      } catch (e) { /* nicht verfügbar */ }
    }
    const liste = await Sicherungen.liste();
    const st = r => `${r.anzahl.kunden} Kunden · ${r.anzahl.rechnungen} Rechnungen · ${r.anzahl.angebote} Angebote${r.anzahl.entwuerfe ? ' · ' + r.anzahl.entwuerfe + ' Entwürfe' : ''}${r.anzahl.dokumente ? ' · ' + r.anzahl.dokumente + ' Dokumente' : ''}`;
    const nieExportiert = !S.meta.letztesBackup;
    seite('Datensicherung', `
      <div class="karte"><div class="k-titel">1 · Live-Speicher</div>
        <p class="klein">Jede Änderung wird <b>sofort</b> dauerhaft auf diesem iPhone gespeichert – auch ohne Internet. Ein Speichern beim Schließen der App ist nicht nötig.</p>
        ${speicher}<p class="klein grau">${esc(persist)}</p></div>

      <div class="karte"><div class="k-titel">2 · Automatische Sicherungspunkte (nur auf diesem iPhone)</div>
        <p class="klein">Nach jeder gespeicherten Änderung legt die App automatisch einen Sicherungspunkt an (die letzten ${Sicherungen.MAX_NEUESTE} sowie je Tag einer für ${Sicherungen.TAGE} Tage). Damit lässt sich ein früherer Stand wiederherstellen.</p>
        <p class="klein rottext">Kein Schutz bei Verlust oder Zurücksetzen des iPhones oder beim Löschen der App – dafür das exportierte Backup (3).</p>
        <div class="zeile"><span>Letzter Sicherungspunkt</span><b>${liste[0] ? esc(datumZeit(liste[0].erstellt)) : '–'}</b></div>
        <div class="zeile"><span>Anzahl</span><b>${liste.length}</b></div>
        <div class="sich-liste" id="sichListe">${liste.map((r, i) => `<div class="listzeile"><div><b>${esc(datumZeit(r.erstellt))}${i === 0 ? ' · aktuell' : ''}</b><small style="white-space:normal">${esc(r.anlass)}</small><small>${esc(st(r))}</small></div>
          ${i === 0 ? '' : `<button class="btn mini hell" data-wieder="${r.id}">Wiederherstellen</button>`}</div>`).join('') || '<p class="leer">Noch kein Sicherungspunkt.</p>'}</div></div>

      <div class="karte ${backupFaellig() || nieExportiert ? 'warnrand' : ''}"><div class="k-titel">3 · Vollständiges Backup (Export)</div>
        ${nieExportiert ? '<div class="banner warn"><b>Noch kein externes Backup exportiert</b><span>Ohne exportiertes Backup sind alle Daten verloren, wenn das iPhone verloren geht oder die App gelöscht wird.</span></div>' : ''}
        <p><b>${esc(backupText())}</b></p>
        <p class="klein grau">${S.meta.aenderungen} Änderung(en) seit dem letzten Export.</p>
        <p class="klein">Enthält alle Daten: Unternehmensdaten, Logo, Kunden, Leistungen, Angebote, Rechnungen, Zahlungen, Einstellungen und die Original-Dokumente importierter Rechnungen. Wird nur auf Ihren Wunsch über den iOS-Teilen-Dialog gespeichert (z. B. „In Dateien sichern“ → iCloud Drive) – die App schreibt nie selbst in „Dateien“ oder iCloud.</p>
        <button class="btn gross primaer voll" id="bExport">Backup jetzt exportieren</button>
        <button class="btn hell voll" id="bImport">Backup-Datei wiederherstellen</button>
        <p class="klein grau">Beim Wiederherstellen werden alle aktuellen Daten durch das Backup ersetzt. Vorher legt die App automatisch einen Sicherungspunkt des aktuellen Stands an.</p></div>

      <div class="karte"><div class="k-titel">Startdaten-Datei</div>
        <p class="klein">„Derletal_Startdaten.json“ enthält nur den Stand der ersten Übernahme aus Excel (Unternehmensdaten, Logo, Kunden, Leistungen) – <b>kein aktuelles Backup</b>. Sie kann nur in eine leere App geladen werden.</p></div>

      <div class="karte"><div class="k-titel">Inhalt der App</div>
        <div class="zeile"><span>Kunden</span><b>${S.kunden.length}</b></div><div class="zeile"><span>Leistungen</span><b>${S.leistungen.length}</b></div>
        <div class="zeile"><span>Angebote</span><b>${S.angebote.length}</b></div><div class="zeile"><span>Rechnungen</span><b>${S.rechnungen.length}</b></div>
        <div class="zeile"><span>davon importiert (mit Original-Dokument)</span><b>${S.rechnungen.filter(r => r.historisch).length} (${S.rechnungen.filter(r => r.historisch && r.dateiId).length})</b></div></div>`,
    { zurueck: '#/mehr', tab: 'mehr' });
    $('#bExport').onclick = backupErstellen;
    $('#bImport').onclick = () => importDialog();
    $('#sichListe').addEventListener('click', async e => {
      const b = e.target.closest('[data-wieder]');
      if (!b) return;
      const r = liste.find(x => x.id === b.dataset.wieder);
      const fehlen = S.rechnungen.filter(x => x.nr && !(r.daten.rechnungen || []).some(y => y.id === x.id || y.nr === x.nr)).map(x => x.nr)
        .concat(S.angebote.filter(x => x.nr && !(r.daten.angebote || []).some(y => y.id === x.id || y.nr === x.nr)).map(x => x.nr));
      const w = await dialog('Sicherungspunkt wiederherstellen?', `<p>Stand vom <b>${esc(datumZeit(r.erstellt))}</b><br>${esc(st(r))}</p>
        <p class="klein">Der aktuelle Stand wird vorher automatisch als Sicherungspunkt gespeichert und kann wiederhergestellt werden.</p>
        ${fehlen.length ? `<p class="rottext"><b>Diese festgeschriebenen Belege sind im Sicherungspunkt nicht enthalten und würden aus der App entfernt:</b> ${fehlen.map(esc).join(', ')}.<br>Ihre Nummern werden trotzdem nie erneut vergeben.</p><label>Zur Bestätigung WIEDERHERSTELLEN eingeben<input name="ok" autocomplete="off" autocapitalize="characters"></label>` : ''}`,
        [{ text: 'Abbrechen', art: 'hell' }, { text: 'Wiederherstellen', art: 'rot', wert: 'werte', pruefe: x => !fehlen.length || String(x.ok).trim().toUpperCase() === 'WIEDERHERSTELLEN' }]);
      if (!w) return;
      try {
        await Sicherungen.wiederherstellen(r.id);
        await laden();
        toast('Stand vom ' + datumZeit(r.erstellt) + ' wiederhergestellt', 'ok');
        sicherung();
      } catch (err) { toast('Wiederherstellung fehlgeschlagen – Daten unverändert: ' + err.message, 'rot'); }
    });
  }
  async function backupErstellen() {
    let d;
    try { d = await DB.exportieren(); } catch (e) { toast('Backup konnte nicht erstellt werden: ' + e.message, 'rot'); return; }
    const jetzt = new Date();
    const name = 'Derletal_Backup_' + L.iso(jetzt) + '_' + String(jetzt.getHours()).padStart(2, '0') + String(jetzt.getMinutes()).padStart(2, '0') + '.json';
    const datei = new File([JSON.stringify(d)], name, { type: 'application/json' });
    const ok = await teilen(datei, 'Backup');
    if (!ok) { toast('Backup abgebrochen – nichts gespeichert', 'rot'); return; }
    await DB.setMeta('letztesBackup', jetzt.toISOString());
    await DB.setMeta('aenderungen', 0);
    await laden();
    toast('Backup erstellt', 'ok');
    route();
  }
  // Startdaten-Datei (erste Übernahme aus Excel) – kein Backup
  const istStartdaten = d => !!d && !!d.quelle && d.art !== 'vollbackup';
  function importDialog() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = async () => {
      const file = inp.files[0];
      if (!file) return;
      let d;
      try { d = JSON.parse(await file.text()); } catch (e) { toast('Datei ist kein gültiges Backup', 'rot'); return; }
      if (!d || d.format !== 'belege-backup' || !d.einstellungen) { toast('Datei ist keine gültige Sicherung', 'rot'); return; }
      const vorhanden = S.rechnungen.length + S.angebote.length + S.kunden.length > 0;
      const start = istStartdaten(d);
      if (start && vorhanden) {
        await dialog('Das ist die Startdaten-Datei', `<p>Diese Datei enthält nur den Stand der ersten Übernahme (${(d.kunden || []).length} Kunden, ${(d.leistungen || []).length} Leistungen, ${(d.rechnungen || []).length} Rechnungen) und ist <b>kein aktuelles Backup</b>.</p><p>Sie kann nur in eine leere App geladen werden. Ihre aktuellen Daten bleiben unverändert.</p><p class="klein">Zum Wiederherstellen bitte eine exportierte Backup-Datei („Derletal_Backup_…json“) wählen oder einen automatischen Sicherungspunkt verwenden.</p>`, [{ text: 'OK', art: 'primaer' }]);
        return;
      }
      const titel = start ? 'Startdaten laden?' : 'Backup wiederherstellen?';
      const info = `${(d.kunden || []).length} Kunden · ${(d.leistungen || []).length} Leistungen · ${(d.angebote || []).length} Angebote · ${(d.rechnungen || []).length} Rechnungen${(d.dateien || []).length ? ' · ' + d.dateien.length + ' Dokumente' : ''}<br>${start ? 'Startdaten (erste Übernahme)' : 'Backup vom ' + (d.erstellt ? datumZeit(d.erstellt) : '?')}`;
      const fehlen = S.rechnungen.filter(x => x.nr && !(d.rechnungen || []).some(y => y.id === x.id || y.nr === x.nr)).map(x => x.nr);
      const w = await dialog(titel, `<p>${info}</p>${vorhanden ? `<p class="rottext"><b>Alle aktuellen Daten in der App werden ersetzt.</b>${fehlen.length ? ' Im Backup fehlen ' + fehlen.length + ' Rechnung(en), die jetzt in der App sind: ' + fehlen.slice(0, 8).map(esc).join(', ') + (fehlen.length > 8 ? ' …' : '') + '. Ihre Nummern werden nie erneut vergeben.' : ''}</p><p class="klein">Der aktuelle Stand wird vorher automatisch als Sicherungspunkt gespeichert.</p><label>Zur Bestätigung ERSETZEN eingeben<input name="ok" autocomplete="off" autocapitalize="characters"></label>` : ''}`,
        [{ text: 'Abbrechen', art: 'hell' }, { text: start ? 'Laden' : 'Importieren', art: vorhanden ? 'rot' : 'primaer', wert: 'werte', pruefe: x => !vorhanden || String(x.ok).trim().toUpperCase() === 'ERSETZEN' }]);
      if (!w) return;
      try {
        if (vorhanden) { await Sicherungen.jetzt(); await Sicherungen.erstellen('Stand vor dem Einspielen eines Backups', true); }
        await DB.importieren(d);
      } catch (e) { toast('Import fehlgeschlagen – Daten unverändert: ' + e.message, 'rot'); return; }
      await laden();
      toast(start ? 'Startdaten geladen' : 'Backup wiederhergestellt', 'ok');
      gehe('#/');
    };
    inp.click();
  }

  function hilfe() {
    seite('Hilfe', `<div class="karte text">
      <h3>Rechnung schreiben</h3><p>Start → „+ Neue Rechnung“ → Kunde und Objekt wählen → Positionen aus dem Leistungskatalog wählen (Text, Einheit, Preis werden übernommen und können geändert werden) → „Festschreiben“. Erst dann wird die Rechnungsnummer vergeben. Danach „PDF teilen“ → WhatsApp, Mail, Dateien …</p>
      <h3>Monatsrechnungen</h3><p>Rechnungen mit „Monatlich wiederkehrend“ erscheinen im Folgemonat auf der Startseite unter „Monatsrechnungen fällig“. Ein Tipp legt den Entwurf für den nächsten Leistungsmonat an. Alternativ: Rechnung öffnen → „Kopie für Folgemonat“.</p>
      <h3>Platzhalter</h3><p>[Monat] wird zu „11/2026“, [Monatsname] zu „November 2026“ – maßgeblich ist der Leistungszeitraum „von“, sonst das Rechnungsdatum.</p>
      <h3>Fehler korrigieren</h3><p>Festgeschriebene Rechnungen sind unveränderlich. Bereits versendet → „Rechnung stornieren“ (Stornorechnung mit eigener Nummer) und neu erstellen. Noch nicht versendet und letzte Nummer → „Letzte Rechnung zurücknehmen“.</p>
      <h3>Bestehende Rechnungen importieren</h3><p>Rechnungen → „PDF importieren“. Eine oder mehrere PDF-Dateien wählen: Die App liest Nummer, Datum, Zeitraum, Kunde, Anschrift, Positionen und Betrag aus – alle Werte vor dem Speichern prüfen. Gespeichert werden die Original-Nummer, das Original-Datum, der Originalbetrag und die unveränderte PDF. Es wird keine neue Nummer vergeben; bereits vorhandene Nummern werden nicht überschrieben. Eingescannte PDFs (nur Bilder) können per Texterkennung ausgelesen werden.</p>
      <h3>Papierrechnung scannen</h3><p>Rechnungen → „Rechnung scannen“ → „Seite fotografieren“. Die App erkennt den Blattrand (die vier Ecken lassen sich verschieben), richtet die Seite gerade aus und verbessert den Kontrast. Mehrseitige Rechnungen: „Weitere Seite fotografieren“. Mit „Fertig“ wird der Text auf dem iPhone erkannt – nichts wird hochgeladen. <b>Gelb markierte Felder sind unsicher gelesen</b>; Hinweise unter „Bitte prüfen“ zeigen Widersprüche (z. B. Positionen ≠ Gesamtbetrag). Gespeichert werden die unveränderten Originalfotos und eine PDF der aufbereiteten Seiten. Dasselbe Foto oder eine bereits vorhandene Rechnungsnummer wird nicht doppelt übernommen. Die Texterkennung (ca. 6 MB) wird beim ersten Scan einmalig geladen und funktioniert danach offline.</p>
      <h3>Ansprechpartner und Kundenpreise</h3><p>Kunde öffnen → „Ansprechpartner hinzufügen“ (Name, Funktion, Telefon, E-Mail, Notizen). Unter „Kundenpreise“ lässt sich je Leistung ein eigener Preis hinterlegen. Bei neuen Angeboten und Rechnungen wird er automatisch vorgeschlagen („Kundenpreis“ unter dem Preisfeld) und bleibt änderbar. Festgeschriebene Belege ändern sich dadurch nicht.</p>
      <h3>Zahlungen</h3><p>Rechnung öffnen → „Zahlung erfassen“. Teilzahlungen sind möglich; offene Beträge und überfällige Rechnungen zeigt die Startseite.</p>
      <h3>Speichern und Datensicherung</h3><p>Jede Änderung wird sofort auf dem iPhone gespeichert – oben erscheint „✓ Gespeichert“ bzw. bei einem Problem „Speichern fehlgeschlagen“. Einen Speichern-Knopf braucht es nicht. Zusätzlich legt die App nach Änderungen automatisch <b>Sicherungspunkte</b> auf dem Gerät an (die letzten 30 sowie je einen pro Tag der letzten 14 Tage) – Mehr → Datensicherung → „Wiederherstellen“. Diese Sicherungspunkte liegen ebenfalls auf dem iPhone und schützen nicht vor Verlust oder Löschen der App. Deshalb regelmäßig „Backup jetzt erstellen“ und die Datei in „Dateien“/iCloud Drive ablegen (nur auf Ihren Wunsch, nie automatisch). Die App erinnert nach ${BACKUP_TAGE} Tagen oder ${BACKUP_AENDERUNGEN} Änderungen. Die „Startdaten“-Datei ist kein Backup: Sie kann nur in eine leere App geladen werden.</p>
      <h3>Kleinunternehmerregelung – was die App rechnet</h3><p>Die Anzeige auf der Startseite ist eine Hilfe, keine Steuerberatung. Annahmen (§ 19 UStG in der Fassung ab 2025): maßgeblich ist der Gesamtumsatz nach <b>vereinnahmten Entgelten</b> (Zahlungseingänge im jeweiligen Jahr; stornierte Rechnungen und Stornorechnungen zählen nicht; bei Rechnungen mit Umsatzsteuer der Nettoanteil), zuzüglich der in den Einstellungen eingetragenen weiteren Umsätze. Grenzen laut Einstellungen (Standard): Vorjahr höchstens 25.000 €, laufendes Jahr höchstens 100.000 €. Im <b>Gründungsjahr</b> (Einstellung „Gründungsjahr“) gilt für das laufende Jahr die Grenze von 25.000 €. Importierte Rechnungen werden genau einmal gezählt. Bitte die Werte mit Ihrer Steuerberatung abstimmen.</p>
      <h3>Rechnungsnummern</h3><p>Nummern werden nur beim Festschreiben vergeben (ab 2027 im Format RE2027-001), fortlaufend und ohne Doppelvergabe. Jede vergebene Nummer wird zusätzlich in einem Nummernregister vermerkt, das auch nach einer Wiederherstellung erhalten bleibt. Alte und importierte Nummern bleiben unverändert.</p>
      <h3>Wichtig</h3><p>Die App immer vom Home-Bildschirm öffnen, nicht über Safari – beide haben getrennte Speicher.</p></div>`, { zurueck: '#/mehr', tab: 'mehr' });
  }

  // ------------------------------------------------------------------ Bestehende (historische) Rechnungen importieren
  // Bereits geschriebene und versendete Rechnungen werden mit Originalnummer, Originaldatum, Originalbetrag und
  // unveränderter PDF übernommen. Es wird keine neue Rechnung erzeugt und keine Nummer vergeben.
  const IMP = { liste: [], index: 0, gespeichert: 0, meldungen: [] };

  // ---------------------------------------------------------------- Rechnung scannen (Kamera, mehrseitig, Texterkennung auf dem Gerät)
  // Die Seiten liegen bis zum Speichern nur im Arbeitsspeicher; gespeichert wird erst die geprüfte Rechnung (mit Originalfotos).
  const SCAN = { seiten: [], aktuell: null, laeuft: false };
  function scanZuruecksetzen() { SCAN.seiten = []; SCAN.aktuell = null; SCAN.laeuft = false; }
  function scanSeite() {
    if (SCAN.aktuell) return scanZuschnitt();
    const n = SCAN.seiten.length;
    seite('Rechnung scannen', `
      <div class="karte text"><p>Fotografieren Sie eine <b>bereits versendete Papierrechnung</b> Seite für Seite. Die App erkennt den Blattrand, richtet die Seite gerade aus und liest die Angaben auf dem Gerät aus – es wird nichts hochgeladen.</p>
        <p class="klein grau">Tipp: Blatt flach auf eine dunklere Unterlage legen, von oben fotografieren, Schatten vermeiden. Die Originalfotos werden unverändert gespeichert.</p></div>
      ${n ? `<div class="k-titel aussen">Seiten (${n})</div><div class="scan-seiten">${SCAN.seiten.map((p, i) => `<div class="scan-seite"><img src="${p.vorschau}" alt="Seite ${i + 1}"><div class="scan-seite-leiste"><b>Seite ${i + 1}</b>
        <button class="btn mini hell" data-sdreh="${i}">Drehen</button><button class="btn mini hell" data-sneu="${i}">Zuschnitt</button><button class="btn mini rot-text" data-sdel="${i}">Entfernen</button></div></div>`).join('')}</div>` : ''}
      <label class="btn gross ${n ? 'hell' : 'primaer'} voll datei">${n ? 'Weitere Seite fotografieren' : 'Seite fotografieren'}<input type="file" id="scanKamera" accept="image/*" capture="environment"></label>
      <label class="btn gross hell voll datei">Foto aus der Mediathek wählen<input type="file" id="scanBilder" accept="image/*" multiple></label>
      ${n ? `<button class="btn gross primaer voll" id="scanFertig">Fertig – Rechnung auslesen (${n} Seite${n > 1 ? 'n' : ''})</button>
        <button class="btn hell voll rot-text" id="scanVerwerfen">Scan verwerfen</button>` : ''}
      <div id="scanStatus"></div>`,
    { zurueck: '#/import', tab: 're' });
    const neu = async e => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      for (const f of files) {
        try {
          const u8 = new Uint8Array(await f.arrayBuffer());
          const hash = await pruefsumme(u8);
          if (SCAN.seiten.some(p => p.original.hash === hash)) { toast('Dieses Foto ist bereits enthalten', 'rot'); continue; }
          const canvas = await Scanner.bildLaden(f, 3000);
          const e2 = Scanner.eckenFinden(canvas);
          const p = { original: { name: f.name || ('Seite_' + (SCAN.seiten.length + 1) + '.jpg'), mime: f.type || 'image/jpeg', u8, hash }, canvas, quad: e2.punkte, erkannt: e2.erkannt, drehung: 0 };
          if (files.length === 1) { SCAN.aktuell = p; return gehe('#/scan'); }
          scanSeiteFertig(p); SCAN.seiten.push(p);
        } catch (err) { toast(err.message || 'Bild konnte nicht gelesen werden', 'rot'); }
      }
      gehe('#/scan');
    };
    $('#scanKamera').onchange = neu; $('#scanBilder').onchange = neu;
    if (!SCAN.vorgeladen) { SCAN.vorgeladen = true; Scanner.vorladen().then(ok => { if (!ok) SCAN.vorgeladen = false; }); }
    $$('[data-sdel]').forEach(b => b.onclick = () => { SCAN.seiten.splice(Number(b.dataset.sdel), 1); gehe('#/scan'); });
    $$('[data-sdreh]').forEach(b => b.onclick = () => { const p = SCAN.seiten[Number(b.dataset.sdreh)]; p.drehung = (p.drehung + 90) % 360; scanSeiteFertig(p); gehe('#/scan'); });
    $$('[data-sneu]').forEach(b => b.onclick = () => { const i = Number(b.dataset.sneu); SCAN.aktuell = SCAN.seiten[i]; SCAN.aktuell.index = i; gehe('#/scan'); });
    const v = $('#scanVerwerfen');
    if (v) v.onclick = async () => {
      if (await dialog('Scan verwerfen?', '<p>Die fotografierten Seiten werden verworfen. Gespeicherte Rechnungen sind nicht betroffen.</p>', [{ text: 'Abbrechen', art: 'hell' }, { text: 'Verwerfen', art: 'rot', wert: true }])) { scanZuruecksetzen(); gehe('#/scan'); }
    };
    const fertig = $('#scanFertig');
    if (fertig) fertig.onclick = () => scanAuslesen();
  }
  function scanSeiteFertig(p) {
    p.seite = Scanner.seiteHerstellen(p.canvas, p.quad, p.drehung, 2400);
    const k = document.createElement('canvas'), f = 300 / Math.max(p.seite.width, p.seite.height);
    k.width = Math.round(p.seite.width * f); k.height = Math.round(p.seite.height * f);
    k.getContext('2d').drawImage(p.seite, 0, 0, k.width, k.height);
    p.vorschau = k.toDataURL('image/jpeg', 0.7);
  }
  // Ränder prüfen/anpassen: Ecken ziehen
  function scanZuschnitt() {
    const p = SCAN.aktuell;
    seite('Blattrand prüfen', `
      <div class="karte"><p class="klein">${p.erkannt ? 'Der Blattrand wurde erkannt.' : '<b>Der Blattrand wurde nicht sicher erkannt</b> – es wird das ganze Foto verwendet.'} Ziehen Sie die vier Punkte bei Bedarf auf die Ecken des Blatts.</p></div>
      <div class="scan-zuschnitt"><canvas id="scanCanvas"></canvas></div>
      <div class="schnell"><button class="btn gross hell" id="scanGanz">Ganzes Foto</button><button class="btn gross hell" id="scanAuto">Automatisch</button></div>
      <div class="leiste"><button class="btn hell" id="scanAbbr">Abbrechen</button><button class="btn primaer" id="scanOk">Seite übernehmen</button></div>`,
    { zurueck: '#/scan', tab: 're', leiste: true });
    const cv = $('#scanCanvas'), src = p.canvas;
    const f = Math.min(1, 900 / Math.max(src.width, src.height));
    cv.width = Math.round(src.width * f); cv.height = Math.round(src.height * f);
    const ctx = cv.getContext('2d');
    let q = p.quad.map(x => [x[0] * f, x[1] * f]), ziehen = -1;
    const zeichnen = () => {
      ctx.drawImage(src, 0, 0, cv.width, cv.height);
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.rect(0, 0, cv.width, cv.height);
      ctx.moveTo(q[0][0], q[0][1]); for (let i = 3; i >= 1; i--) ctx.lineTo(q[i][0], q[i][1]); ctx.closePath(); ctx.fill('evenodd');
      ctx.strokeStyle = '#1e6fd9'; ctx.lineWidth = 3; ctx.beginPath(); q.forEach((x, i) => i ? ctx.lineTo(x[0], x[1]) : ctx.moveTo(x[0], x[1])); ctx.closePath(); ctx.stroke();
      const r = Math.max(10, cv.width / 30);
      for (const x of q) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x[0], x[1], r, 0, 7); ctx.fill(); ctx.strokeStyle = '#1e6fd9'; ctx.stroke(); }
    };
    const punkt = e => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left) * cv.width / b.width, (e.clientY - b.top) * cv.height / b.height]; };
    cv.addEventListener('pointerdown', e => {
      const [x, y] = punkt(e); let best = -1, d = Infinity;
      q.forEach((c, i) => { const dd = Math.hypot(c[0] - x, c[1] - y); if (dd < d) { d = dd; best = i; } });
      if (d < cv.width / 6) { ziehen = best; cv.setPointerCapture(e.pointerId); e.preventDefault(); }
    });
    cv.addEventListener('pointermove', e => {
      if (ziehen < 0) return;
      const [x, y] = punkt(e); q[ziehen] = [Math.max(0, Math.min(cv.width - 1, x)), Math.max(0, Math.min(cv.height - 1, y))]; zeichnen(); e.preventDefault();
    });
    cv.addEventListener('pointerup', () => { ziehen = -1; });
    zeichnen();
    $('#scanGanz').onclick = () => { q = [[0, 0], [cv.width - 1, 0], [cv.width - 1, cv.height - 1], [0, cv.height - 1]]; zeichnen(); };
    $('#scanAuto').onclick = () => { q = Scanner.eckenFinden(src).punkte.map(x => [x[0] * f, x[1] * f]); zeichnen(); };
    $('#scanAbbr').onclick = () => { SCAN.aktuell = null; delete p.index; gehe('#/scan'); };
    $('#scanOk').onclick = () => {
      p.quad = q.map(x => [x[0] / f, x[1] / f]);
      scanSeiteFertig(p);
      if (p.index === undefined) SCAN.seiten.push(p);
      delete p.index; SCAN.aktuell = null; gehe('#/scan');
    };
  }
  // Seiten-Bilder aus einer eingescannten PDF (Bild-PDF) als Canvas
  async function pdfBilderCanvas(bilder) {
    const out = [];
    for (const b of bilder) {
      if (b.jpeg) out.push(await Scanner.bildLaden(new Blob([b.jpeg], { type: 'image/jpeg' }), 3000));
      else if (b.pixel) {
        const c = document.createElement('canvas'); c.width = b.breite; c.height = b.hoehe;
        const ctx = c.getContext('2d'), id = ctx.createImageData(b.breite, b.hoehe);
        for (let i = 0, j = 0; i < b.breite * b.hoehe; i++, j += 4) {
          if (b.kanaele === 1) id.data[j] = id.data[j + 1] = id.data[j + 2] = b.pixel[i];
          else { id.data[j] = b.pixel[i * 3]; id.data[j + 1] = b.pixel[i * 3 + 1]; id.data[j + 2] = b.pixel[i * 3 + 2]; }
          id.data[j + 3] = 255;
        }
        ctx.putImageData(id, 0, 0); out.push(c);
      }
    }
    return out;
  }
  // Texterkennung über alle Seiten → Ergebnis wie beim PDF-Import, mit Lesesicherheit je Feld
  async function ocrAuswerten(canvasListe, statusEl) {
    const st = t => { if (statusEl) statusEl.innerHTML = `<div class="karte"><p class="klein">${t}</p></div>`; };
    const seiten = [], konf = [];
    for (let i = 0; i < canvasListe.length; i++) {
      const c = canvasListe[i];
      st(`Texterkennung Seite ${i + 1} von ${canvasListe.length} …`);
      const r = await Scanner.erkennen(c, (s, p) => { if (/recogniz/.test(s)) st(`Texterkennung Seite ${i + 1} von ${canvasListe.length} … ${Math.round(p * 100)} %`); else if (/load|initializ/.test(s)) st('Texterkennung wird vorbereitet …'); });
      seiten.push(Scanner.ocrZeilen(r.woerter, c.width, c.width > c.height ? 297 : 210));
      konf.push(r.konf || 0);
    }
    const a = PDFText.analysieren(seiten, S.einst.firma);
    a.ocr = true; a.ocrKonf = konf.reduce((x, y) => x + y, 0) / Math.max(1, konf.length);
    a.unsicher = Scanner.unsicherheit(a, seiten);
    if (!Object.keys(a.erkannt).length) a.ocrFehler = 'Auf den Seiten wurde kein verwertbarer Text erkannt. Bitte die Angaben manuell eintragen.';
    else if (a.ocrKonf < 60) a.ocrFehler = 'Die Bildqualität ist gering – viele Angaben konnten nicht sicher gelesen werden. Bitte besonders sorgfältig prüfen.';
    return a;
  }
  async function scanAuslesen() {
    if (SCAN.laeuft) return;
    SCAN.laeuft = true;
    const status = $('#scanStatus');
    $$('#inhalt button, #inhalt input, #leiste button').forEach(b => { b.disabled = true; });
    try {
      // bereits gespeicherte Fotos erkennen (Doppelimport)
      const infos = await DB.dateiInfos();
      for (const p of SCAN.seiten) {
        const d = infos.find(x => x.hash === p.original.hash || (x.originale || []).includes(p.original.hash));
        if (d) {
          const r = S.rechnungen.find(x => x.dateiId === d.id);
          await dialog('Bereits gespeichert', `<p>Ein Foto dieses Scans ist bereits ${r ? 'bei Rechnung <b>' + esc(r.nr) + '</b>' : 'in der App'} gespeichert. Die Rechnung wird nicht doppelt übernommen.</p>`, [{ text: 'OK', art: 'primaer' }]);
          SCAN.laeuft = false; return gehe('#/scan');
        }
      }
      let a = null, fehler = '';
      try { a = await ocrAuswerten(SCAN.seiten.map(p => p.seite), status); fehler = a.ocrFehler || ''; }
      catch (e) { fehler = 'Die Texterkennung ist fehlgeschlagen (' + (e.message || e) + '). Bitte die Angaben manuell eintragen.'; }
      if (status) status.innerHTML = '<div class="karte"><p class="klein">PDF wird erstellt …</p></div>';
      const jpg = [];
      for (const p of SCAN.seiten) jpg.push({ jpeg: await Scanner.jpeg(p.seite, 0.8), w: p.seite.width, h: p.seite.height });
      const nr = a && a.nr ? a.nr : '';
      const name = 'Scan_' + (nr ? nr.replace(/[^A-Za-z0-9-]+/g, '_') : L.heute()) + '.pdf';
      const u8 = Scanner.bildPdf(jpg, nr ? 'Rechnung ' + nr + ' (Scan)' : 'Scan');
      const datei = { name, u8, hash: await pruefsumme(u8), quelle: 'scan', originale: SCAN.seiten.map(p => p.original) };
      if (a && a.nr && doppelteNr(a.nr)) fehler = 'Achtung: Die Rechnungsnummer ' + a.nr + ' ist bereits vorhanden. Falls sie falsch gelesen wurde, bitte korrigieren – bestehende Rechnungen werden nicht überschrieben.';
      Object.assign(IMP, { liste: [], index: 0, gespeichert: 0, meldungen: [], scan: true });
      SCAN.laeuft = false;
      importFormular(datei, a || { erkannt: {}, positionen: [] }, fehler);
    } catch (e) {
      SCAN.laeuft = false;
      toast(e.message || 'Scan fehlgeschlagen', 'rot'); gehe('#/scan');
    }
  }

  const zuB64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const ausB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  async function pruefsumme(u8) {
    if (window.crypto && crypto.subtle) {
      try { const h = await crypto.subtle.digest('SHA-256', u8); return Array.from(new Uint8Array(h)).map(x => x.toString(16).padStart(2, '0')).join(''); } catch (e) { /* weiter */ }
    }
    let h = 2166136261;
    for (let i = 0; i < u8.length; i++) { h ^= u8[i]; h = Math.imul(h, 16777619); }
    return 'fnv-' + (h >>> 0).toString(16) + '-' + u8.length;
  }
  const doppelteNr = (nr, ausserId) => S.rechnungen.find(x => x.nr && x.id !== ausserId && L.nrSchluessel(x.nr) === L.nrSchluessel(nr));

  function importStart() {
    const hist = S.rechnungen.filter(r => r.historisch);
    const summe = L.round2(hist.reduce((a, r) => a + reSumme(r).gesamt, 0));
    seite('Rechnungen importieren', `
      <div class="karte text"><p>Hier übernehmen Sie <b>bereits geschriebene und versendete Rechnungen</b> in die App – mit Original-Rechnungsnummer, Original-Datum, Originalbetrag und der unveränderten PDF-Datei.</p>
        <p class="klein grau">Es wird keine neue Rechnung erstellt und keine neue Nummer vergeben. Die Daten werden – soweit möglich – aus der PDF gelesen. Sie prüfen und korrigieren alles vor dem Speichern. Bereits vorhandene Rechnungen werden nicht überschrieben.</p></div>
      <label class="btn gross primaer voll datei">PDF-Rechnungen auswählen<input type="file" id="impDateien" accept="application/pdf,.pdf" multiple></label>
      <a class="btn gross hell voll" href="#/scan">Papierrechnung scannen (Kamera)</a>
      <button class="btn gross hell voll" id="impManuell">Ohne PDF manuell erfassen</button>
      <div class="karte liste"><div class="k-titel">Bereits importiert · ${hist.length} Rechnung(en) · ${L.eur(summe)}</div>
        ${hist.length ? hist.slice().sort(sortDatum).map(reZeile).join('') : '<p class="leer">Noch keine importierten Rechnungen.</p>'}</div>`,
    { zurueck: '#/rechnungen', tab: 're' });
    $('#impDateien').onchange = async e => {
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      Object.assign(IMP, { liste: files, index: 0, gespeichert: 0, meldungen: [] });
      await importNaechste();
    };
    $('#impManuell').onclick = () => { Object.assign(IMP, { liste: [], index: 0, gespeichert: 0, meldungen: [] }); importFormular(null, null, ''); };
  }

  async function importNaechste() {
    const infos = await DB.dateiInfos();
    while (IMP.index < IMP.liste.length) {
      const f = IMP.liste[IMP.index];
      let u8;
      try { u8 = new Uint8Array(await f.arrayBuffer()); } catch (e) { IMP.meldungen.push(f.name + ': Datei konnte nicht gelesen werden.'); IMP.index++; continue; }
      const hash = await pruefsumme(u8);
      const gleich = infos.find(x => x.hash === hash);
      if (gleich) {
        const r = S.rechnungen.find(x => x.dateiId === gleich.id);
        IMP.meldungen.push(f.name + ': bereits importiert' + (r ? ' (' + r.nr + ')' : '') + ' – übersprungen.');
        IMP.index++; continue;
      }
      let a = null, fehler = '';
      try { a = PDFText.analysieren(PDFText.lesen(u8), S.einst.firma); } catch (e) { fehler = 'Die Datei konnte nicht ausgelesen werden (' + (e.message || 'unbekanntes Format') + '). Bitte die Daten manuell eingeben.'; }
      if (a && !Object.keys(a.erkannt).length) {
        fehler = 'In dieser PDF wurde kein Text gefunden (z. B. eingescannt). Bitte die Daten manuell eingeben.';
        let bilder = null;
        try { bilder = PDFText.bilder(u8).filter(Boolean); } catch (e) { bilder = null; }
        if (bilder && bilder.length) {
          const ok = await dialog('Eingescannte PDF', `<p><b>${esc(f.name)}</b> enthält nur Bilder (${bilder.length} Seite(n)).</p><p>Soll der Text auf dem Gerät erkannt werden? Das dauert je Seite einige Sekunden. Die PDF bleibt unverändert.</p>`,
            [{ text: 'Manuell erfassen', art: 'hell' }, { text: 'Text erkennen', art: 'primaer', wert: true }]);
          if (ok) {
            try { a = await ocrAuswerten(await pdfBilderCanvas(bilder)); fehler = a.ocrFehler || ''; }
            catch (e) { fehler = 'Die Texterkennung ist fehlgeschlagen (' + (e.message || e) + '). Bitte die Daten manuell eingeben.'; a = null; }
          }
        }
      }
      if (a && a.nr && doppelteNr(a.nr)) {
        IMP.meldungen.push(f.name + ': Rechnung ' + a.nr + ' ist bereits vorhanden – übersprungen (wird nicht überschrieben).');
        IMP.index++; continue;
      }
      return importFormular({ name: f.name, u8, hash }, a, fehler);
    }
    const n = IMP.gespeichert, m = IMP.meldungen.slice();
    Object.assign(IMP, { liste: [], index: 0, gespeichert: 0, meldungen: [] });
    gehe('#/import');
    if (m.length) await dialog('Import abgeschlossen', `<p>${n} Rechnung(en) importiert.</p>${m.map(x => `<p class="klein">${esc(x)}</p>`).join('')}`, [{ text: 'OK', art: 'primaer' }]);
    else if (n) toast(n + ' Rechnung(en) importiert', 'ok');
  }

  // Prüf- und Eingabeformular. datei: {name,u8,hash} | null; a: Ergebnis der PDF-Auslesung | null; vorhanden: zu korrigierende importierte Rechnung
  function importFormular(datei, a, fehler, vorhanden) {
    const er = (a && a.erkannt) || {};
    const zahl2 = v => (v === '' || v === null || v === undefined) ? '' : L.zahl(v, 2);
    let E;
    if (vorhanden) {
      const v = klon(vorhanden);
      const g = reSumme(v).gesamt, b = L.bezahlt(v);
      E = Object.assign(v, { betrag: zahl2(v.betrag), netto: zahl2(v.netto), ziel: v.ziel === undefined ? '' : v.ziel,
        zahlStatus: b <= 0 ? 'offen' : (b >= g && v.zahlungen.length === 1 ? 'bezahlt' : 'teilweise'),
        zahlungen: (v.zahlungen || []).map(z => ({ datum: z.datum, betrag: zahl2(z.betrag), notiz: z.notiz || '' })),
        positionen: (v.positionen || []).map(p => ({ text: p.text, menge: p.menge === '' ? '' : L.zahl(p.menge, p.menge % 1 ? 2 : 0), einheit: p.einheit || '', preis: zahl2(p.preis) })),
        storniertDurch: v.storniertDurch || '' });
    } else {
      a = a || {};
      E = { id: uid(), historisch: true, nr: a.nr || '', datum: a.datum || '', von: a.von || '', bis: a.bis || '', faellig: a.faellig || '', ziel: a.ziel === undefined ? '' : a.ziel,
        kundeId: '', kunde: { nr: a.kundenNr || '', name: a.name || '', zusatz: a.zusatz || '', anrede: '', strasse: a.strasse || '', plz: a.plz || '', ort: a.ort || '' },
        objekt: a.objekt || '', angebotNr: a.angebotNr || '', ku: a.ku !== undefined ? !!a.ku : (a.ust ? false : !!S.einst.ku),
        ustSatz: a.ustSatz !== undefined ? a.ustSatz : S.einst.ustSatz, betrag: zahl2(a.gesamt), netto: a.ku ? '' : zahl2(a.netto),
        positionen: (a.positionen || []).map((p, i) => ({ text: p.text, menge: p.menge === null ? '' : L.zahl(p.menge, p.menge % 1 ? 2 : 0), einheit: p.einheit || '', preis: zahl2(p.preis), unsicher: !!(a.unsicher && a.unsicher['pos' + i]) })),
        zahlStatus: 'offen', zahlungen: [], storniertDurch: '', dateiId: '', dateiName: datei ? datei.name : '' };
      // Kunde aus der Kundenliste zuordnen (Kundennummer, sonst Name)
      const nm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
      const k = (a.kundenNr && S.kunden.find(x => nm(x.nr) === nm(a.kundenNr) && (!a.name || nm(x.name) === nm(a.name)))) || (a.name && S.kunden.find(x => nm(x.name) === nm(a.name)));
      if (k) {
        E.kundeId = k.id; E.kunde.nr = k.nr; E.kunde.anrede = k.anrede || '';
        for (const f of ['name', 'zusatz', 'strasse', 'plz', 'ort']) if (!E.kunde[f]) E.kunde[f] = k[f] || '';
      }
      if (E.ziel === '' && E.faellig && E.datum) E.ziel = Math.round((L.parseIso(E.faellig) - L.parseIso(E.datum)) / 86400000);
    }
    const nrInfo = IMP.liste.length ? ` (${IMP.index + 1}/${IMP.liste.length})` : '';
    // gelb: wichtige Angabe, die in der PDF nicht erkannt wurde und noch leer ist
    const WICHTIG = ['nr', 'datum', 'faellig', 'gesamt', 'name', 'strasse', 'plz', 'ort'];
    const unsicher = (a && a.unsicher) || {};
    const mark = (key, v) => (a && !vorhanden && ((WICHTIG.includes(key) && !er[key] && String(v === undefined || v === null ? '' : v).trim() === '') || unsicher[key])) ? 'pruefen' : '';
    const hinweise = a && !vorhanden && window.Scanner ? Scanner.plausibel(a) : [];
    const scan = datei && datei.quelle === 'scan';
    const fe = (pfad, label, typ, extra, key) => {
      const v = pfad.split('.').reduce((o, k) => (o ? o[k] : ''), E);
      return `<label class="${mark(key || pfad, v)}">${label}<input data-h="${pfad}" type="${typ || 'text'}" value="${esc(v)}" ${extra || ''}></label>`;
    };
    const kundenOpts = `<option value="">– nicht in der Kundenliste –</option>` + S.kunden.slice().sort((x, y) => x.name.localeCompare(y.name, 'de'))
      .map(k => `<option value="${k.id}" ${k.id === E.kundeId ? 'selected' : ''}>${esc(k.name)}${k.zusatz ? ' (' + esc(k.zusatz) + ')' : ''} · ${esc(k.nr)}</option>`).join('');
    seite((vorhanden ? 'Import korrigieren' : 'Rechnung importieren') + nrInfo, `
      ${datei ? `<div class="karte"><div class="k-titel">${scan ? 'Scan' : 'Original-PDF'}</div><p><b>${esc(datei.name)}</b> · ${Math.round(datei.u8.length / 1024)} KB</p>
        ${scan ? `<p class="klein grau">${datei.originale.length} Originalfoto(s) werden unverändert gespeichert, dazu eine PDF aus den aufbereiteten Seiten.</p>` : '<p class="klein grau">Die Datei wird unverändert gespeichert.</p>'}
        ${a && a.ocr ? `<p class="klein"><b>Texterkennung:</b> Die Werte wurden aus dem Bild gelesen (Lesesicherheit ${Math.round(a.ocrKonf || 0)} %). Bitte <b>alle</b> Angaben mit dem Original vergleichen.</p>` : ''}
        ${a && !fehler ? '<p class="klein grau">Gelb markierte Felder wurden nicht sicher erkannt – bitte alle Angaben prüfen.</p>' : ''}
        ${fehler ? `<p class="rottext klein">${esc(fehler)}</p>` : ''}</div>` : ''}
      ${hinweise.length ? `<div class="karte warnrand"><div class="k-titel">Bitte prüfen</div>${hinweise.map(x => `<p class="klein">${esc(x)}</p>`).join('')}</div>` : ''}
      ${vorhanden ? `<div class="karte"><p class="klein grau">Importierte Rechnung${vorhanden.dateiName ? ' · Original-PDF: ' + esc(vorhanden.dateiName) + ' (bleibt unverändert)' : ''}. Änderungen betreffen nur die erfassten Angaben.</p></div>` : ''}
      <div class="karte form"><div class="k-titel">Rechnung</div>
        ${fe('nr', 'Original-Rechnungsnummer *', 'text', 'autocapitalize="characters" autocomplete="off"')}
        <div class="zwei">${fe('datum', 'Rechnungsdatum *', 'date')}${fe('faellig', 'Zahlbar bis', 'date')}</div>
        <div class="zwei">${fe('von', 'Leistungszeitraum von', 'date')}${fe('bis', 'bis', 'date')}</div>
        <div class="zwei">${fe('ziel', 'Zahlungsziel (Tage)', 'number', 'inputmode="numeric"')}${fe('angebotNr', 'Bezug Angebot (optional)')}</div>
        ${fe('objekt', 'Objekt / Leistungsort (optional)')}
      </div>
      <div class="karte form"><div class="k-titel">Kunde und Rechnungsanschrift</div>
        <label>Kunde in der App<select id="impKunde">${kundenOpts}</select></label>
        ${fe('kunde.name', 'Name / Firma *', 'text', '', 'name')}${fe('kunde.zusatz', 'Zusatz / Ansprechpartner', 'text', '', 'zusatz')}
        ${fe('kunde.strasse', 'Straße und Hausnummer', 'text', '', 'strasse')}
        <div class="zwei">${fe('kunde.plz', 'PLZ', 'text', 'inputmode="numeric"', 'plz')}${fe('kunde.ort', 'Ort', 'text', '', 'ort')}</div>
      </div>
      <div class="karte form"><div class="k-titel">Betrag</div>
        <label class="schalter"><input type="checkbox" data-h="ku" ${E.ku ? 'checked' : ''}><span>Kleinunternehmer (ohne Umsatzsteuer)</span></label>
        ${fe('betrag', 'Rechnungsbetrag (Gesamtbetrag) € *', 'text', 'inputmode="decimal"', 'gesamt')}
        <div class="zwei" id="ustFelder" style="${E.ku ? 'display:none' : ''}">${fe('netto', 'Nettobetrag €', 'text', 'inputmode="decimal"')}<label>USt-Satz %<input data-h="ustSatzProzent" inputmode="decimal" value="${L.zahl(L.num(E.ustSatz) * 100, 0)}"></label></div>
        <p class="klein grau">Der Rechnungsbetrag ist der Originalbetrag der Rechnung und wird unverändert übernommen. Negative Beträge = Stornorechnung/Gutschrift.</p>
      </div>
      <div class="k-titel aussen">Positionen</div>
      <div id="impPos"></div>
      <button class="btn hell voll" id="impPosNeu">+ Position hinzufügen</button>
      <div class="karte form"><div class="k-titel">Zahlungsstatus</div>
        <label>Status<select data-h="zahlStatus">${[['offen', 'Offen (noch nicht bezahlt)'], ['bezahlt', 'Vollständig bezahlt'], ['teilweise', 'Teilweise bezahlt']].map(x => `<option value="${x[0]}" ${E.zahlStatus === x[0] ? 'selected' : ''}>${x[1]}</option>`).join('')}</select></label>
        <div id="impZahl"></div>
        <div class="zeile"><span>Noch offen</span><b id="impOffen"></b></div>
        ${fe('storniertDurch', 'Storniert durch Rechnung Nr. (nur falls storniert)')}
      </div>
      <div id="impFehler"></div>
      <div class="leiste">${IMP.liste.length && !vorhanden ? '<button class="btn hell" id="impSkip">Überspringen</button>' : ''}<button class="btn primaer ${IMP.liste.length && !vorhanden ? '' : 'voll'}" id="impSave">${IMP.liste.length > IMP.index + 1 && !vorhanden ? 'Speichern & weiter' : 'Speichern'}</button></div>`,
    { zurueck: vorhanden ? '#/rechnung/' + vorhanden.id : '#/import', tab: 're', leiste: true });

    const betrag = () => L.parseZahl(E.betrag);
    function posRender() {
      $('#impPos').innerHTML = E.positionen.map((p, i) => `<div class="karte form pos${p.unsicher ? ' warnrand' : ''}" data-i="${i}"><div class="pos-kopf"><b>Position ${i + 1}${p.unsicher ? ' <span class="chip warn">unsicher</span>' : ''}</b><button class="btn mini rot-text" data-pdel="${i}">Entfernen</button></div>
        <label>Beschreibung<textarea data-p="text" rows="2">${esc(p.text)}</textarea></label>
        <div class="drei"><label>Menge<input data-p="menge" inputmode="decimal" value="${esc(p.menge)}"></label><label>Einheit<input data-p="einheit" value="${esc(p.einheit)}"></label><label>Einzelpreis €<input data-p="preis" inputmode="decimal" value="${esc(p.preis)}"></label></div></div>`).join('')
        || '<p class="klein grau aussen">Keine Positionen erkannt. Optional hinzufügen – maßgeblich bleibt der Rechnungsbetrag.</p>';
      $$('[data-pdel]').forEach(b => b.onclick = () => { E.positionen.splice(Number(b.dataset.pdel), 1); posRender(); pruefHinweis(); });
    }
    function zahlRender() {
      const z = $('#impZahl');
      if (E.zahlStatus === 'offen') z.innerHTML = '';
      else if (E.zahlStatus === 'bezahlt') {
        const d = (E.zahlungen[0] && E.zahlungen[0].datum) || '';
        z.innerHTML = `<label class="${d ? '' : 'pruefen'}">Bezahlt am *<input type="date" data-zb="datum" value="${esc(d)}"></label>`;
      } else {
        if (!E.zahlungen.length) E.zahlungen.push({ datum: '', betrag: '', notiz: '' });
        z.innerHTML = E.zahlungen.map((x, i) => `<div class="zwei" data-zi="${i}"><label>Zahlung ${i + 1} am<input type="date" data-z="datum" value="${esc(x.datum)}"></label><label>Betrag €<input data-z="betrag" inputmode="decimal" value="${esc(x.betrag)}"></label></div>`).join('')
          + '<button class="btn hell voll" id="impZNeu">+ Weitere Zahlung</button>';
        $('#impZNeu').onclick = () => { E.zahlungen.push({ datum: '', betrag: '', notiz: '' }); zahlRender(); };
      }
      offenAnzeigen();
    }
    function zahlungen() {
      const g = betrag();
      if (E.zahlStatus === 'offen' || !(g > 0)) return [];
      if (E.zahlStatus === 'bezahlt') return [{ datum: (E.zahlungen[0] && E.zahlungen[0].datum) || '', betrag: L.round2(g), notiz: 'Import' }];
      return E.zahlungen.filter(x => x.datum || String(x.betrag).trim()).map(x => ({ datum: x.datum, betrag: L.round2(L.parseZahl(x.betrag)), notiz: x.notiz || 'Import' }));
    }
    function offenAnzeigen() {
      const g = betrag();
      const b = zahlungen().reduce((s, x) => s + (L.num(x.betrag) || 0), 0);
      $('#impOffen').textContent = g < 0 || E.storniertDurch ? L.eur(0) : L.eur(L.round2((g || 0) - b));
    }
    function pruefHinweis() {
      const posSumme = L.round2(E.positionen.reduce((s, p) => s + L.posBetrag({ menge: L.parseZahl(p.menge), preis: L.parseZahl(p.preis) }), 0));
      const vergleich = E.ku ? betrag() : (String(E.netto).trim() ? L.parseZahl(E.netto) : null);
      const h = E.positionen.length && vergleich !== null && Math.abs(posSumme - vergleich) > 0.005
        ? `<div class="karte warnrand"><p class="klein">Hinweis: Die Positionen ergeben ${L.eur(posSumme)}, der ${E.ku ? 'Rechnungsbetrag' : 'Nettobetrag'} ist ${L.eur(vergleich)}. Gespeichert wird der Originalbetrag – bitte Positionen prüfen.</p></div>` : '';
      $('#impFehler').innerHTML = h;
    }
    posRender(); zahlRender(); pruefHinweis();

    const set = e => {
      const el = e.target;
      if (el.dataset.h) {
        const tl = el.dataset.h.split('.');
        let o = E;
        for (const k of tl.slice(0, -1)) o = o[k];
        const k = tl[tl.length - 1];
        if (el.type === 'checkbox') o[k] = el.checked; else if (k === 'ustSatzProzent') E.ustSatz = L.parseZahl(el.value) / 100; else o[k] = el.value;
        if (k === 'ku') $('#ustFelder').style.display = E.ku ? 'none' : '';
        if (k === 'zahlStatus') { if (e.type === 'change') zahlRender(); }
        if ((k === 'ziel' || k === 'datum') && E.datum && String(E.ziel).trim() !== '' && e.type === 'change') { E.faellig = L.plusTage(E.datum, L.num(E.ziel)); const ff = $('[data-h=faellig]'); if (ff) ff.value = E.faellig; }
        if (k === 'faellig' && E.datum && E.faellig && e.type === 'change') { E.ziel = Math.round((L.parseIso(E.faellig) - L.parseIso(E.datum)) / 86400000); const zf = $('[data-h=ziel]'); if (zf) zf.value = E.ziel; }
        el.closest('label') && el.closest('label').classList.remove('pruefen');
      } else if (el.dataset.p) {
        E.positionen[Number(el.closest('[data-i]').dataset.i)][el.dataset.p] = el.value;
      } else if (el.dataset.zb) {
        E.zahlungen = [{ datum: el.value, betrag: '', notiz: '' }];
        el.closest('label').classList.toggle('pruefen', !el.value);
      } else if (el.dataset.z) {
        E.zahlungen[Number(el.closest('[data-zi]').dataset.zi)][el.dataset.z] = el.value;
      } else if (el.id === 'impKunde') {
        const k = kundeVon(el.value);
        E.kundeId = k ? k.id : '';
        if (k) {
          Object.assign(E.kunde, { nr: k.nr, anrede: k.anrede || '' });
          for (const f of ['name', 'zusatz', 'strasse', 'plz', 'ort']) { if (!String(E.kunde[f] || '').trim()) { E.kunde[f] = k[f] || ''; const x = $(`[data-h="kunde.${f}"]`); if (x) x.value = E.kunde[f]; } }
        } else E.kunde.nr = '';
      }
      offenAnzeigen(); pruefHinweis();
    };
    $('#inhalt').addEventListener('input', set); $('#inhalt').addEventListener('change', set);
    $('#impPosNeu').onclick = () => { E.positionen.push({ text: '', menge: '1', einheit: 'Psch.', preis: '' }); posRender(); };
    const skip = $('#impSkip');
    if (skip) skip.onclick = () => { IMP.meldungen.push((datei ? datei.name : 'Eintrag') + ': übersprungen.'); IMP.index++; importNaechste(); };

    $('#impSave').onclick = async () => {
      const f = [];
      const nr = String(E.nr || '').trim();
      const g = betrag();
      if (!nr) f.push('Bitte die Original-Rechnungsnummer eintragen.');
      const dup = nr && doppelteNr(nr, E.id);
      if (dup) f.push(`Die Rechnungsnummer ${dup.nr} ist bereits vorhanden (${dup.historisch ? 'importiert' : 'in der App erstellt'}). Bestehende Rechnungen werden nicht überschrieben.`);
      if (!E.datum) f.push('Bitte das Rechnungsdatum eintragen.');
      if (!String(E.kunde.name || '').trim()) f.push('Bitte den Kunden (Name/Firma) eintragen.');
      if (!g) f.push('Bitte den Rechnungsbetrag eintragen.');
      if (E.von && E.bis && E.bis < E.von) f.push('Der Leistungszeitraum ist ungültig (bis vor von).');
      const z = zahlungen();
      if (g > 0 && E.zahlStatus !== 'offen') {
        if (!z.length || z.some(x => !x.datum)) f.push('Bitte das Datum jeder Zahlung eintragen.');
        if (z.some(x => !(x.betrag > 0))) f.push('Bitte für jede Zahlung einen Betrag eintragen.');
        if (L.round2(z.reduce((s, x) => s + x.betrag, 0)) > L.round2(g)) f.push('Die Zahlungen sind höher als der Rechnungsbetrag.');
      }
      if (!E.ku && String(E.netto).trim() && Math.abs(L.parseZahl(E.netto)) > Math.abs(g)) f.push('Der Nettobetrag ist höher als der Rechnungsbetrag.');
      if (f.length) {
        $('#impFehler').innerHTML = `<div class="karte warnrand" id="impFehlerKarte">${f.map(x => `<p class="rottext">${esc(x)}</p>`).join('')}</div>`;
        $('#impFehlerKarte').scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      const jetzt = new Date().toISOString();
      const ziel = String(E.ziel).trim() === '' ? (E.faellig ? Math.round((L.parseIso(E.faellig) - L.parseIso(E.datum)) / 86400000) : L.num(S.einst.zahlungsziel)) : L.num(E.ziel);
      const r = {
        id: E.id, historisch: true, art: g < 0 ? 'storno' : 'rechnung', nr, datum: E.datum, von: E.von || '', bis: E.bis || (E.von ? L.monatsende(E.von) : ''),
        ziel, faellig: E.faellig || L.plusTage(E.datum, ziel), kundeId: E.kundeId || '', kunde: Object.assign({}, E.kunde),
        objekt: String(E.objekt || '').trim(), angebotNr: String(E.angebotNr || '').trim(), ku: !!E.ku, ustSatz: E.ku ? 0 : L.num(E.ustSatz),
        betrag: L.round2(g), netto: !E.ku && String(E.netto).trim() ? L.round2(L.parseZahl(E.netto)) : '',
        positionen: E.positionen.filter(p => String(p.text).trim() || String(p.preis).trim()).map(p => ({ text: String(p.text).trim(), menge: String(p.menge).trim() === '' ? 1 : L.parseZahl(p.menge), einheit: String(p.einheit).trim(), preis: L.parseZahl(p.preis) })),
        zahlungen: g > 0 ? z : [], storniertDurch: String(E.storniertDurch || '').trim() || undefined,
        dateiId: vorhanden ? vorhanden.dateiId || '' : '', dateiName: vorhanden ? vorhanden.dateiName || '' : '',
        importiert: vorhanden ? vorhanden.importiert : jetzt, erstellt: vorhanden ? vorhanden.erstellt : jetzt, geaendert: jetzt
      };
      if (!r.storniertDurch) delete r.storniertDurch;
      let dateiRec = null;
      if (datei) {
        dateiRec = { id: 'd' + uid(), name: datei.name, mime: 'application/pdf', groesse: datei.u8.length, hash: datei.hash, base64: zuB64(datei.u8), erstellt: jetzt };
        if (datei.quelle === 'scan') {
          // Originalfotos unverändert (Bytes wie aufgenommen) zusätzlich zur erzeugten PDF
          dateiRec.quelle = 'scan';
          dateiRec.originale = datei.originale.map(o => ({ name: o.name, mime: o.mime, groesse: o.u8.length, hash: o.hash, base64: zuB64(o.u8) }));
          dateiRec.groesse += datei.originale.reduce((x, o) => x + o.u8.length, 0);
        }
        r.dateiId = dateiRec.id; r.dateiName = datei.name;
      }
      // Kontrolle direkt vor dem Speichern gegen den gespeicherten Stand (nichts überschreiben)
      const frisch = await DB.alle('rechnungen');
      if (frisch.some(x => x.nr && x.id !== r.id && L.nrSchluessel(x.nr) === L.nrSchluessel(r.nr))) { toast('Rechnungsnummer ' + r.nr + ' ist bereits vorhanden', 'rot'); return; }
      if (!vorhanden && frisch.some(x => x.id === r.id)) { toast('Diese Rechnung wurde bereits gespeichert', 'rot'); return; }
      await DB.speichereMitDatei('rechnungen', r, dateiRec);
      await laden();
      if (vorhanden) { toast('Angaben gespeichert', 'ok'); gehe('#/rechnung/' + r.id); return; }
      IMP.gespeichert++;
      if (datei && datei.quelle === 'scan') scanZuruecksetzen();
      if (IMP.liste.length) { toast('Rechnung ' + r.nr + ' importiert', 'ok'); IMP.index++; return importNaechste(); }
      toast('Rechnung ' + r.nr + ' importiert', 'ok');
      gehe('#/rechnung/' + r.id);
    };
  }

  function historischDetail(r) {
    const i = reInfo(r);
    const storno = r.art === 'storno';
    const k = r.kunde || {};
    let original = null;
    seite(r.nr, `
      <div class="karte">
        <div class="zeile"><span class="gross-name">${esc(k.name)}</span>${chip(i.status)}</div>
        <div class="klein grau">${L.dt(r.datum)}${r.objekt ? ' · ' + esc(r.objekt) : ''}${r.von ? '<br>Leistungszeitraum ' + L.dt(r.von) + ' – ' + L.dt(r.bis) : ''}</div>
        <div class="zeile gesamt"><span>Gesamtbetrag</span><b>${L.eur(i.gesamt)}</b></div>
        ${storno ? '' : `<div class="zeile"><span>Bezahlt</span><b>${L.eur(i.bezahlt)}</b></div><div class="zeile"><span>Offen</span><b class="${i.offen > 0 ? 'rottext' : ''}">${L.eur(i.offen)}</b></div>
        <div class="klein grau">Fällig am ${L.dt(r.faellig)}${r.storniertDurch ? ' · storniert durch ' + esc(r.storniertDurch) : ''}</div>`}
        <p class="klein"><span class="chip grau">Importiert</span> Historische Rechnung – Nummer, Datum und Betrag sind Originalwerte (importiert am ${L.dt(String(r.importiert || '').slice(0, 10))}).</p>
      </div>
      ${r.dateiId ? `<div class="schnell"><button class="btn gross primaer" id="origTeilen">Original-PDF teilen</button><button class="btn gross hell" id="origAnsehen">Original-PDF ansehen</button></div><div id="origFotos"></div>`
        : `<div class="karte"><p class="klein grau">Kein Original-PDF gespeichert.</p><label class="btn hell voll datei">Original-PDF hinzufügen<input type="file" id="origNeu" accept="application/pdf,.pdf"></label></div>`}
      <div class="karte"><div class="k-titel">Rechnungsanschrift</div><p class="klein">${[k.name, k.zusatz, k.strasse, [k.plz, k.ort].filter(Boolean).join(' ')].filter(Boolean).map(esc).join('<br>')}${k.nr ? '<br><span class="grau">Kundennummer ' + esc(k.nr) + '</span>' : ''}</p></div>
      ${storno || r.storniertDurch ? '' : `<div class="karte"><div class="k-titel">Zahlungseingänge</div>
        ${(r.zahlungen || []).length ? r.zahlungen.map((z, n) => `<div class="listzeile"><div><b>${L.eur(z.betrag)}</b><small>${L.dt(z.datum)}${z.notiz ? ' · ' + esc(z.notiz) : ''}</small></div><button class="btn mini rot-text" data-zdel="${n}">Entfernen</button></div>`).join('') : '<p class="leer">Noch keine Zahlung erfasst.</p>'}
        ${i.offen > 0 ? '<button class="btn gross primaer voll" id="zahlung">Zahlung erfassen</button>' : ''}</div>`}
      <div class="karte"><div class="k-titel">Positionen</div>
        ${(r.positionen || []).length ? r.positionen.map(p => `<div class="listzeile"><div><b>${esc(p.text)}</b><small>${L.menge(p.menge)} ${esc(p.einheit)} × ${L.eur(p.preis)}</small></div><b>${L.eur(L.posBetrag(p))}</b></div>`).join('') : '<p class="leer">Keine Positionen erfasst.</p>'}</div>
      <div class="karte aktionen"><div class="k-titel">Weitere Aktionen</div>
        <a class="btn hell voll" href="#/import/${r.id}">Angaben korrigieren</a>
        <button class="btn hell voll rot-text" id="impDel">Import entfernen</button>
        <p class="klein grau">„Import entfernen“ löscht nur den Eintrag in der App (z. B. bei versehentlich doppelt importierten Rechnungen) – nicht die versendete Rechnung.</p></div>`,
    { zurueck: '#/rechnungen', tab: 're' });
    if (r.dateiId) {
      DB.datei(r.dateiId).then(d => {
        original = d ? new File([ausB64(d.base64)], d.name || (r.nr + '.pdf'), { type: 'application/pdf' }) : null;
        const box = $('#origFotos');
        if (d && d.originale && d.originale.length && box) {
          box.innerHTML = `<div class="karte"><p class="klein grau">Gescannte Rechnung · ${d.originale.length} Originalfoto(s) unverändert gespeichert.</p><button class="btn hell voll" id="fotosTeilen">Originalfotos teilen</button></div>`;
          $('#fotosTeilen').onclick = () => teilenMehrere(d.originale.map(o => new File([ausB64(o.base64)], o.name, { type: o.mime })), r.nr);
        }
      });
      $('#origTeilen').onclick = () => { if (original) teilen(original, r.nr); else toast('PDF wird geladen …'); };
      $('#origAnsehen').onclick = () => {
        if (!original) { toast('PDF wird geladen …'); return; }
        const url = URL.createObjectURL(original);
        const w = window.open(url, '_blank');
        if (!w) location.href = url;
        setTimeout(() => URL.revokeObjectURL(url), 120000);
      };
    } else {
      $('#origNeu').onchange = async e => {
        const f = e.target.files[0];
        if (!f) return;
        const u8 = new Uint8Array(await f.arrayBuffer());
        const hash = await pruefsumme(u8);
        if ((await DB.dateiInfos()).some(x => x.hash === hash)) { toast('Diese PDF ist bereits gespeichert', 'rot'); return; }
        const jetzt = new Date().toISOString();
        const d = { id: 'd' + uid(), name: f.name, mime: 'application/pdf', groesse: u8.length, hash, base64: zuB64(u8), erstellt: jetzt };
        const neu = klon(r); neu.dateiId = d.id; neu.dateiName = f.name; neu.geaendert = jetzt;
        await DB.speichereMitDatei('rechnungen', neu, d); await laden();
        toast('Original-PDF gespeichert', 'ok'); route();
      };
    }
    const z = $('#zahlung');
    if (z) z.onclick = async () => {
      const w = await dialog('Zahlung erfassen', `<label>Betrag €<input name="betrag" inputmode="decimal" value="${L.zahl(i.offen, 2)}"></label>
        <label>Datum<input name="datum" type="date" value="${L.heute()}"></label><label>Notiz (optional)<input name="notiz"></label>`,
      [{ text: 'Abbrechen', art: 'hell' }, { text: 'Speichern', art: 'primaer', wert: 'werte', pruefe: x => L.parseZahl(x.betrag) > 0 && !!x.datum }]);
      if (!w) return;
      const neu = klon(r);
      neu.zahlungen = (neu.zahlungen || []).concat({ datum: w.datum, betrag: L.round2(L.parseZahl(w.betrag)), notiz: w.notiz });
      neu.geaendert = new Date().toISOString();
      await DB.speichere('rechnungen', neu); await laden();
      toast('Zahlung gespeichert', 'ok'); route();
    };
    $$('[data-zdel]').forEach(b => b.onclick = async () => {
      if (!await bestaetigen('Zahlung entfernen?', 'Die Zahlung wird aus der Rechnung entfernt.', 'Entfernen', true)) return;
      const neu = klon(r); neu.zahlungen.splice(Number(b.dataset.zdel), 1);
      await DB.speichere('rechnungen', neu); await laden(); route();
    });
    $('#impDel').onclick = async () => {
      const w = await dialog('Import entfernen?', `<p>Die importierte Rechnung <b>${esc(r.nr)}</b>${r.dateiId ? ' und die gespeicherte Original-PDF werden' : ' wird'} aus der App entfernt.</p><label>Zur Bestätigung die Rechnungsnummer eingeben<input name="nr" autocomplete="off"></label>`,
        [{ text: 'Abbrechen', art: 'hell' }, { text: 'Entfernen', art: 'rot', wert: 'werte', pruefe: x => x.nr.trim().toUpperCase() === r.nr.toUpperCase() }]);
      if (!w) return;
      await DB.loescheMitDatei('rechnungen', r.id, r.dateiId); await laden();
      toast('Import entfernt'); gehe('#/import');
    };
  }

  // ------------------------------------------------------------------ Router
  async function route() {
    if (seite.verlassen) { const v = seite.verlassen; seite.verlassen = null; try { await v(); } catch (e) { /* ignorieren */ } }
    window.onbeforeunload = null;
    const h = location.hash.replace(/^#\/?/, '');
    const [pfad, qs] = h.split('?');
    const q = new URLSearchParams(qs || '');
    const t = pfad.split('/');
    if (!S.einst && t[0] !== '') { gehe('#/'); return; }
    switch (t[0]) {
      case '': return dashboard();
      case 'rechnungen': return rechnungsListe(q.get('f'));
      case 'angebote': return angebotsListe(q.get('f'));
      case 'rechnung': {
        if (t[1] === 'neu') return editor('RE', neuerBeleg('RE'), true);
        const r = S.rechnungen.find(x => x.id === t[1]);
        return r ? rechnungDetail(r) : (location.hash = '#/rechnungen');
      }
      case 'angebot': {
        if (t[1] === 'neu') return editor('ANG', neuerBeleg('ANG'), true);
        const a = S.angebote.find(x => x.id === t[1]);
        return a ? angebotDetail(a) : (location.hash = '#/angebote');
      }
      case 'kunden': return kundenListe();
      case 'kunde': return kundeEditor(t[1] === 'neu' ? null : kundeVon(t[1]), q.get('zurueck'));
      case 'leistungen': return leistungsListe();
      case 'leistung': return leistungEditor(t[1] === 'neu' ? null : leistungVon(t[1]));
      case 'mehr': return mehr();
      case 'einstellungen': return einstellungen();
      case 'sicherung': return sicherung();
      case 'hilfe': return hilfe();
      case 'diagnose': return diagnose();
      case 'scan': return scanSeite();
      case 'import': {
        if (!t[1]) return importStart();
        const r = S.rechnungen.find(x => x.id === t[1] && x.historisch);
        return r ? importFormular(null, null, '', r) : gehe('#/import');
      }
      default: gehe('#/');
    }
  }
  // Inhalt bei jedem Seitenwechsel neu aufbauen (entfernt alte Listener)
  function gehe(h) { if (location.hash === h) { neuerInhalt(); route(); } else location.hash = h; }
  function neuerInhalt() { const alt = $('#inhalt'); const n = alt.cloneNode(false); alt.replaceWith(n); }
  window.addEventListener('hashchange', () => { neuerInhalt(); route(); });
  // iOS: Nach dem Schließen der Tastatur kann das Dokument verschoben bleiben – Rahmen wieder an den Bildschirm setzen.
  document.addEventListener('focusout', () => setTimeout(() => {
    const a = document.activeElement;
    if (!(a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) && (window.scrollY || window.scrollX)) window.scrollTo(0, 0);
  }, 120));

  // Beschreibung einer gespeicherten Änderung (für die Liste der Sicherungspunkte)
  function anlassText(i) {
    if (i.art === 'meta') return i.key === 'logo' ? 'Logo geändert' : 'Einstellungen geändert';
    if (i.art === 'import') return 'Backup/Startdaten eingespielt';
    if (i.art === 'wiederherstellung') return 'Sicherungspunkt wiederhergestellt';
    const o = i.obj || {};
    const loesch = i.art === 'loeschen';
    switch (i.store) {
      case 'kunden': return loesch ? 'Kunde gelöscht' : 'Kunde „' + (o.name || '') + '“';
      case 'leistungen': return loesch ? 'Leistung gelöscht' : 'Leistung „' + (o.bezeichnung || '') + '“';
      case 'angebote': return loesch ? 'Angebot gelöscht' : o.nr ? 'Angebot ' + o.nr : 'Angebotsentwurf';
      case 'rechnungen': return loesch ? 'Rechnung/Entwurf gelöscht' : o.nr ? (o.historisch ? 'Importierte Rechnung ' : (o.art === 'storno' ? 'Stornorechnung ' : 'Rechnung ')) + o.nr : 'Rechnungsentwurf';
      default: return 'Änderung';
    }
  }

  // Veraltete Datenstände vermeiden: Hat ein anderes Fenster (z. B. ein zweiter Safari-Tab) Daten geändert,
  // werden sie neu geladen – außer während einer noch nicht gespeicherten Eingabe.
  const kanal = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('derletal-daten') : null;
  let eigeneRevision = 0;
  async function aktualitaetPruefen() {
    if (!S.einst) return;
    let rev;
    try { rev = await DB.meta('revision') || 0; } catch (e) { return; }
    if (rev === S.meta.revision || rev === eigeneRevision) return;
    if (aktiverSpeicher && aktiverSpeicher.offen) return;
    if (document.querySelector('.modal')) return;
    await laden();
    neuerInhalt(); route();
  }
  DB.beobachten(async () => {
    try { eigeneRevision = await DB.meta('revision') || 0; } catch (e) { /* ignorieren */ }
    if (kanal) kanal.postMessage({ revision: eigeneRevision });
  });
  if (kanal) kanal.onmessage = () => aktualitaetPruefen();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) aktualitaetPruefen(); });

  // Startbildschirm: nur beim echten App-Start (statisch in index.html); bleibt etwa 1 s ab Seitenstart sichtbar,
  // länger nur, solange tatsächlich geladen wird – keine künstliche Wartezeit danach
  function startbildWeg() {
    const s = document.getElementById('start');
    if (!s || s.dataset.weg) return;
    s.dataset.weg = '1';
    setTimeout(() => { s.classList.add('aus'); setTimeout(() => s.remove(), 260); }, Math.max(0, 1000 - performance.now()));
  }
  async function start() {
    $('#tabs').innerHTML = [['start', '#/', 'Start'], ['re', '#/rechnungen', 'Rechnungen'], ['ang', '#/angebote', 'Angebote'], ['kunden', '#/kunden', 'Kunden'], ['mehr', '#/mehr', 'Mehr']]
      .map(x => `<a href="${x[1]}" data-tab="${x[0]}">${svg(ICON[x[0]])}<span>${x[2]}</span></a>`).join('');
    try {
      await laden();
    } catch (e) {
      $('#inhalt').innerHTML = '<div class="karte"><p>Der lokale Speicher ist nicht verfügbar. Bitte die App nicht im privaten Safari-Modus öffnen.</p></div>';
      startbildWeg();
      return;
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    Sicherungen.start(anlassText);
    route();
    startbildWeg();
    // Service Worker: beim Start und bei jeder Rückkehr in die App aktiv nach einer neuen Version fragen
    // (sonst entscheidet der Browser selbst, wann er prüft – neue Dateien wie App-Icons kämen dann verspätet an)
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').then(reg => {
      reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    }).catch(() => {});
  }
  // Interne Schnittstelle (dienste.js): die App stellt ihre bestehenden Funktionen bereit; Freigaben werden hier bestätigt
  if (window.Dienste) Dienste.verbinden({
    S: () => S, laden, kundeVon, neuerBeleg, reInfo, rechnungVoll, angebotVoll, pdfDatei, pruefen,
    festschreiben: async (typ, id) => { const ok = await festschreiben(typ, id); if (ok) route(); return ok; },
    bestaetigen: (t, x, b) => bestaetigen(t, x, b)
  });
  // Direkter Zugriff auf den App-Zustand nur im Testmodus (automatische Tests), nicht im normalen Betrieb
  try { if (localStorage.getItem('derletal-testmodus') === '1') window.BelegeApp = { S, laden, route }; } catch (e) { /* kein Testmodus */ }
  start();
})();
