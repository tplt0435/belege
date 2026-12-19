// Gemeinsame Teile für Beleg-Seiten: Papier-Vorschau (aus derselben Ansicht wie das PDF), Belegliste
import { html, Icon, useState, useEffect, useRef, geheZu, euro, datum, datumKurz } from '../kern.js';
import { StatusBadge, Leer, Hinweis, bestaetigen, hinweisDialog, toast, fehlerToast, haptik } from '../ui.js';
import { ctx } from '../zustand.js';
import * as G from '../geschaeft.js';
import * as A from '../aktionen.js';
import { pdfArt, ART_TEXT } from '../original.js';
import { rechnungEntfernenFragen } from './papierkorb.js';
const L = globalThis.Logik;

// PDF eines Belegs teilen / ansehen / herunterladen (Original bzw. gesicherte Rekonstruktion aus dem Speicher, sonst neu erzeugt)
export function pdfMachen(typ, b, was) {
  return A.pdfDatei(typ, b).then(d => (was === 'teilen' ? A.teilen(d, b.nr || 'Entwurf') : was === 'oeffnen' ? A.oeffnen(d) : A.herunterladen(d)))
    .catch(e => fehlerToast(e, 'PDF'));
}
// Welche PDF-Fassung liegt vor? Original nur, wenn beim Festschreiben gespeichert – sonst ausdrücklich „Rekonstruktion“.
export function PdfFassung({ b }) {
  const art = pdfArt(b);
  if (art === 'entwurf') return null;
  const ref = b.original || b.rekonstruktion;
  return html`<div class=${'pdf-fassung small ' + (art === 'original' ? 'ist-original' : 'muted')} title=${ref ? 'SHA-256: ' + ref.sha256 : ''}>
    <span class="pdf-art"><${Icon} n=${art === 'original' ? 'shield-check' : 'history'} cls="klein" />${ART_TEXT[art]}${ref ? html` · gespeichert am ${datum(ref.erstellt.slice(0, 10))}` : ''}</span>
    ${ref && html`<span class="pdf-sha">SHA-256 <span class="num">${ref.sha256.slice(0, 12)}…</span></span>`}</div>`;
}

