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
    grenzeVorjahr: 25000, grenzeLfd: 100000, umsatzVorjahr2025: 0, altumsatz2026: 0
  };

  // ------------------------------------------------------------------ Zustand
  const S = { einst: null, logo: null, logoBytes: null, kunden: [], leistungen: [], angebote: [], rechnungen: [], meta: {} };
  async function laden() {
    S.einst = await DB.meta('einstellungen');
    if (S.einst) S.einst = Object.assign(klon(STANDARD), S.einst, { firma: Object.assign(klon(STANDARD.firma), S.einst.firma), texte: Object.assign(klon(STANDARD.texte), S.einst.texte) });
    S.logo = await DB.meta('logo') || null;
    S.logoBytes = S.logo ? Uint8Array.from(atob(S.logo.base64), c => c.charCodeAt(0)) : null;
    for (const s of DB.STORES) S[s] = await DB.alle(s);
    S.meta.letztesBackup = await DB.meta('letztesBackup') || null;
    S.meta.aenderungen = await DB.meta('aenderungen') || 0;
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
  function reSumme(r) { const v = rechnungVoll(r); return L.rechnungSummen(aktivePos(v), v.ku !== false, v.ustSatz); }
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
    $('#kopf').innerHTML = `${opt.zurueck ? `<a class="zurueck" href="${opt.zurueck}">‹ Zurück</a>` : '<span></span>'}<h1>${esc(titel)}</h1>${opt.rechts || logo || '<span></span>'}`;
    $('#inhalt').innerHTML = inhalt;
    $('#inhalt').scrollTop = 0;
    window.scrollTo(0, 0);
    const tab = opt.tab || '';
    $$('#tabs a').forEach(a => a.classList.toggle('aktiv', a.dataset.tab === tab));
    document.body.classList.toggle('mit-leiste', !!opt.leiste);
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
    let ku = '';
    if (S.einst.ku) {
      const lfd = umsatz(j) + (j === 2026 ? L.num(S.einst.altumsatz2026) : 0);
      const vj = j - 1 <= 2025 ? L.num(S.einst.umsatzVorjahr2025) : umsatz(j - 1) + (j - 1 === 2026 ? L.num(S.einst.altumsatz2026) : 0);
      const ok = lfd <= S.einst.grenzeLfd && vj <= S.einst.grenzeVorjahr;
      ku = `<div class="karte ${ok ? '' : 'warnrand'}"><div class="k-titel">Kleinunternehmerregelung</div>
        <div class="zeile"><span>Umsatz ${j}</span><b>${L.eur(lfd)}</b></div><div class="balken"><i style="width:${Math.min(100, lfd / S.einst.grenzeLfd * 100)}%"></i></div>
        <div class="zeile klein"><span>Grenze ${L.eur(S.einst.grenzeLfd)} · Vorjahr ${L.eur(vj)} (Grenze ${L.eur(S.einst.grenzeVorjahr)})</span></div>
        ${ok ? '' : '<p class="rottext">Achtung: Eine Umsatzgrenze ist überschritten – bitte steuerlich prüfen lassen.</p>'}</div>`;
    }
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
        <a class="kachel" href="#/rechnungen"><small>Rechnungen ${j}</small><b>${L.eur(umsatz(j))}</b><span>${res.filter(x => L.jahr(x.r.datum) === j && x.r.art !== 'storno').length} festgeschrieben</span></a>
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
    return `<a class="listzeile" href="#/rechnung/${r.id}"><div><b>${esc(k.name || '–')}</b><small>${esc(r.nr || 'Rechnungsentwurf')} · ${L.dt(r.nr ? r.datum : (r.datum || L.heute()))}${r.objekt ? ' · ' + esc(r.objekt) : ''}</small></div>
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
      <div class="karte liste">${liste.length ? liste.map(reZeile).join('') : '<p class="leer">Keine Rechnungen.</p>'}</div>`,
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
        <div class="zwei"><label>von<input type="date" data-f="von" value="${esc(E.von)}"></label><label>bis (leer = Monatsende)<input type="date" data-f="bis" value="${esc(E.bis)}"></label></div>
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
      geaendert = true;
      if (t.dataset.f) {
        E[t.dataset.f] = t.type === 'checkbox' ? t.checked : t.value;
        if (t.dataset.f === 'kundeId' && e.type === 'change') {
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
          Object.assign(p, { text: l.beschreibung || l.bezeichnung, menge: p.menge === '' ? 1 : p.menge, einheit: l.einheit || '', preis: l.preis === null || l.preis === undefined ? '' : l.preis });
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
      geaendert = true;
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
      geaendert = true; summen();
    });
    async function speichern(still) {
      E.positionen = E.positionen.filter((p, i) => i === 0 || String(p.text || '').trim() || L.num(p.menge) || p.leistungId);
      E.geaendert = new Date().toISOString();
      await DB.speichere(store, E);
      await laden();
      geaendert = false;
      if (!still) toast('Entwurf gespeichert');
    }
    $('#speichern').onclick = async () => { await speichern(); gehe('#/' + (re ? 'rechnung/' : 'angebot/') + E.id); };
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
      await speichern(true);
      const ok = await festschreiben(typ, E.id);
      if (ok) gehe('#/' + (re ? 'rechnung/' : 'angebot/') + E.id);
    };
    const del = $('#loeschen');
    if (del) del.onclick = async () => {
      if (!await bestaetigen('Entwurf löschen?', 'Der Entwurf wird endgültig gelöscht.', 'Löschen', true)) return;
      geaendert = false;
      await DB.loesche(store, E.id); await laden();
      toast('Entwurf gelöscht');
      gehe(re ? '#/rechnungen' : '#/angebote');
    };
    window.onbeforeunload = () => geaendert ? true : undefined;
    seite.verlassen = async () => { if (geaendert && (E.kundeId || aktivePos(E).length)) await speichern(true); };
  }

  // Nummer vergeben und Beleg unveränderlich speichern
  async function festschreiben(typ, id) {
    const re = typ === 'RE';
    const store = re ? 'rechnungen' : 'angebote';
    const b = klon((re ? S.rechnungen : S.angebote).find(x => x.id === id));
    const v = re ? rechnungVoll(b) : angebotVoll(b);
    const vorhandene = (re ? S.rechnungen : S.angebote).filter(x => x.nr).map(x => x.nr);
    const nr = L.naechsteNummer(typ, v.datum, S.einst, vorhandene);
    const summe = re ? L.eur(reSumme(b).gesamt) : angBetragText(angSumme(b));
    const ok = await bestaetigen(re ? 'Rechnung festschreiben?' : 'Angebot festschreiben?',
      `Nummer <b>${esc(nr)}</b> · ${esc(v.kunde.name)} · ${esc(summe)}<br><br>Danach ist der Beleg unveränderlich${re ? ' (Korrektur nur per Storno)' : ''}.`, 'Festschreiben');
    if (!ok) return false;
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
  function pdfOeffnen(typ, v) {
    const url = URL.createObjectURL(pdfDatei(typ, v));
    const w = window.open(url, '_blank');
    if (!w) location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  }

  // ------------------------------------------------------------------ Detail Rechnung
  function rechnungDetail(r) {
    if (!r.nr) return editor('RE', r, false);
    const i = reInfo(r);
    const storno = r.art === 'storno';
    const letzte = S.rechnungen.filter(x => x.nr && L.jahr(x.datum) === L.jahr(r.datum)).sort((a, b) => b.nr.localeCompare(a.nr))[0];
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
      const nr = L.naechsteNummer('RE', L.heute(), S.einst, S.rechnungen.filter(x => x.nr).map(x => x.nr));
      if (!await bestaetigen('Rechnung stornieren?', `Es wird die Stornorechnung <b>${esc(nr)}</b> mit negativen Beträgen erstellt. Dieser Vorgang ist endgültig.`, 'Stornieren', true)) return;
      const s = klon(r);
      Object.assign(s, { id: uid(), nr, art: 'storno', datum: L.heute(), faellig: L.heute(), stornoVon: r.nr, stornoVonDatum: r.datum, zahlungen: [], monatlich: false,
        hinweis: '', festgeschrieben: new Date().toISOString(), geaendert: new Date().toISOString(),
        positionen: r.positionen.map(p => Object.assign({}, p, { preis: -L.num(p.preis) })) });
      const o = klon(r); o.storniertDurch = nr; o.geaendert = new Date().toISOString();
      await DB.speichere('rechnungen', s); await DB.speichere('rechnungen', o);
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
      await DB.speichere('rechnungen', e);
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
      <div class="karte liste" id="kl">${liste.map(k => `<a class="listzeile" href="#/kunde/${k.id}" data-s="${esc((k.name + ' ' + k.zusatz + ' ' + k.ort + ' ' + k.nr).toLowerCase())}">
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
    const K = neu ? { id: uid(), nr: naechsteKundenNr(), name: '', zusatz: '', anrede: '', strasse: '', plz: '', ort: '', mail: '', tel: '', art: '', ziel: '', hinweis: '', aktiv: true, objekte: [] } : klon(k);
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
      ${belege.length ? `<div class="karte liste"><div class="k-titel">Belege</div>${belege.join('')}</div>` : ''}
      ${neu || belege.length ? '' : '<button class="btn rot-text voll" id="kdel">Kunde löschen</button>'}
      <div class="leiste"><button class="btn primaer voll" id="ksave">Speichern</button></div>`, { zurueck: zurueck || '#/kunden', tab: 'kunden', leiste: true });
    function objRender() {
      $('#objekte').innerHTML = K.objekte.map((o, i) => `<div class="karte form" data-o="${i}"><div class="pos-kopf"><b>Objekt ${i + 1}</b><button class="btn mini rot-text" data-odel="${i}">Entfernen</button></div>
        <label>Bezeichnung (optional)<input data-ok="bezeichnung" value="${esc(o.bezeichnung)}"></label><label>Straße<input data-ok="strasse" value="${esc(o.strasse)}"></label>
        <div class="zwei"><label>PLZ<input data-ok="plz" inputmode="numeric" value="${esc(o.plz)}"></label><label>Ort<input data-ok="ort" value="${esc(o.ort)}"></label></div>
        <label>Hinweis<input data-ok="hinweis" value="${esc(o.hinweis)}"></label></div>`).join('') || '<p class="klein grau aussen">Kein Objekt hinterlegt – auf Belegen wird dann die Kundenanschrift als Objekt vorgeschlagen.</p>';
    }
    objRender();
    $('#inhalt').addEventListener('input', e => {
      const t = e.target;
      if (t.dataset.k) K[t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value;
      if (t.dataset.ok) K.objekte[Number(t.closest('[data-o]').dataset.o)][t.dataset.ok] = t.value;
    });
    $('#inhalt').addEventListener('change', e => { const t = e.target; if (t.dataset.k) K[t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value; });
    $('#objNeu').onclick = () => { K.objekte.push({ id: uid(), bezeichnung: '', strasse: '', plz: '', ort: '', hinweis: '' }); objRender(); };
    $('#objekte').addEventListener('click', async e => {
      const b = e.target.closest('[data-odel]');
      if (!b) return;
      if (!await bestaetigen('Objekt entfernen?', 'Bereits festgeschriebene Belege behalten ihre Objektangabe.', 'Entfernen', true)) return;
      K.objekte.splice(Number(b.dataset.odel), 1); objRender();
    });
    $('#ksave').onclick = async () => {
      if (!K.name.trim()) { toast('Bitte einen Namen eingeben', 'rot'); return; }
      K.objekte = K.objekte.filter(o => o.strasse || o.bezeichnung);
      await DB.speichere('kunden', K); await laden();
      toast('Kunde gespeichert', 'ok');
      gehe(zurueck || '#/kunden');
    };
    const kd = $('#kdel');
    if (kd) kd.onclick = async () => {
      if (!await bestaetigen('Kunde löschen?', `<b>${esc(K.name)}</b> wird endgültig gelöscht.`, 'Löschen', true)) return;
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
      <div class="leiste"><button class="btn primaer voll" id="lsave">Speichern</button></div>`, { zurueck: '#/leistungen', tab: 'mehr', leiste: true });
    const set = e => { const t = e.target; if (t.dataset.x) X[t.dataset.x] = t.dataset.x === 'preis' ? (t.value.trim() === '' ? null : L.parseZahl(t.value)) : t.value; };
    $('#inhalt').addEventListener('input', set); $('#inhalt').addEventListener('change', set);
    $('#lsave').onclick = async () => {
      if (!X.bezeichnung.trim()) { toast('Bitte eine Bezeichnung eingeben', 'rot'); return; }
      await DB.speichere('leistungen', X); await laden(); toast('Leistung gespeichert', 'ok'); gehe('#/leistungen');
    };
    const d = $('#ldel');
    if (d) d.onclick = async () => {
      if (!await bestaetigen('Leistung löschen?', 'Bestehende Belege bleiben unverändert.', 'Löschen', true)) return;
      await DB.loesche('leistungen', X.id); await laden(); gehe('#/leistungen');
    };
  }

  // ------------------------------------------------------------------ Mehr / Einstellungen
  function mehr() {
    seite('Mehr', `${backupBanner()}<div class="karte liste">
      <a class="listzeile" href="#/leistungen"><div><b>Leistungen</b><small>Reinigungsleistungen und Standardpreise</small></div><span>›</span></a>
      <a class="listzeile" href="#/einstellungen"><div><b>Einstellungen</b><small>Unternehmen, Logo, Bank, Steuer, Nummern, Texte</small></div><span>›</span></a>
      <a class="listzeile" href="#/sicherung"><div><b>Datensicherung</b><small>${esc(backupText())}</small></div><span>›</span></a>
      <a class="listzeile" href="#/hilfe"><div><b>Hilfe</b><small>Kurzanleitung</small></div><span>›</span></a></div>`, { tab: 'mehr' });
  }

  function einstellungen() {
    const E = klon(S.einst);
    const f = (pfad, label, typ, extra) => {
      const v = pfad.split('.').reduce((o, k) => o[k], E);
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
        <div class="zwei">${f('umsatzVorjahr2025', 'Gesamtumsatz 2025 €', 'text', 'inputmode="decimal"')}${f('altumsatz2026', 'Umsatz 2026 außerhalb der App €', 'text', 'inputmode="decimal"')}</div>
        <p class="klein grau">Für die Prüfung der Umsatzgrenzen (Vorjahr ${L.eur(E.grenzeVorjahr)}, laufendes Jahr ${L.eur(E.grenzeLfd)}).</p></div>
      <div class="karte form"><div class="k-titel">Rechnungen</div>
        <div class="zwei">${f('rePrefix', 'Präfix')}${f('zahlungsziel', 'Zahlungsziel (Tage)', 'number', 'inputmode="numeric"')}</div>
        <div class="zwei">${f('reKreis.jahr', 'Nummernkreis Jahr', 'number', 'inputmode="numeric"')}${f('reKreis.letzte', 'Zuletzt vergebene Nr.', 'number', 'inputmode="numeric"')}</div>
        <p class="klein grau">Nächste Rechnungsnummer: <b id="reNext"></b></p>
        ${t('texte.reEinleitung', 'Einleitungstext Rechnung')}</div>
      <div class="karte form"><div class="k-titel">Angebote</div>
        <div class="zwei">${f('angPrefix', 'Präfix')}${f('gueltigkeit', 'Gültigkeit (Tage)', 'number', 'inputmode="numeric"')}</div>
        <div class="zwei">${f('angKreis.jahr', 'Nummernkreis Jahr', 'number', 'inputmode="numeric"')}${f('angKreis.letzte', 'Zuletzt vergebene Nr.', 'number', 'inputmode="numeric"')}</div>
        <p class="klein grau">Nächste Angebotsnummer: <b id="angNext"></b></p>
        ${t('texte.angEinleitung', 'Einleitungstext Angebot')}${t('texte.angBedingungen', 'Angebotsbedingungen')}${t('texte.angSchluss', 'Schlusssatz Angebot')}</div>
      <div class="karte form"><div class="k-titel">Allgemein</div>${f('texte.gruss', 'Grußformel')}</div>
      <div class="leiste"><button class="btn primaer voll" id="esave">Speichern</button></div>`, { zurueck: '#/mehr', tab: 'mehr', leiste: true });
    function naechste() {
      const ex = typ => (typ === 'RE' ? S.rechnungen : S.angebote).filter(x => x.nr).map(x => x.nr);
      $('#reNext').textContent = L.naechsteNummer('RE', L.iso(new Date()), E, ex('RE'));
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
      else if (['zahlungsziel', 'gueltigkeit', 'jahr', 'letzte'].includes(k)) o[k] = Number(el.value) || 0;
      else if (['umsatzVorjahr2025', 'altumsatz2026'].includes(k)) o[k] = L.parseZahl(el.value);
      else if (k === 'ustSatzProzent') E.ustSatz = L.parseZahl(el.value) / 100;
      else o[k] = el.value;
      naechste();
    };
    $('#inhalt').addEventListener('input', set); $('#inhalt').addEventListener('change', set);
    $('#esave').onclick = async () => {
      const alt = S.einst;
      const kleiner = (k, p) => Number(E[k].jahr) === Number(alt[k].jahr) && Number(E[k].letzte) < Number(alt[k].letzte);
      if ((kleiner('reKreis') || kleiner('angKreis')) && !await bestaetigen('Nummernkreis verringern?', 'Die zuletzt vergebene Nummer wird verringert. Doppelte Nummern verhindert die App, trotzdem nur ändern, wenn Sie sicher sind.', 'Trotzdem speichern', true)) return;
      delete E.ustSatzProzent;
      await DB.setMeta('einstellungen', E); await laden();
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
    let persist = '';
    if (navigator.storage && navigator.storage.persisted) persist = await navigator.storage.persisted() ? 'Dauerhafter Speicher ist aktiv.' : 'Der Browser kann Daten bei Speicherknappheit löschen – regelmäßige Backups sind wichtig.';
    seite('Datensicherung', `
      <div class="karte ${backupFaellig() ? 'warnrand' : ''}"><div class="k-titel">Status</div><p><b>${esc(backupText())}</b></p>
        <p class="klein grau">${S.meta.aenderungen} Änderung(en) seit dem letzten Backup. ${esc(persist)}</p>
        <p class="klein">Ihre Daten liegen <b>nur auf diesem iPhone</b>. Geht das Gerät verloren oder werden die Website-Daten gelöscht, sind sie weg. Erstellen Sie deshalb regelmäßig (mindestens wöchentlich) ein Backup und speichern Sie es z. B. in „Dateien“ / iCloud Drive oder per AirDrop auf Ihrem Computer.</p>
        <button class="btn gross primaer voll" id="bExport">Backup jetzt erstellen</button></div>
      <div class="karte"><div class="k-titel">Backup wiederherstellen</div>
        <p class="klein">Ersetzt <b>alle</b> Daten in der App durch den Stand der Backup-Datei (auch zum Einlesen der Startdaten).</p>
        <button class="btn gross hell voll" id="bImport">Backup-Datei importieren</button></div>
      <div class="karte"><div class="k-titel">Inhalt</div>
        <div class="zeile"><span>Kunden</span><b>${S.kunden.length}</b></div><div class="zeile"><span>Leistungen</span><b>${S.leistungen.length}</b></div>
        <div class="zeile"><span>Angebote</span><b>${S.angebote.length}</b></div><div class="zeile"><span>Rechnungen</span><b>${S.rechnungen.length}</b></div></div>`,
    { zurueck: '#/mehr', tab: 'mehr' });
    $('#bExport').onclick = backupErstellen;
    $('#bImport').onclick = () => importDialog();
  }
  async function backupErstellen() {
    const d = await DB.exportieren();
    const jetzt = new Date();
    const name = 'Backup_' + L.iso(jetzt) + '_' + String(jetzt.getHours()).padStart(2, '0') + String(jetzt.getMinutes()).padStart(2, '0') + '.json';
    const datei = new File([JSON.stringify(d)], name, { type: 'application/json' });
    const ok = await teilen(datei, 'Backup');
    if (!ok) { toast('Backup abgebrochen – nichts gespeichert', 'rot'); return; }
    await DB.setMeta('letztesBackup', jetzt.toISOString());
    await DB.setMeta('aenderungen', 0);
    await laden();
    toast('Backup erstellt', 'ok');
    route();
  }
  function importDialog() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = async () => {
      const file = inp.files[0];
      if (!file) return;
      let d;
      try { d = JSON.parse(await file.text()); } catch (e) { toast('Datei ist kein gültiges Backup', 'rot'); return; }
      if (!d || d.format !== 'belege-backup' || !d.einstellungen) { toast('Datei ist keine gültige Sicherung', 'rot'); return; }
      const info = `${(d.kunden || []).length} Kunden · ${(d.leistungen || []).length} Leistungen · ${(d.angebote || []).length} Angebote · ${(d.rechnungen || []).length} Rechnungen<br>Stand: ${d.erstellt ? datumZeit(d.erstellt) : '?'}`;
      const vorhanden = S.rechnungen.length + S.angebote.length + S.kunden.length > 0;
      const w = await dialog('Backup importieren?', `<p>${info}</p>${vorhanden ? '<p class="rottext"><b>Alle aktuellen Daten in der App werden ersetzt.</b></p><label>Zur Bestätigung ERSETZEN eingeben<input name="ok" autocomplete="off" autocapitalize="characters"></label>' : ''}`,
        [{ text: 'Abbrechen', art: 'hell' }, { text: 'Importieren', art: vorhanden ? 'rot' : 'primaer', wert: 'werte', pruefe: x => !vorhanden || String(x.ok).trim().toUpperCase() === 'ERSETZEN' }]);
      if (!w) return;
      await DB.importieren(d);
      await laden();
      toast('Daten importiert', 'ok');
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
      <h3>Zahlungen</h3><p>Rechnung öffnen → „Zahlung erfassen“. Teilzahlungen sind möglich; offene Beträge und überfällige Rechnungen zeigt die Startseite.</p>
      <h3>Datensicherung</h3><p>Alle Daten liegen nur auf diesem iPhone. Mehr → Datensicherung → „Backup jetzt erstellen“ und die Datei in „Dateien“/iCloud Drive sichern. Die App erinnert nach ${BACKUP_TAGE} Tagen oder ${BACKUP_AENDERUNGEN} Änderungen.</p>
      <h3>Wichtig</h3><p>Die App immer vom Home-Bildschirm öffnen, nicht über Safari – beide haben getrennte Speicher.</p></div>`, { zurueck: '#/mehr', tab: 'mehr' });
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

  async function start() {
    $('#tabs').innerHTML = [['start', '#/', 'Start'], ['re', '#/rechnungen', 'Rechnungen'], ['ang', '#/angebote', 'Angebote'], ['kunden', '#/kunden', 'Kunden'], ['mehr', '#/mehr', 'Mehr']]
      .map(x => `<a href="${x[1]}" data-tab="${x[0]}">${svg(ICON[x[0]])}<span>${x[2]}</span></a>`).join('');
    try {
      await laden();
    } catch (e) {
      $('#inhalt').innerHTML = '<div class="karte"><p>Der lokale Speicher ist nicht verfügbar. Bitte die App nicht im privaten Safari-Modus öffnen.</p></div>';
      return;
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    route();
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  window.BelegeApp = { S, laden, route };   // für Tests
  start();
})();
