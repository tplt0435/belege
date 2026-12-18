// Import bereits geschriebener Rechnungen: PDF (Text oder eingescannt mit Texterkennung), Kamera-Scan, manuelle Erfassung,
// Korrektur importierter Angaben. Es wird nie eine neue Nummer vergeben und nichts überschrieben.
import { html, Icon, useState, useEffect, useRef, useStore, geheZu, euro, datum, abfrage } from '../kern.js';
import { Karte, Hinweis, SeitenKopf, Leer, toast, fehlerToast, dialog, bestaetigen, Text, Zahl, Auswahl, Schalter, Bereich, Badge } from '../ui.js';
import { useDaten, ctx } from '../zustand.js';
import * as G from '../geschaeft.js';
import * as DB from '../speicher.js';

const L = globalThis.Logik;
const IMP = { liste: [], index: 0, gespeichert: 0, meldungen: [] };
// Scan-Seiten bleiben nur im Arbeitsspeicher, bis die geprüfte Rechnung gespeichert ist
const SCAN = { seiten: [], aktuell: null, vorgeladen: false };
const scanZuruecksetzen = () => { SCAN.seiten = []; SCAN.aktuell = null; };

const zuB64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
async function hashVon(u8) {
  if (globalThis.crypto && crypto.subtle) {
    try { const h = await crypto.subtle.digest('SHA-256', u8); return Array.from(new Uint8Array(h)).map(x => x.toString(16).padStart(2, '0')).join(''); } catch (e) { /* weiter */ }
  }
  let h = 2166136261;
  for (let i = 0; i < u8.length; i++) { h ^= u8[i]; h = Math.imul(h, 16777619); }
  return 'fnv-' + (h >>> 0).toString(16) + '-' + u8.length;
}
const doppelteNr = (nr, ausserId) => ctx().rechnungen.find(x => x.nr && x.id !== ausserId && L.nrSchluessel(x.nr) === L.nrSchluessel(nr));
const tageDiff = (a, b) => Math.round((L.parseIso(b) - L.parseIso(a)) / 86400000);