// Vorschau eines Belegs – nutzt PDF.ansicht, damit Bildschirm und PDF identisch sind
export function Papier({ typ, b, c }) {
  const v = typ === 'RE' ? G.rechnungVoll(c, b) : G.angebotVoll(c, b);
  let a;
  try { a = globalThis.PDF.ansicht(typ, v, A.pdfKontext()); } catch (e) { return html`<div class="hinweis fehler">Vorschau nicht möglich: ${e.message}</div>`; }
  const f = a.firma || {};
  const logo = c.logo && c.logo.base64 ? `data:${c.logo.mime || 'image/jpeg'};base64,${c.logo.base64}` : null;
  return html`<div class="papier-rahmen"><article class="papier" aria-label="Belegvorschau">
    <header class="papier-kopf"><div><div class="papier-absender">${[f.name, f.strasse, [f.plz, f.ort].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}</div>
      <div class="papier-empf">${a.empf.map((z, i) => html`${i ? html`<br />` : ''}${z}`)}</div></div>
      ${logo && html`<img src=${logo} alt="" class="papier-logo" />`}</header>
    <div class="papier-meta">${a.info.filter(x => x[1]).map(x => html`<div><span>${x[0]}</span><b class="num" style=${x[3] ? 'color:var(--fehler)' : ''}>${x[1]}</b></div>`)}</div>
    <h2 class="papier-titel">${a.titel}</h2>
    ${a.z16 && html`<p class="papier-text"><b>${a.z16}</b></p>`}${a.z17 && html`<p class="papier-text">${a.z17}</p>`}
    ${a.anrede && html`<p class="papier-text">${a.anrede}</p>`}${a.einleitung && html`<p class="papier-text">${a.einleitung}</p>`}
    <table class="papier-pos"><thead><tr><th>Pos.</th><th>Leistung</th>${typ === 'ANG' && html`<th class="nur-desktop">Intervall</th>`}<th class="rechts">Menge</th><th class="rechts">Preis</th><th class="rechts">Betrag</th></tr></thead>
      <tbody>${a.positionen.map((p, i) => html`<tr><td>${i + 1}</td><td>${p.text}${typ === 'ANG' && html`<div class="micro muted nur-mobil">${p.intervall}</div>`}</td>${typ === 'ANG' && html`<td class="nur-desktop">${p.intervall}</td>`}<td class="rechts num nowrap">${p.menge} ${p.einheit}</td><td class="rechts num nowrap">${p.preis}</td><td class="rechts num nowrap">${p.betrag}</td></tr>`)}</tbody></table>
    ${a.summen.map(([t, w], i) => html`<div class=${'papier-summe' + (i === a.summen.length - 1 ? '' : ' neben')}><span>${t}</span><b class="num">${w}</b></div>`)}
    ${a.layout >= 2 ? html`<div class="papier-abschluss">
        ${a.nachText.map(t => html`<p class=${'papier-text klein' + (t.bold ? ' semibold' : '') + (t.ku ? ' papier-ku' : '')}>${t.text}</p>`)}
        ${a.zahlung && html`<${ZahlungsBlock} z=${a.zahlung} />`}
        <p class="papier-text klein papier-gruss">${a.gruss}</p>
        <p class="papier-text klein papier-name"><b>${f.inhaber || ''}</b><br /><span class="papier-firma">${f.name || ''}</span></p></div>`
    : html`${a.nachText.map(t => html`<p class=${'papier-text klein' + (t.bold ? ' semibold' : '')}>${t.text}</p>`)}
    ${a.zahlung && html`<${ZahlungsBlock} z=${a.zahlung} />`}
    <p class="papier-text klein">${a.gruss}<br />${f.inhaber || f.name || ''}</p>`}
    <footer class="papier-fuss">${[f.bank && 'Bank: ' + f.bank, f.iban && 'IBAN ' + f.iban, f.bic && 'BIC ' + f.bic, f.stnr && 'Steuernr. ' + f.stnr].filter(Boolean).join(' · ')}</footer>
    ${a.entwurf && html`<div class="papier-wasserzeichen">ENTWURF</div>`}
  </article></div>`;
}