/* ---------- Seite ---------- */
export function ImportSeite({ art }) {
  const { c } = useDaten();
  const q = abfrage();
  const korrId = q.get('id');
  const [form, setForm] = useState(null);       // { datei, a, fehler, vorhanden, schluessel }
  const [, neuZeichnen] = useState(0);
  const [arbeit, setArbeit] = useState('');      // Fortschrittstext
  const zeichne = () => neuZeichnen(x => x + 1);

  useEffect(() => { setForm(null); setArbeit(''); }, [art, korrId]);

  if (korrId) {
    const r = c.rechnungen.find(x => x.id === korrId);
    if (!r || !r.historisch) return html`<${Leer} icon="file-question" titel="Importierte Rechnung nicht gefunden" aktion=${html`<button class="btn" onClick=${() => geheZu('rechnungen')}>Zu den Rechnungen</button>`} />`;
    return html`<${ImportFormular} key=${'k' + r.id} vorhanden=${r} onFertig=${() => geheZu('rechnungen/' + r.id, true)} onAbbrechen=${() => geheZu('rechnungen/' + r.id)} />`;
  }

  const zeige = (datei, a, fehler) => setForm({ datei, a, fehler, schluessel: Date.now() + Math.random() });

  async function naechste() {
    const infos = await DB.dateiInfos();
    while (IMP.index < IMP.liste.length) {
      const f = IMP.liste[IMP.index];
      setArbeit(`Datei ${IMP.index + 1} von ${IMP.liste.length} wird gelesen …`);
      let u8;
      try { u8 = new Uint8Array(await f.arrayBuffer()); } catch (e) { IMP.meldungen.push(f.name + ': Datei konnte nicht gelesen werden.'); IMP.index++; continue; }
      const hash = await hashVon(u8);
      const gleich = infos.find(x => x.hash === hash);
      if (gleich) {
        const r = ctx().rechnungen.find(x => x.dateiId === gleich.id);
        IMP.meldungen.push(f.name + ': bereits importiert' + (r ? ' (' + r.nr + ')' : '') + ' – übersprungen.');
        IMP.index++; continue;
      }
      let a = null, fehler = '';
      try { a = PDFText.analysieren(PDFText.lesen(u8), ctx().einst.firma); } catch (e) { fehler = 'Die Datei konnte nicht ausgelesen werden (' + (e.message || 'unbekanntes Format') + '). Bitte die Angaben manuell eintragen.'; }
      if (a && !Object.keys(a.erkannt || {}).length) {
        fehler = 'In dieser PDF wurde kein Text gefunden (z. B. eingescannt). Bitte die Angaben manuell eintragen.';
        let bilder = null;
        try { bilder = PDFText.bilder(u8).filter(Boolean); } catch (e) { bilder = null; }
        if (bilder && bilder.length) {
          const ok = await bestaetigen('Eingescannte PDF', html`<p><b>${f.name}</b> enthält nur Bilder (${bilder.length} Seite${bilder.length > 1 ? 'n' : ''}).</p><p>Soll der Text auf diesem Gerät erkannt werden? Das dauert je Seite einige Sekunden. Es wird nichts hochgeladen, die PDF bleibt unverändert.</p>`,
            { ok: 'Text erkennen', abbrechen: 'Manuell erfassen' });
          if (ok) {
            try { a = await ocrAuswerten(await pdfBilderCanvas(bilder), setArbeit); fehler = a.ocrFehler || ''; }
            catch (e) { fehler = 'Die Texterkennung ist fehlgeschlagen (' + (e.message || e) + '). Bitte die Angaben manuell eintragen.'; a = null; }
          }
        }
      }
      if (a && a.nr && doppelteNr(a.nr)) {
        IMP.meldungen.push(f.name + ': Rechnung ' + a.nr + ' ist bereits vorhanden – übersprungen (wird nicht überschrieben).');
        IMP.index++; continue;
      }
      setArbeit('');
      return zeige({ name: f.name, u8, hash }, a, fehler);
    }
    setArbeit('');
    const n = IMP.gespeichert, m = IMP.meldungen.slice();
    Object.assign(IMP, { liste: [], index: 0, gespeichert: 0, meldungen: [] });
    setForm(null);
    if (m.length) await dialog({ titel: 'Import abgeschlossen', inhalt: () => html`<p>${n} Rechnung${n === 1 ? '' : 'en'} importiert.</p>${m.map(x => html`<p class="small">${x}</p>`)}`, knoepfe: [{ text: 'OK', art: 'primary', wert: true }] });
    else if (n) toast(n + (n === 1 ? ' Rechnung importiert' : ' Rechnungen importiert'), { ton: 'ok', icon: 'check' });
  }

  async function dateienGewaehlt(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    Object.assign(IMP, { liste: files, index: 0, gespeichert: 0, meldungen: [] });
    try { await naechste(); } catch (err) { setArbeit(''); fehlerToast(err); }
  }

  async function gespeichert(r, warScan) {
    IMP.gespeichert++;
    if (warScan) { scanZuruecksetzen(); }
    toast('Rechnung ' + r.nr + ' importiert', { ton: 'ok', icon: 'check' });
    if (IMP.liste.length) { IMP.index++; return naechste(); }
    Object.assign(IMP, { liste: [], index: 0, gespeichert: 0, meldungen: [] });
    geheZu('rechnungen/' + r.id, true);
  }
  function ueberspringen() {
    IMP.meldungen.push((form && form.datei ? form.datei.name : 'Eintrag') + ': übersprungen.');
    IMP.index++; naechste().catch(fehlerToast);
  }
  function abbrechen() {
    const warScan = form && form.datei && form.datei.quelle === 'scan';
    Object.assign(IMP, { liste: [], index: 0, gespeichert: 0, meldungen: [] });
    setForm(null);
    if (!warScan) return;
    zeichne();
  }

  if (form) {
    const fortschritt = IMP.liste.length ? `${IMP.index + 1} von ${IMP.liste.length}` : '';
    return html`<${ImportFormular} key=${form.schluessel} datei=${form.datei} a=${form.a} fehler=${form.fehler} fortschritt=${fortschritt}
      weitere=${IMP.liste.length > IMP.index + 1}
      onFertig=${r => gespeichert(r, form.datei && form.datei.quelle === 'scan')} onUeberspringen=${IMP.liste.length ? ueberspringen : null} onAbbrechen=${abbrechen} />`;
  }

  if (art === 'scan') return html`<${ScanSeite} arbeit=${arbeit} setArbeit=${setArbeit} zeichne=${zeichne} zeige=${zeige} />`;

  // Startseite PDF-Import
  const hist = c.rechnungen.filter(r => r.historisch).sort((a, b) => (b.datum || '').localeCompare(a.datum || ''));
  const summe = L.round2(hist.reduce((s, r) => s + G.histSumme(r).gesamt, 0));
  return html`<div class="seite schmal">
    <${SeitenKopf} titel="Rechnungen importieren" untertitel="Bereits geschriebene Rechnungen mit Originalnummer übernehmen" />
    <${Karte}>
      <p>Hier übernehmen Sie <b>bereits geschriebene und versendete Rechnungen</b> – mit Original-Rechnungsnummer, Originaldatum, Originalbetrag und der unveränderten PDF-Datei.</p>
      <p class="small muted">Es wird keine neue Rechnung erstellt und keine Nummer vergeben. Die Angaben werden – soweit möglich – aus der PDF gelesen; Sie prüfen alles vor dem Speichern. Vorhandene Rechnungen werden nie überschrieben.</p>
      ${arbeit ? html`<div class="arbeit"><span class="laden-kreis"></span>${arbeit}</div>` : html`<div class="knopf-raster">
        <label class="btn primary lg datei"><${Icon} n="file-down" />PDF-Rechnungen auswählen<input type="file" accept="application/pdf,.pdf" multiple onChange=${dateienGewaehlt} /></label>
        <button class="btn lg" onClick=${() => geheZu('rechnungen/scan')}><${Icon} n="scan-line" />Papierrechnung scannen</button>
        <button class="btn lg" onClick=${() => { Object.assign(IMP, { liste: [], index: 0, gespeichert: 0, meldungen: [] }); zeige(null, null, ''); }}><${Icon} n="pencil" />Ohne PDF erfassen</button>
      </div>`}
    <//>
    <${Karte} titel=${'Bereits importiert'} untertitel=${hist.length + (hist.length === 1 ? ' Rechnung · ' : ' Rechnungen · ') + euro(summe)} eng>
      ${hist.length ? html`<div class="liste">${hist.map(r => html`<button class="listzeile" onClick=${() => geheZu('rechnungen/' + r.id)}>
          <div class="grow"><div class="medium num">${r.nr}</div><div class="small muted">${(r.kunde || {}).name || '–'} · ${datum(r.datum)}</div></div>
          <div class="num medium">${euro(G.histSumme(r).gesamt)}</div><${Icon} n="chevron-right" cls="muted" /></button>`)}</div>`
        : html`<p class="small muted" style="padding:var(--s-4)">Noch keine importierten Rechnungen.</p>`}
    <//>
  </div>`;
}

/* ---------- Texterkennung ---------- */
async function pdfBilderCanvas(bilder) {
  const out = [];
  for (const b of bilder) {
    if (b.jpeg) out.push(await Scanner.bildLaden(new Blob([b.jpeg], { type: 'image/jpeg' }), 3000));
    else if (b.pixel) {
      const cv = document.createElement('canvas'); cv.width = b.breite; cv.height = b.hoehe;
      const g = cv.getContext('2d'), id = g.createImageData(b.breite, b.hoehe);
      for (let i = 0, j = 0; i < b.breite * b.hoehe; i++, j += 4) {
        if (b.kanaele === 1) id.data[j] = id.data[j + 1] = id.data[j + 2] = b.pixel[i];
        else { id.data[j] = b.pixel[i * 3]; id.data[j + 1] = b.pixel[i * 3 + 1]; id.data[j + 2] = b.pixel[i * 3 + 2]; }
        id.data[j + 3] = 255;
      }
      g.putImageData(id, 0, 0); out.push(cv);
    }
  }
  return out;
}
async function ocrAuswerten(liste, status) {
  const st = t => status && status(t);
  const seiten = [], konf = [];
  for (let i = 0; i < liste.length; i++) {
    const cv = liste[i];
    st(`Texterkennung Seite ${i + 1} von ${liste.length} …`);
    const r = await Scanner.erkennen(cv, (s, p) => {
      if (/recogniz/.test(s)) st(`Texterkennung Seite ${i + 1} von ${liste.length} … ${Math.round(p * 100)} %`);
      else if (/load|initializ/.test(s)) st('Texterkennung wird vorbereitet …');
    });
    seiten.push(Scanner.ocrZeilen(r.woerter, cv.width, cv.width > cv.height ? 297 : 210));
    konf.push(r.konf || 0);
  }
  const a = PDFText.analysieren(seiten, ctx().einst.firma);
  a.ocr = true; a.ocrKonf = konf.reduce((x, y) => x + y, 0) / Math.max(1, konf.length);
  a.unsicher = Scanner.unsicherheit(a, seiten);
  if (!Object.keys(a.erkannt || {}).length) a.ocrFehler = 'Auf den Seiten wurde kein verwertbarer Text erkannt. Bitte die Angaben manuell eintragen.';
  else if (a.ocrKonf < 60) a.ocrFehler = 'Die Bildqualität ist gering – viele Angaben konnten nicht sicher gelesen werden. Bitte besonders sorgfältig prüfen.';
  return a;
}