// Zahlungs-QR-Code in der Vorschau – derselbe EPC-Text wie im PDF
function ZahlungsBlock({ z }) {
  let qr = null;
  if (z.text) { try { qr = globalThis.EPC.svgPfad(z.text); } catch (e) { qr = null; } }
  if (z.satz) return html`<section class="papier-zahlung schlank" aria-label="Zahlungs-QR-Code">
    <div class="papier-qr">${qr ? html`<svg viewBox=${'0 0 ' + qr.groesse + ' ' + qr.groesse} role="img" aria-label="EPC-QR-Code für die Überweisung" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff" /><path d=${qr.d} fill="#000" /></svg>`
      : html`<div class="papier-qr-platzhalter">${z.platzhalter}</div>`}</div>
    <p class="papier-zahlung-satz">${z.satz}</p>
  </section>`;
  return html`<section class="papier-zahlung" aria-label="Zahlungs-QR-Code">
    <div class="papier-qr">${qr ? html`<svg viewBox=${'0 0 ' + qr.groesse + ' ' + qr.groesse} role="img" aria-label="EPC-QR-Code für die Überweisung" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff" /><path d=${qr.d} fill="#000" /></svg>`
      : html`<div class="papier-qr-platzhalter">${z.platzhalter}</div>`}</div>
    <div class="papier-zahlung-text"><b>${z.titel}</b>
      <dl>${z.zeilen.map(([k, w]) => html`<dt>${k}</dt><dd class="num">${w}</dd>`)}</dl>
      ${z.hinweis && html`<p>${z.hinweis}</p>`}</div>
  </section>`;
}

/* ---------- Entwurf löschen (gemeinsam für Wischgeste, Papierkorb in der Tabelle und Editor) ----------
   Nur echte Entwürfe: festgeschriebene Belege (mit Nummer) und vorgemerkte Entwürfe werden nie gelöscht –
   zusätzlich prüft A.entwurfLoeschen das noch einmal am gespeicherten Stand. */
export const loeschbar = b => !!b && !b.nr && !b.festschreibenAngefordert;
// Angebote: jedes Angebot (alle Status, auch Entwürfe) kann in den Papierkorb – nicht endgültig gelöscht, jederzeit wiederherstellbar
export const entfernbar = (typ, b, c) => typ === 'ANG' && !!b && !A.angebotEntfernbar(c, b);
export async function angebotEntfernenFragen(a, vorher) {
  const c = ctx();
  const grund = A.angebotEntfernbar(c, a);
  if (grund) { hinweisDialog('Verschieben nicht möglich', grund); return false; }
  const name = (a.kunde || {}).name || ((c.kunden || []).find(x => x.id === a.kundeId) || {}).name;
  const hinweise = A.angebotHinweise(c, a);
  const titel = (a.nr ? 'Angebot ' + a.nr : 'Angebotsentwurf') + ' in den Papierkorb?';
  const ok = await bestaetigen(titel, html`<div class="stack eng"><p>Das Angebot${name ? html` für <b>${name}</b>` : ''} verschwindet aus allen Listen – auf allen Geräten.</p>
    ${hinweise.length > 0 && html`<${Hinweis} ton="warn">${hinweise.map(h => html`<div>${h}</div>`)}<div>Es bleibt im Papierkorb mit Inhalt, Nummer, Status und Verknüpfungen vollständig nachvollziehbar.</div><//>`}
    <p class="small muted">Nicht endgültig gelöscht: Unter „Angebote → Papierkorb“ lässt es sich jederzeit wiederherstellen.${a.nr ? ' Die Nummer ' + a.nr + ' bleibt vergeben und wird nicht erneut verwendet.' : ''}</p></div>`,
    { ok: 'In den Papierkorb', gefahr: true });
  if (!ok) return false;
  try {
    if (vorher) await vorher();
    await A.angebotEntfernen(a.id);
    toast((a.nr ? 'Angebot ' + a.nr : 'Angebotsentwurf') + ' im Papierkorb', { icon: 'trash-2', dauer: 8000,
      aktion: { text: 'Rückgängig', f: () => A.angebotWiederherstellen(a.id).then(() => toast('Wiederhergestellt')).catch(fehlerToast) } });
    return true;
  } catch (e) { fehlerToast(e); return false; }
}
export async function entwurfLoeschenFragen(typ, b, vorher) {
  if (!b) return false;
  if (typ === 'ANG') return angebotEntfernenFragen(b, vorher);   // Angebotsentwürfe kommen ebenfalls in den Papierkorb
  if (b.nr) { toast('Festgeschriebene Belege können nicht gelöscht werden.', { ton: 'fehler' }); return false; }
  if (b.festschreibenAngefordert) { hinweisDialog('Löschen nicht möglich', 'Der Entwurf ist zum Festschreiben vorgemerkt. Bitte zuerst im Entwurf die Vormerkung aufheben.'); return false; }
  const k = (ctx().kunden || []).find(x => x.id === b.kundeId);
  const was = typ === 'RE' ? 'Rechnungsentwurf' : 'Angebotsentwurf';
  const ok = await bestaetigen(was + ' löschen?', html`<p>${k ? html`Der ${was} für <b>${k.name}</b> wird` : html`Der ${was} wird`} endgültig entfernt. Festgeschriebene Rechnungen und Angebote sind davon nie betroffen.</p>`, { ok: 'Löschen', gefahr: true });
  if (!ok) return false;
  try { if (vorher) await vorher(); await A.entwurfLoeschen(typ, b.id); toast('Entwurf gelöscht', { icon: 'trash-2' }); return true; }
  catch (e) { fehlerToast(e); return false; }
}

/* ---------- Wischgeste (wie Apple Mail): Zeile nach links ziehen → Papierkorb ----------
   Senkrechtes Scrollen bleibt beim Browser (touch-action: pan-y). Erst eine eindeutig waagerechte Bewegung
   verschiebt die Zeile; Löschen geschieht nie durch die Geste selbst, sondern nur über Papierkorb + Rückfrage. */
let offeneZeile = null;   // höchstens eine Zeile ist geöffnet
// Schwung wie bei iOS: aus der Loslass-Geschwindigkeit den Ruhepunkt vorhersagen (Apple, „Designing Fluid Interfaces“)
const projektion = (v, d = 0.99) => (v / 1000) * d / (1 - d);   // 0,99: straffer, für kurze Wege (Apple: 0,998 nur fürs Scrollen)
// Gummiband: je weiter über die Kante, desto stärker gebremst – kein harter Stopp
const gummiband = (ueber, dim, c = 0.55) => (ueber * dim * c) / (dim + c * Math.abs(ueber));
const SCHWELLE = 10;      // ab dieser Bewegung (px) wird die Richtung entschieden – wie die übliche Tipp-Toleranz
function WischZeile({ href, children, loeschen, label, aktion = 'Entwurf löschen: ' }) {
  const [x, setX] = useState(0); const [zieht, setZieht] = useState(false);
  const z = useRef({}); const wurzel = useRef(); const knopf = useRef();
  const breite = () => (knopf.current ? knopf.current.parentElement.offsetWidth : 0);
  const schliessen = () => { setX(0); if (offeneZeile && offeneZeile.wurzel === wurzel) offeneZeile = null; };
  const oeffnen = () => { if (offeneZeile && offeneZeile.wurzel !== wurzel) offeneZeile.schliessen(); offeneZeile = { wurzel, schliessen }; if (x > -breite() + 1) haptik('leicht'); setX(-breite()); };
  useEffect(() => () => { if (offeneZeile && offeneZeile.wurzel === wurzel) offeneZeile = null; }, []);
  // geöffnet: Tippen außerhalb oder Scrollen schließt wieder
  useEffect(() => {
    if (!x || zieht) return;
    const aussen = e => { if (!wurzel.current || !wurzel.current.contains(e.target)) schliessen(); };
    const inh = document.getElementById('inhalt');
    document.addEventListener('pointerdown', aussen, true); inh && inh.addEventListener('scroll', schliessen, { passive: true });
    return () => { document.removeEventListener('pointerdown', aussen, true); inh && inh.removeEventListener('scroll', schliessen); };
  }, [x, zieht]);
  const down = e => {
    if (e.button > 0) return;
    z.current = { x0: e.clientX, y0: e.clientY, start: x, richtung: null, id: e.pointerId, bewegt: false, verlauf: [] };
  };
  const move = e => {
    const s = z.current; if (s.id !== e.pointerId || s.richtung === 'v') return;
    const dx = e.clientX - s.x0, dy = e.clientY - s.y0;
    if (!s.richtung) {
      if (Math.abs(dy) >= SCHWELLE && Math.abs(dy) > Math.abs(dx)) { s.richtung = 'v'; return; }
      if (Math.abs(dx) < SCHWELLE || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      s.richtung = 'h'; s.bewegt = true; setZieht(true);
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* ältere Browser */ }
    }
    const b = breite();
    let nx = s.start + dx;
    if (nx > 0) nx = gummiband(nx, b || 80);                  // nach rechts: nur leichtes Nachgeben
    if (nx < -b) nx = -b + gummiband(nx + b, b || 80);        // über den Papierkorb hinaus gebremst
    s.nx = nx; setX(nx);
    s.verlauf.push([e.timeStamp, e.clientX]); if (s.verlauf.length > 5) s.verlauf.shift();
  };
  const up = e => {
    const s = z.current; if (s.id !== e.pointerId) return;
    if (s.richtung === 'h') {
      setZieht(false); const b = breite(); const v = s.verlauf || [];
      const tempo = v.length > 1 ? (v[v.length - 1][1] - v[0][1]) / Math.max(1, v[v.length - 1][0] - v[0][0]) * 1000 : 0;   // px/s
      const ziel = (s.nx ?? s.start) + projektion(tempo);      // wohin die Bewegung „geworfen“ wird
      ziel < -b / 2 ? oeffnen() : schliessen();
    }
    z.current = { bewegt: s.bewegt };
  };
  const abbruch = () => { if (z.current.richtung === 'h') { setZieht(false); z.current.start < 0 ? oeffnen() : schliessen(); } z.current = {}; };
  // Nach einer Wischbewegung oder bei geöffneter Zeile öffnet ein Tippen den Beleg nicht, sondern schließt nur
  const klick = e => { if (z.current.bewegt || x) { e.preventDefault(); e.stopPropagation(); z.current = {}; if (x) schliessen(); } };
  const tippen = async () => { const ok = await loeschen(); if (!ok) schliessen(); };
  return html`<div class=${'wisch' + (x ? ' offen' : '')} ref=${wurzel}>
    <div class="wisch-aktion"><button class="wisch-loeschen" ref=${knopf} tabindex=${x ? 0 : -1} aria-label=${aktion + label} onClick=${tippen}><${Icon} n="trash-2" /></button></div>
    <a class=${'listzeile wisch-inhalt' + (zieht ? ' zieht' : '')} href=${href} style=${x ? `transform: translateX(${x}px)` : ''}
      onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${abbruch} onClickCapture=${klick} draggable="false">${children}</a>
  </div>`;
}

// Belegliste: Desktop Tabelle, iPhone Listenzeilen
export function BelegListe({ typ, zeilen, c, leer, kompakt }) {
  if (!zeilen.length) return leer || html`<${Leer} icon=${typ === 'RE' ? 'receipt-euro' : 'file-pen-line'} titel="Keine Belege" />`;
  const pfad = typ === 'RE' ? 'rechnungen/' : 'angebote/';
  const info = b => typ === 'RE' ? G.reInfo(c, b) : G.angInfo(c, b);
  // Anzeige wie im PDF: Platzhalter [Monat]/[Monatsname] aufgelöst (nur Darstellung, gespeicherter Text bleibt unverändert)
  const posText = b => { const t = (G.aktivePos(b)[0] || {}).text || ''; if (!/\[Monat/.test(t)) return t; return typ === 'RE' ? L.platzhalterRechnung(t, b.von || b.datum || L.heute()) : L.platzhalterAngebot(t); };
  const kannWeg = b => (typ === 'ANG' ? entfernbar(typ, b, c) : loeschbar(b) || (!!b.nr && !A.rechnungEntfernbar(c, b)));
  const mitLoeschen = !kompakt && zeilen.some(kannWeg);
  const loeschen = b => (typ === 'ANG' ? angebotEntfernenFragen(b) : b.nr ? rechnungEntfernenFragen(b) : entwurfLoeschenFragen(typ, b));
  const wegText = b => (typ === 'ANG' || (b && b.nr) ? 'In den Papierkorb: ' : 'Entwurf löschen: ');
  return html`
    <div class="tabelle-wrap nur-desktop"><table class=${'tabelle' + (kompakt ? ' kompakt' : '')}>
      <thead><tr><th>Nummer</th><th>${kompakt ? 'Objekt / Leistung' : 'Kunde / Leistung'}</th><th>Datum</th>${kompakt ? '' : typ === 'RE' ? html`<th class="spalte-neben">Fällig</th>` : html`<th class="spalte-neben">Gültig bis</th>`}<th class="rechts">Betrag</th>${typ === 'RE' && !kompakt && html`<th class="rechts spalte-neben">Offen</th>`}<th>Status</th>${mitLoeschen && html`<th class="aktion-zelle"><span class="sr-only">Aktionen</span></th>`}</tr></thead>
      <tbody>${zeilen.map(b => { const i = info(b); const v = typ === 'RE' ? G.rechnungVoll(c, b) : G.angebotVoll(c, b); return html`<tr class="klickbar" key=${b.id} onClick=${() => geheZu(pfad + b.id)}>
        <td class="nowrap"><span class="primaer num">${b.nr || html`<span class="muted">Entwurf</span>`}</span>${b.nr && html` <span class="subtle" title="festgeschrieben"><${Icon} n="lock" cls="klein" /></span>`}${b.historisch && html` <span class="micro subtle">importiert</span>`}</td>
        <td class="spalte-text">${kompakt ? html`<div class="truncate">${b.objekt || posText(b) || '–'}</div>` : html`<div class="primaer truncate">${i.kunde.name || html`<span class="muted">Kein Kunde</span>`}</div><div class="sekundaer truncate">${b.objekt || posText(b)}</div>`}</td>
        <td class="muted nowrap num">${datum(b.datum)}</td>${!kompakt && html`<td class="muted nowrap num spalte-neben">${typ === 'RE' ? (b.nr && b.art !== 'storno' ? datum(v.faellig) : '–') : datum(v.gueltigBis)}</td>`}
        <td class="rechts num nowrap">${typ === 'RE' ? euro(i.gesamt) : i.hauptText}</td>
        ${typ === 'RE' && !kompakt && html`<td class="rechts num spalte-neben">${i.offen > 0 ? html`<span class="medium">${euro(i.offen)}</span>` : html`<span class="subtle">–</span>`}</td>`}
        <td><${StatusBadge} s=${i.status} /></td>
        ${mitLoeschen && html`<td class="aktion-zelle">${kannWeg(b) && html`<button class="btn ghost icon-only sm zeile-loeschen" aria-label=${wegText(b) + (i.kunde.name || 'ohne Kunde')} title=${typ === 'ANG' || b.nr ? 'In den Papierkorb' : 'Entwurf löschen'}
          onClick=${e => { e.stopPropagation(); loeschen(b); }}><${Icon} n="trash-2" cls="klein" /></button>`}</td>`}</tr>`; })}</tbody></table></div>
    <div class="liste nur-mobil">${zeilen.map(b => { const i = info(b);
      const inhalt = html`<div class="grow"><div class="titel truncate">${i.kunde.name || 'Kein Kunde'}</div><div class="unter truncate num">${b.nr || 'Entwurf'} · ${datumKurz(b.datum)}${b.objekt ? ' · ' + b.objekt : ''}</div></div>
      <div class="wert"><span class="num medium">${typ === 'RE' ? euro(i.gesamt) : i.hauptText}</span><${StatusBadge} s=${i.status} /></div>`;
      return kannWeg(b) && !kompakt ? html`<${WischZeile} key=${b.id} href=${'#/' + pfad + b.id} label=${i.kunde.name || 'ohne Kunde'} aktion=${wegText(b)} loeschen=${() => loeschen(b)}>${inhalt}<//>`
        : html`<a class="listzeile" key=${b.id} href=${'#/' + pfad + b.id}>${inhalt}</a>`; })}</div>`;
}

export const sortiereBelege = l => l.slice().sort((a, b) => (!a.nr ? 0 : 1) - (!b.nr ? 0 : 1) || String(b.datum).localeCompare(String(a.datum)) || String(b.nr || '').localeCompare(String(a.nr || '')));