/* ---------- Kamera-Scan ---------- */
function seiteFertig(p) {
  p.seite = Scanner.seiteHerstellen(p.canvas, p.quad, p.drehung, 2400);
  const k = document.createElement('canvas'), f = 360 / Math.max(p.seite.width, p.seite.height);
  k.width = Math.round(p.seite.width * f); k.height = Math.round(p.seite.height * f);
  k.getContext('2d').drawImage(p.seite, 0, 0, k.width, k.height);
  p.vorschau = k.toDataURL('image/jpeg', 0.75);
}

function ScanSeite({ arbeit, setArbeit, zeichne, zeige }) {
  useEffect(() => {
    if (!SCAN.vorgeladen && globalThis.Scanner && Scanner.vorladen) { SCAN.vorgeladen = true; Promise.resolve(Scanner.vorladen()).then(ok => { if (!ok) SCAN.vorgeladen = false; }).catch(() => { SCAN.vorgeladen = false; }); }
  }, []);
  if (SCAN.aktuell) return html`<${Zuschnitt} p=${SCAN.aktuell} fertig=${zeichne} />`;
  const n = SCAN.seiten.length;

  async function neu(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    for (const f of files) {
      try {
        const u8 = new Uint8Array(await f.arrayBuffer());
        const hash = await hashVon(u8);
        if (SCAN.seiten.some(p => p.original.hash === hash)) { toast('Dieses Foto ist bereits enthalten', { ton: 'fehler' }); continue; }
        const canvas = await Scanner.bildLaden(f, 3000);
        const ecken = Scanner.eckenFinden(canvas);
        const p = { original: { name: f.name || ('Seite_' + (SCAN.seiten.length + 1) + '.jpg'), mime: f.type || 'image/jpeg', u8, hash }, canvas, quad: ecken.punkte, erkannt: ecken.erkannt, drehung: 0 };
        if (files.length === 1) { SCAN.aktuell = p; break; }
        seiteFertig(p); SCAN.seiten.push(p);
      } catch (err) { toast(err.message || 'Bild konnte nicht gelesen werden', { ton: 'fehler' }); }
    }
    zeichne();
  }
  async function verwerfen() {
    if (await bestaetigen('Scan verwerfen?', 'Die fotografierten Seiten werden verworfen. Gespeicherte Rechnungen sind nicht betroffen.', { ok: 'Verwerfen', gefahr: true })) { scanZuruecksetzen(); zeichne(); }
  }
  async function auslesen() {
    try {
      const infos = await DB.dateiInfos();
      for (const p of SCAN.seiten) {
        const d = infos.find(x => x.hash === p.original.hash || (x.originale || []).includes(p.original.hash));
        if (d) {
          const r = ctx().rechnungen.find(x => x.dateiId === d.id);
          await dialog({ titel: 'Bereits gespeichert', inhalt: () => html`<p>Ein Foto dieses Scans ist bereits ${r ? html`bei Rechnung <b>${r.nr}</b>` : 'in der App'} gespeichert. Die Rechnung wird nicht doppelt übernommen.</p>`, knoepfe: [{ text: 'OK', art: 'primary', wert: true }] });
          return;
        }
      }
      let a = null, fehler = '';
      try { a = await ocrAuswerten(SCAN.seiten.map(p => p.seite), setArbeit); fehler = a.ocrFehler || ''; }
      catch (e) { fehler = 'Die Texterkennung ist fehlgeschlagen (' + (e.message || e) + '). Bitte die Angaben manuell eintragen.'; }
      setArbeit('PDF wird erstellt …');
      const jpg = [];
      for (const p of SCAN.seiten) jpg.push({ jpeg: await Scanner.jpeg(p.seite, 0.8), w: p.seite.width, h: p.seite.height });
      const nr = a && a.nr ? a.nr : '';
      const name = 'Scan_' + (nr ? nr.replace(/[^A-Za-z0-9-]+/g, '_') : L.heute()) + '.pdf';
      const u8 = Scanner.bildPdf(jpg, nr ? 'Rechnung ' + nr + ' (Scan)' : 'Scan');
      const datei = { name, u8, hash: await hashVon(u8), quelle: 'scan', originale: SCAN.seiten.map(p => p.original) };
      if (nr && doppelteNr(nr)) fehler = 'Achtung: Die Rechnungsnummer ' + nr + ' ist bereits vorhanden. Falls sie falsch gelesen wurde, bitte korrigieren – bestehende Rechnungen werden nicht überschrieben.';
      Object.assign(IMP, { liste: [], index: 0, gespeichert: 0, meldungen: [] });
      setArbeit('');
      zeige(datei, a || { erkannt: {}, positionen: [] }, fehler);
    } catch (e) { setArbeit(''); fehlerToast(e, 'Scan fehlgeschlagen'); }
  }
  const drehen = i => { const p = SCAN.seiten[i]; p.drehung = (p.drehung + 90) % 360; seiteFertig(p); zeichne(); };
  const entfernen = i => { SCAN.seiten.splice(i, 1); zeichne(); };
  const zuschnitt = i => { SCAN.aktuell = SCAN.seiten[i]; SCAN.aktuell.index = i; zeichne(); };

  return html`<div class="seite schmal">
    <${SeitenKopf} titel="Rechnung scannen" untertitel="Papierrechnung fotografieren, ausrichten und auslesen" />
    <${Karte}>
      <p>Fotografieren Sie eine <b>bereits versendete Papierrechnung</b> Seite für Seite. Die App erkennt den Blattrand, richtet die Seite gerade aus und liest die Angaben auf dem Gerät aus – es wird nichts hochgeladen.</p>
      <p class="small muted">Tipp: Blatt flach auf eine dunklere Unterlage legen, von oben fotografieren, Schatten vermeiden. Die Originalfotos werden unverändert gespeichert.</p>
    <//>
    ${n > 0 && html`<${Karte} titel=${'Seiten (' + n + ')'}>
      <div class="scan-seiten">${SCAN.seiten.map((p, i) => html`<div class="scan-seite">
        <img src=${p.vorschau} alt=${'Seite ' + (i + 1)} />
        <div class="scan-seite-leiste"><span class="medium">Seite ${i + 1}</span>
          <button class="btn sm ghost icon-only" title="Drehen" disabled=${!!arbeit} onClick=${() => drehen(i)}><${Icon} n="rotate-cw" /></button>
          <button class="btn sm ghost icon-only" title="Zuschnitt" disabled=${!!arbeit} onClick=${() => zuschnitt(i)}><${Icon} n="crop" /></button>
          <button class="btn sm ghost icon-only danger" title="Entfernen" disabled=${!!arbeit} onClick=${() => entfernen(i)}><${Icon} n="trash-2" /></button></div>
      </div>`)}</div>
    <//>`}
    ${arbeit ? html`<div class="arbeit karte"><span class="laden-kreis"></span>${arbeit}</div>` : html`<div class="knopf-raster">
      <label class=${'btn lg datei ' + (n ? '' : 'primary')}><${Icon} n="camera" />${n ? 'Weitere Seite fotografieren' : 'Seite fotografieren'}<input type="file" accept="image/*" capture="environment" onChange=${neu} /></label>
      <label class="btn lg datei"><${Icon} n="image" />Foto auswählen<input type="file" accept="image/*" multiple onChange=${neu} /></label>
      ${n > 0 && html`<button class="btn primary lg" onClick=${auslesen}><${Icon} n="scan-text" />Rechnung auslesen (${n} Seite${n > 1 ? 'n' : ''})</button>
        <button class="btn lg danger" onClick=${verwerfen}><${Icon} n="trash-2" />Scan verwerfen</button>`}
    </div>`}
    <div class="row"><button class="btn ghost" onClick=${() => geheZu('rechnungen/import')}><${Icon} n="arrow-left" />Zurück zum Import</button></div>
  </div>`;
}

function Zuschnitt({ p, fertig }) {
  const ref = useRef(null);
  const zust = useRef({ q: null, f: 1, ziehen: -1 });
  useEffect(() => {
    const cv = ref.current, src = p.canvas, z = zust.current;
    const f = Math.min(1, 900 / Math.max(src.width, src.height));
    cv.width = Math.round(src.width * f); cv.height = Math.round(src.height * f);
    z.f = f; z.q = p.quad.map(x => [x[0] * f, x[1] * f]);
    zeichnen();
  }, [p]);
  function zeichnen() {
    const cv = ref.current, g = cv.getContext('2d'), q = zust.current.q;
    g.drawImage(p.canvas, 0, 0, cv.width, cv.height);
    g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.rect(0, 0, cv.width, cv.height);
    g.moveTo(q[0][0], q[0][1]); for (let i = 3; i >= 1; i--) g.lineTo(q[i][0], q[i][1]); g.closePath(); g.fill('evenodd');
    g.strokeStyle = '#0064AF'; g.lineWidth = 3; g.beginPath(); q.forEach((x, i) => i ? g.lineTo(x[0], x[1]) : g.moveTo(x[0], x[1])); g.closePath(); g.stroke();
    const r = Math.max(10, cv.width / 30);
    for (const x of q) { g.fillStyle = '#fff'; g.beginPath(); g.arc(x[0], x[1], r, 0, 7); g.fill(); g.strokeStyle = '#0064AF'; g.stroke(); }
  }
  const punkt = e => { const cv = ref.current, b = cv.getBoundingClientRect(); return [(e.clientX - b.left) * cv.width / b.width, (e.clientY - b.top) * cv.height / b.height]; };
  const runter = e => {
    const z = zust.current, cv = ref.current, [x, y] = punkt(e); let best = -1, d = Infinity;
    z.q.forEach((c, i) => { const dd = Math.hypot(c[0] - x, c[1] - y); if (dd < d) { d = dd; best = i; } });
    if (d < cv.width / 6) { z.ziehen = best; cv.setPointerCapture(e.pointerId); e.preventDefault(); }
  };
  const bewegen = e => {
    const z = zust.current, cv = ref.current;
    if (z.ziehen < 0) return;
    const [x, y] = punkt(e); z.q[z.ziehen] = [Math.max(0, Math.min(cv.width - 1, x)), Math.max(0, Math.min(cv.height - 1, y))]; zeichnen(); e.preventDefault();
  };
  const hoch = () => { zust.current.ziehen = -1; };
  const ganz = () => { const cv = ref.current; zust.current.q = [[0, 0], [cv.width - 1, 0], [cv.width - 1, cv.height - 1], [0, cv.height - 1]]; zeichnen(); };
  const auto = () => { const f = zust.current.f; zust.current.q = Scanner.eckenFinden(p.canvas).punkte.map(x => [x[0] * f, x[1] * f]); zeichnen(); };
  const abbrechen = () => { delete p.index; SCAN.aktuell = null; fertig(); };
  const ok = () => {
    const f = zust.current.f;
    p.quad = zust.current.q.map(x => [x[0] / f, x[1] / f]);
    try { seiteFertig(p); } catch (e) { fehlerToast(e); return; }
    if (p.index === undefined) SCAN.seiten.push(p);
    delete p.index; SCAN.aktuell = null; fertig();
  };
  return html`<div class="seite schmal">
    <${SeitenKopf} titel="Blattrand prüfen" />
    <${Hinweis} ton=${p.erkannt ? 'info' : 'warn'} icon="crop">${p.erkannt ? 'Der Blattrand wurde erkannt.' : html`<b>Der Blattrand wurde nicht sicher erkannt.</b>`} Ziehen Sie die vier Punkte bei Bedarf auf die Ecken des Blatts.<//>
    <div class="scan-zuschnitt"><canvas ref=${ref} onPointerDown=${runter} onPointerMove=${bewegen} onPointerUp=${hoch} onPointerCancel=${hoch}></canvas></div>
    <div class="row wrap">
      <button class="btn" onClick=${ganz}><${Icon} n="maximize" />Ganzes Foto</button>
      <button class="btn" onClick=${auto}><${Icon} n="wand-sparkles" />Automatisch</button>
      <span class="grow"></span>
      <button class="btn ghost" onClick=${abbrechen}>Abbrechen</button>
      <button class="btn primary" onClick=${ok}><${Icon} n="check" />Seite übernehmen</button>
    </div>
  </div>`;
}

/* ---------- Prüf- und Eingabeformular ---------- */
const WICHTIG = ['nr', 'datum', 'faellig', 'gesamt', 'name', 'strasse', 'plz', 'ort'];
const nm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const leer = v => v === '' || v === null || v === undefined || String(v).trim() === '';

function startWerte(a, datei, vorhanden) {
  const c = ctx();
  if (vorhanden) {
    const v = G.klon(vorhanden);
    const g = G.histSumme(v).gesamt, b = L.bezahlt(v);
    return Object.assign(v, {
      betrag: v.betrag === '' ? '' : L.num(v.betrag), netto: v.netto === '' || v.netto === undefined ? '' : L.num(v.netto), ziel: v.ziel === undefined ? '' : v.ziel,
      zahlStatus: b <= 0 ? 'offen' : (b >= g && (v.zahlungen || []).length === 1 ? 'bezahlt' : 'teilweise'),
      zahlungen: (v.zahlungen || []).map(z => ({ id: z.id || G.uid(), datum: z.datum, betrag: L.num(z.betrag), notiz: z.notiz || '' })),
      positionen: (v.positionen || []).map(p => ({ text: p.text || '', menge: p.menge === '' ? '' : L.num(p.menge), einheit: p.einheit || '', preis: p.preis === '' ? '' : L.num(p.preis) })),
      storniertDurch: v.storniertDurch || '', kunde: Object.assign({ nr: '', name: '', zusatz: '', anrede: '', strasse: '', plz: '', ort: '' }, v.kunde || {})
    });
  }
  a = a || {};
  const E = {
    id: G.uid(), historisch: true, nr: a.nr || '', datum: a.datum || '', von: a.von || '', bis: a.bis || '', faellig: a.faellig || '', ziel: a.ziel === undefined ? '' : a.ziel,
    kundeId: '', kunde: { nr: a.kundenNr || '', name: a.name || '', zusatz: a.zusatz || '', anrede: '', strasse: a.strasse || '', plz: a.plz || '', ort: a.ort || '' },
    objektId: '', objekt: a.objekt || '', angebotNr: a.angebotNr || '', ku: a.ku !== undefined ? !!a.ku : (a.ust ? false : !!c.einst.ku),
    ustSatz: a.ustSatz !== undefined ? a.ustSatz : L.num(c.einst.ustSatz), betrag: a.gesamt === undefined || a.gesamt === null ? '' : L.num(a.gesamt), netto: a.ku || a.netto === undefined || a.netto === null ? '' : L.num(a.netto),
    positionen: (a.positionen || []).map((p, i) => ({ text: p.text || '', menge: p.menge === null || p.menge === undefined ? '' : L.num(p.menge), einheit: p.einheit || '', preis: p.preis === null || p.preis === undefined ? '' : L.num(p.preis), unsicher: !!(a.unsicher && a.unsicher['pos' + i]) })),
    zahlStatus: 'offen', zahlungen: [], storniertDurch: '', dateiId: '', dateiName: datei ? datei.name : ''
  };
  const k = (a.kundenNr && c.kunden.find(x => nm(x.nr) === nm(a.kundenNr) && (!a.name || nm(x.name) === nm(a.name)))) || (a.name && c.kunden.find(x => nm(x.name) === nm(a.name)));
  if (k) {
    E.kundeId = k.id; E.kunde.nr = k.nr; E.kunde.anrede = k.anrede || '';
    for (const f of ['name', 'zusatz', 'strasse', 'plz', 'ort']) if (!E.kunde[f]) E.kunde[f] = k[f] || '';
  }
  if (E.ziel === '' && E.faellig && E.datum) E.ziel = tageDiff(E.datum, E.faellig);
  return E;
}

export function ImportFormular({ datei, a, fehler, vorhanden, fortschritt, weitere, onFertig, onUeberspringen, onAbbrechen }) {
  const { c } = useDaten();
  const [E, setE] = useState(() => startWerte(a, datei, vorhanden));
  const [geaendert, setGeaendert] = useState(() => new Set());
  const [fehlerListe, setFehlerListe] = useState([]);
  const [speichert, setSpeichert] = useState(false);
  const fehlerRef = useRef(null);
  const er = (a && a.erkannt) || {};
  const unsicher = (a && a.unsicher) || {};
  const scan = datei && datei.quelle === 'scan';
  const hinweise = a && !vorhanden && globalThis.Scanner && Scanner.plausibel ? Scanner.plausibel(a) : [];

  const setze = (feld, wert) => {
    setGeaendert(s => { const n = new Set(s); n.add(feld); return n; });
    setE(alt => {
      const n = G.klon(alt);
      if (feld.startsWith('kunde.')) n.kunde[feld.slice(6)] = wert; else n[feld] = wert;
      if ((feld === 'ziel' || feld === 'datum') && n.datum && !leer(n.ziel)) n.faellig = L.plusTage(n.datum, L.num(n.ziel));
      if (feld === 'faellig' && n.datum && n.faellig) n.ziel = tageDiff(n.datum, n.faellig);
      if (feld === 'zahlStatus' && wert === 'teilweise' && !n.zahlungen.length) n.zahlungen.push({ id: G.uid(), datum: '', betrag: '', notiz: '' });
      return n;
    });
  };
  const aendern = f => setE(alt => { const n = G.klon(alt); f(n); return n; });
  // gelb: wichtige Angabe nicht erkannt und noch leer, oder unsicher gelesen – bis zur ersten Bearbeitung
  const mark = (key, feld, v) => !!(a && !vorhanden && !geaendert.has(feld) && ((WICHTIG.includes(key) && !er[key] && leer(v)) || unsicher[key]));

  const kundeWaehlen = id => {
    const k = c.kunden.find(x => x.id === id);
    aendern(n => {
      n.kundeId = k ? k.id : ''; n.objektId = '';
      if (k) {
        n.kunde.nr = k.nr; n.kunde.anrede = k.anrede || '';
        for (const f of ['name', 'zusatz', 'strasse', 'plz', 'ort']) if (leer(n.kunde[f])) n.kunde[f] = k[f] || '';
      } else n.kunde.nr = '';
    });
  };
  const objekte = E.kundeId ? G.kundenObjekte(c.kunden.find(x => x.id === E.kundeId) || {}) : [];

  const g = L.num(E.betrag) || 0;
  const zahlungen = () => {
    if (E.zahlStatus === 'offen' || !(g > 0)) return [];
    if (E.zahlStatus === 'bezahlt') { const z0 = E.zahlungen[0] || {}; return [{ id: z0.id || G.uid(), datum: z0.datum || '', betrag: L.round2(g), notiz: z0.notiz || 'Import' }]; }
    return E.zahlungen.filter(x => x.datum || !leer(x.betrag)).map(x => ({ id: x.id || G.uid(), datum: x.datum, betrag: L.round2(L.num(x.betrag) || 0), notiz: x.notiz || 'Import' }));
  };
  const bezahlt = zahlungen().reduce((s, x) => s + (x.betrag || 0), 0);
  const offen = g < 0 || E.storniertDurch ? 0 : L.round2(g - bezahlt);
  const posSumme = L.round2(E.positionen.reduce((s, p) => s + L.posBetrag({ menge: leer(p.menge) ? 1 : L.num(p.menge), preis: L.num(p.preis) || 0 }), 0));
  const vergleich = E.ku ? g : (leer(E.netto) ? null : L.num(E.netto));
  const posAbweichung = E.positionen.length && vergleich !== null && Math.abs(posSumme - vergleich) > 0.005;

  async function speichern() {
    const f = [];
    const nr = String(E.nr || '').trim();
    if (!nr) f.push('Bitte die Original-Rechnungsnummer eintragen.');
    const dup = nr && doppelteNr(nr, E.id);
    if (dup) f.push(`Die Rechnungsnummer ${dup.nr} ist bereits vorhanden (${dup.historisch ? 'importiert' : 'in der App erstellt'}). Bestehende Rechnungen werden nicht überschrieben.`);
    if (!E.datum) f.push('Bitte das Rechnungsdatum eintragen.');
    if (!String(E.kunde.name || '').trim()) f.push('Bitte den Kunden (Name/Firma) eintragen.');
    if (!g) f.push('Bitte den Rechnungsbetrag eintragen.');
    if (E.von && E.bis && E.bis < E.von) f.push('Der Leistungszeitraum ist ungültig („bis“ liegt vor „von“).');
    const z = zahlungen();
    if (g > 0 && E.zahlStatus !== 'offen') {
      if (!z.length || z.some(x => !x.datum)) f.push('Bitte das Datum jeder Zahlung eintragen.');
      if (z.some(x => !(x.betrag > 0))) f.push('Bitte für jede Zahlung einen Betrag eintragen.');
      if (L.round2(z.reduce((s, x) => s + x.betrag, 0)) > L.round2(g)) f.push('Die Zahlungen sind höher als der Rechnungsbetrag.');
    }
    if (!E.ku && !leer(E.netto) && Math.abs(L.num(E.netto)) > Math.abs(g)) f.push('Der Nettobetrag ist höher als der Rechnungsbetrag.');
    setFehlerListe(f);
    if (f.length) { setTimeout(() => fehlerRef.current && fehlerRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' }), 30); return; }

    setSpeichert(true);
    try {
      const jetzt = new Date().toISOString();
      const ziel = leer(E.ziel) ? (E.faellig ? tageDiff(E.datum, E.faellig) : L.num(c.einst.zahlungsziel)) : L.num(E.ziel);
      const ob = E.objektId ? objekte.find(o => o.id === E.objektId) : null;
      const r = {
        id: E.id, historisch: true, art: g < 0 ? 'storno' : 'rechnung', nr, datum: E.datum, von: E.von || '', bis: E.bis || (E.von ? L.monatsende(E.von) : ''),
        ziel, faellig: E.faellig || L.plusTage(E.datum, ziel), kundeId: E.kundeId || '', kunde: Object.assign({}, E.kunde),
        objektId: ob ? ob.id : '', objekt: ob ? G.objektText(ob) : String(E.objekt || '').trim(), angebotNr: String(E.angebotNr || '').trim(), ku: !!E.ku, ustSatz: E.ku ? 0 : L.num(E.ustSatz),
        betrag: L.round2(g), netto: !E.ku && !leer(E.netto) ? L.round2(L.num(E.netto)) : '',
        positionen: E.positionen.filter(p => String(p.text).trim() || !leer(p.preis)).map(p => ({ text: String(p.text).trim(), menge: leer(p.menge) ? 1 : L.num(p.menge), einheit: String(p.einheit || '').trim(), preis: L.num(p.preis) || 0 })),
        zahlungen: g > 0 ? z : [], storniertDurch: String(E.storniertDurch || '').trim() || undefined,
        dateiId: vorhanden ? vorhanden.dateiId || '' : '', dateiName: vorhanden ? vorhanden.dateiName || '' : '',
        importiert: vorhanden ? vorhanden.importiert || jetzt : jetzt, erstellt: vorhanden ? vorhanden.erstellt || jetzt : jetzt, geaendert: jetzt
      };
      if (!r.storniertDurch) delete r.storniertDurch;
      if (vorhanden) for (const k of ['notizIntern', 'versendet', 'erinnerung']) if (vorhanden[k] !== undefined) r[k] = vorhanden[k];
      const aenderungen = [];
      if (datei) {
        const d = { id: 'd' + G.uid(), name: datei.name, mime: 'application/pdf', groesse: datei.u8.length, hash: datei.hash, base64: zuB64(datei.u8), erstellt: jetzt };
        if (scan) {
          d.quelle = 'scan';
          d.originale = datei.originale.map(o => ({ name: o.name, mime: o.mime, groesse: o.u8.length, hash: o.hash, base64: zuB64(o.u8) }));
          d.groesse += datei.originale.reduce((x, o) => x + o.u8.length, 0);
        }
        r.dateiId = d.id; r.dateiName = datei.name;
        aenderungen.push({ datei: d });
      }
      // Kontrolle direkt vor dem Speichern gegen den gespeicherten Stand – nichts überschreiben
      const frisch = await DB.alle('rechnungen');
      if (frisch.some(x => x.nr && x.id !== r.id && L.nrSchluessel(x.nr) === L.nrSchluessel(r.nr))) throw new Error('Die Rechnungsnummer ' + r.nr + ' ist bereits vorhanden.');
      if (!vorhanden && frisch.some(x => x.id === r.id)) throw new Error('Diese Rechnung wurde bereits gespeichert.');
      aenderungen.push({ s: 'rechnungen', obj: r });
      // Nummer im Register vermerken (wird nie neu vergeben)
      const reg = G.klon((await DB.meta('nummern')) || { RE: {}, ANG: {} });
      reg.RE = reg.RE || {};
      if (!reg.RE[L.nrSchluessel(r.nr)]) { reg.RE[L.nrSchluessel(r.nr)] = r.nr; aenderungen.push({ meta: 'nummern', wert: reg }); }
      await DB.schreiben(aenderungen);
      if (vorhanden) toast('Angaben gespeichert', { ton: 'ok', icon: 'check' });
      setSpeichert(false);
      onFertig && onFertig(r);
    } catch (e) { setSpeichert(false); fehlerToast(e); }
  }

  const titel = vorhanden ? 'Importierte Angaben korrigieren' : 'Rechnung importieren';
  return html`<div class="seite schmal import-formular">
    <${SeitenKopf} titel=${titel} untertitel=${fortschritt ? 'Datei ' + fortschritt : (vorhanden ? vorhanden.nr : 'Angaben prüfen und speichern')} />
    ${datei && html`<${Karte} titel=${scan ? 'Scan' : 'Original-PDF'} icon=${scan ? 'scan-line' : 'file-text'}>
      <p><b>${datei.name}</b> · ${Math.max(1, Math.round(datei.u8.length / 1024))} KB</p>
      <p class="small muted">${scan ? `${datei.originale.length} Originalfoto${datei.originale.length > 1 ? 's werden' : ' wird'} unverändert gespeichert, dazu eine PDF aus den aufbereiteten Seiten.` : 'Die Datei wird unverändert gespeichert.'}</p>
      ${a && a.ocr && html`<p class="small"><b>Texterkennung:</b> Die Werte wurden aus dem Bild gelesen (Lesesicherheit ${Math.round(a.ocrKonf || 0)} %). Bitte <b>alle</b> Angaben mit dem Original vergleichen.</p>`}
      ${a && !fehler && html`<p class="small muted"><span class="pruef-muster"></span> Gelb markierte Felder wurden nicht sicher erkannt – bitte alle Angaben prüfen.</p>`}
      ${fehler && html`<${Hinweis} ton="warn">${fehler}<//>`}
    <//>`}
    ${hinweise.length > 0 && html`<${Hinweis} ton="warn" icon="triangle-alert"><b>Bitte prüfen:</b> ${hinweise.map(x => html`<div>${x}</div>`)}<//>`}
    ${vorhanden && html`<${Hinweis} icon="info">Importierte Rechnung${vorhanden.dateiName ? ' · Original: ' + vorhanden.dateiName + ' (bleibt unverändert)' : ''}. Änderungen betreffen nur die erfassten Angaben.<//>`}

    <${Karte} titel="Rechnung" icon="receipt-euro">
      <div class="formular-raster">
        <${Text} label="Original-Rechnungsnummer *" wert=${E.nr} setze=${v => setze('nr', v)} pruefen=${mark('nr', 'nr', E.nr)} extra=${{ autocapitalize: 'characters', autocomplete: 'off' }} cls="breit" />
        <${Text} label="Rechnungsdatum *" typ="date" wert=${E.datum} setze=${v => setze('datum', v)} pruefen=${mark('datum', 'datum', E.datum)} />
        <${Text} label="Zahlbar bis" typ="date" wert=${E.faellig} setze=${v => setze('faellig', v)} pruefen=${mark('faellig', 'faellig', E.faellig)} />
        <${Text} label="Leistungszeitraum von" typ="date" wert=${E.von} setze=${v => setze('von', v)} pruefen=${mark('von', 'von', E.von)} />
        <${Text} label="bis" typ="date" wert=${E.bis} setze=${v => setze('bis', v)} pruefen=${mark('bis', 'bis', E.bis)} />
        <${Zahl} label="Zahlungsziel (Tage)" stellen=${0} wert=${E.ziel} setze=${v => setze('ziel', v)} />
        <${Text} label="Bezug Angebot (optional)" wert=${E.angebotNr} setze=${v => setze('angebotNr', v)} />
      </div>
    <//>

    <${Karte} titel="Kunde und Rechnungsanschrift" icon="users">
      <div class="formular-raster">
        <${Auswahl} label="Kunde in der App" cls="breit" wert=${E.kundeId} setze=${kundeWaehlen} leer="– nicht in der Kundenliste –"
          optionen=${c.kunden.map(k => [k.id, k.name + (k.zusatz ? ' (' + k.zusatz + ')' : '') + ' · ' + k.nr])} />
        <${Text} label="Name / Firma *" cls="breit" wert=${E.kunde.name} setze=${v => setze('kunde.name', v)} pruefen=${mark('name', 'kunde.name', E.kunde.name)} />
        <${Text} label="Zusatz / Ansprechpartner" cls="breit" wert=${E.kunde.zusatz} setze=${v => setze('kunde.zusatz', v)} pruefen=${mark('zusatz', 'kunde.zusatz', E.kunde.zusatz)} />
        <${Text} label="Straße und Hausnummer" cls="breit" wert=${E.kunde.strasse} setze=${v => setze('kunde.strasse', v)} pruefen=${mark('strasse', 'kunde.strasse', E.kunde.strasse)} />
        <${Text} label="PLZ" wert=${E.kunde.plz} setze=${v => setze('kunde.plz', v)} pruefen=${mark('plz', 'kunde.plz', E.kunde.plz)} extra=${{ inputmode: 'numeric' }} />
        <${Text} label="Ort" wert=${E.kunde.ort} setze=${v => setze('kunde.ort', v)} pruefen=${mark('ort', 'kunde.ort', E.kunde.ort)} />
        ${objekte.length > 0
          ? html`<${Auswahl} label="Objekt / Leistungsort" cls="breit" wert=${E.objektId} setze=${v => setze('objektId', v)} leer=${E.objekt ? 'Wie erfasst: ' + E.objekt : '– kein Objekt –'} optionen=${objekte.map(o => [o.id, G.objektText(o)])} />`
          : html`<${Text} label="Objekt / Leistungsort (optional)" cls="breit" wert=${E.objekt} setze=${v => setze('objekt', v)} />`}
      </div>
    <//>

    <${Karte} titel="Betrag" icon="euro">
      <${Schalter} label="Kleinunternehmer (ohne Umsatzsteuer)" wert=${E.ku} setze=${v => setze('ku', v)} />
      <div class="formular-raster" style="margin-top:var(--s-3)">
        <${Zahl} label="Rechnungsbetrag (Gesamt) *" einheit="€" wert=${E.betrag} setze=${v => setze('betrag', v)} pruefen=${mark('gesamt', 'betrag', E.betrag)} cls=${E.ku ? 'breit' : ''} />
        ${!E.ku && html`<${Zahl} label="Nettobetrag" einheit="€" wert=${E.netto} setze=${v => setze('netto', v)} pruefen=${mark('netto', 'netto', E.netto)} />
          <${Zahl} label="USt-Satz" einheit="%" stellen="auto" wert=${L.round2(L.num(E.ustSatz) * 100)} setze=${v => setze('ustSatz', v === '' ? 0 : v / 100)} />`}
      </div>
      <p class="small muted">Der Rechnungsbetrag ist der Originalbetrag und wird unverändert übernommen. Negative Beträge = Stornorechnung / Gutschrift.</p>
    <//>

    <${Karte} titel="Positionen" untertitel="optional – maßgeblich bleibt der Rechnungsbetrag" icon="list"
      aktionen=${html`<button class="btn sm" onClick=${() => aendern(n => n.positionen.push({ text: '', menge: 1, einheit: 'Psch.', preis: '' }))}><${Icon} n="plus" />Position</button>`}>
      ${E.positionen.length ? html`<div class="posliste">${E.positionen.map((p, i) => html`<div class=${'posblock' + (p.unsicher ? ' pruefen-rand' : '')} key=${i}>
          <div class="pos-oben"><span class="pos-nr">${i + 1}</span>${p.unsicher && html`<${Badge} ton="warn">unsicher<//>`}<span class="grow"></span>
            <button class="btn sm ghost icon-only danger" title="Position entfernen" onClick=${() => aendern(n => n.positionen.splice(i, 1))}><${Icon} n="trash-2" /></button></div>
          <${Bereich} label="Beschreibung" zeilen=${2} wert=${p.text} setze=${v => aendern(n => { n.positionen[i].text = v; n.positionen[i].unsicher = false; })} />
          <div class="formular-raster drei">
            <${Zahl} label="Menge" stellen="auto" wert=${p.menge} setze=${v => aendern(n => { n.positionen[i].menge = v; })} />
            <${Text} label="Einheit" wert=${p.einheit} setze=${v => aendern(n => { n.positionen[i].einheit = v; })} />
            <${Zahl} label="Einzelpreis" einheit="€" wert=${p.preis} setze=${v => aendern(n => { n.positionen[i].preis = v; })} />
          </div>
        </div>`)}</div>` : html`<p class="small muted">Keine Positionen erkannt. Optional hinzufügen.</p>`}
      ${posAbweichung && html`<${Hinweis} ton="warn">Die Positionen ergeben ${euro(posSumme)}, der ${E.ku ? 'Rechnungsbetrag' : 'Nettobetrag'} ist ${euro(vergleich)}. Gespeichert wird der Originalbetrag – bitte Positionen prüfen.<//>`}
    <//>

    <${Karte} titel="Zahlungsstatus" icon="wallet">
      <div class="formular-raster">
        <${Auswahl} label="Status" cls="breit" wert=${E.zahlStatus} setze=${v => setze('zahlStatus', v)}
          optionen=${[['offen', 'Offen (noch nicht bezahlt)'], ['bezahlt', 'Vollständig bezahlt'], ['teilweise', 'Teilweise bezahlt']]} />
        ${E.zahlStatus === 'bezahlt' && html`<${Text} label="Bezahlt am *" typ="date" wert=${(E.zahlungen[0] || {}).datum || ''} pruefen=${!(E.zahlungen[0] || {}).datum}
          setze=${v => aendern(n => { const z0 = n.zahlungen[0] || { id: G.uid(), notiz: '' }; n.zahlungen = [Object.assign(z0, { datum: v, betrag: '' })]; })} />`}
      </div>
      ${E.zahlStatus === 'teilweise' && html`<div class="zahlungen-eingabe">${E.zahlungen.map((z, i) => html`<div class="formular-raster zahlung-zeile" key=${z.id || i}>
          <${Text} label=${'Zahlung ' + (i + 1) + ' am'} typ="date" wert=${z.datum} setze=${v => aendern(n => { n.zahlungen[i].datum = v; })} />
          <${Zahl} label="Betrag" einheit="€" wert=${z.betrag} setze=${v => aendern(n => { n.zahlungen[i].betrag = v; })} />
          ${E.zahlungen.length > 1 && html`<button class="btn sm ghost icon-only danger" title="Zahlung entfernen" onClick=${() => aendern(n => n.zahlungen.splice(i, 1))}><${Icon} n="x" /></button>`}
        </div>`)}
        <button class="btn sm" onClick=${() => aendern(n => n.zahlungen.push({ id: G.uid(), datum: '', betrag: '', notiz: '' }))}><${Icon} n="plus" />Weitere Zahlung</button></div>`}
      <div class="summen-zeile"><span>Noch offen</span><b class="num">${euro(offen)}</b></div>
      <${Text} label="Storniert durch Rechnung Nr. (nur falls storniert)" wert=${E.storniertDurch} setze=${v => setze('storniertDurch', v)} />
    <//>

    ${fehlerListe.length > 0 && html`<div ref=${fehlerRef}><${Hinweis} ton="fehler" icon="circle-alert">${fehlerListe.map(x => html`<div>${x}</div>`)}<//></div>`}

    <div class="aktionsleiste">
      ${onAbbrechen && html`<button class="btn ghost" disabled=${speichert} onClick=${onAbbrechen}>Abbrechen</button>`}
      <span class="grow"></span>
      ${onUeberspringen && !vorhanden && html`<button class="btn" disabled=${speichert} onClick=${onUeberspringen}>Überspringen</button>`}
      <button class="btn primary" disabled=${speichert} onClick=${speichern}><${Icon} n="check" />${weitere && !vorhanden ? 'Speichern & weiter' : 'Speichern'}</button>
    </div>
  </div>`;
}
