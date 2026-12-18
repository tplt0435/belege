// Gemeinsame Teile für Beleg-Seiten: Papier-Vorschau (aus derselben Ansicht wie das PDF), Belegliste
import { html, Icon, geheZu, euro, datum, datumKurz } from '../kern.js';
import { StatusBadge, Leer } from '../ui.js';
import * as G from '../geschaeft.js';
import * as A from '../aktionen.js';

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
    ${a.nachText.map(t => html`<p class=${'papier-text klein' + (t.bold ? ' semibold' : '')}>${t.text}</p>`)}
    <p class="papier-text klein">${a.gruss}<br />${f.inhaber || f.name || ''}</p>
    <footer class="papier-fuss">${[f.bank && 'Bank: ' + f.bank, f.iban && 'IBAN ' + f.iban, f.bic && 'BIC ' + f.bic, f.stnr && 'Steuernr. ' + f.stnr].filter(Boolean).join(' · ')}</footer>
    ${a.entwurf && html`<div class="papier-wasserzeichen">ENTWURF</div>`}
  </article></div>`;
}

// Belegliste: Desktop Tabelle, iPhone Listenzeilen
export function BelegListe({ typ, zeilen, c, leer, kompakt }) {
  if (!zeilen.length) return leer || html`<${Leer} icon=${typ === 'RE' ? 'receipt-euro' : 'file-pen-line'} titel="Keine Belege" />`;
  const pfad = typ === 'RE' ? 'rechnungen/' : 'angebote/';
  const info = b => typ === 'RE' ? G.reInfo(c, b) : G.angInfo(c, b);
  const posText = b => (G.aktivePos(b)[0] || {}).text || '';
  return html`
    <div class="tabelle-wrap nur-desktop"><table class=${'tabelle' + (kompakt ? ' kompakt' : '')}>
      <thead><tr><th>Nummer</th><th>${kompakt ? 'Objekt / Leistung' : 'Kunde / Leistung'}</th><th>Datum</th>${kompakt ? '' : typ === 'RE' ? html`<th>Fällig</th>` : html`<th>Gültig bis</th>`}<th class="rechts">Betrag</th>${typ === 'RE' && !kompakt && html`<th class="rechts">Offen</th>`}<th>Status</th></tr></thead>
      <tbody>${zeilen.map(b => { const i = info(b); const v = typ === 'RE' ? G.rechnungVoll(c, b) : G.angebotVoll(c, b); return html`<tr class="klickbar" key=${b.id} onClick=${() => geheZu(pfad + b.id)}>
        <td class="nowrap"><span class="primaer num">${b.nr || html`<span class="muted">Entwurf</span>`}</span>${b.nr && html` <span class="subtle" title="festgeschrieben"><${Icon} n="lock" cls="klein" /></span>`}${b.historisch && html` <span class="micro subtle">importiert</span>`}</td>
        <td style="max-width:320px">${kompakt ? html`<div class="truncate">${b.objekt || posText(b) || '–'}</div>` : html`<div class="primaer truncate">${i.kunde.name || html`<span class="muted">Kein Kunde</span>`}</div><div class="sekundaer truncate">${b.objekt || posText(b)}</div>`}</td>
        <td class="muted nowrap num">${datum(b.datum)}</td>${!kompakt && html`<td class="muted nowrap num">${typ === 'RE' ? (b.nr && b.art !== 'storno' ? datum(v.faellig) : '–') : datum(v.gueltigBis)}</td>`}
        <td class="rechts num nowrap">${typ === 'RE' ? euro(i.gesamt) : i.hauptText}</td>
        ${typ === 'RE' && !kompakt && html`<td class="rechts num">${i.offen > 0 ? html`<span class="medium">${euro(i.offen)}</span>` : html`<span class="subtle">–</span>`}</td>`}
        <td><${StatusBadge} s=${i.status} /></td></tr>`; })}</tbody></table></div>
    <div class="liste nur-mobil">${zeilen.map(b => { const i = info(b); return html`<a class="listzeile" key=${b.id} href=${'#/' + pfad + b.id}>
      <div class="grow"><div class="titel truncate">${i.kunde.name || 'Kein Kunde'}</div><div class="unter truncate num">${b.nr || 'Entwurf'} · ${datumKurz(b.datum)}${b.objekt ? ' · ' + b.objekt : ''}</div></div>
      <div class="wert"><span class="num medium">${typ === 'RE' ? euro(i.gesamt) : i.hauptText}</span><${StatusBadge} s=${i.status} /></div></a>`; })}</div>`;
}

export const sortiereBelege = l => l.slice().sort((a, b) => (!a.nr ? 0 : 1) - (!b.nr ? 0 : 1) || String(b.datum).localeCompare(String(a.datum)) || String(b.nr || '').localeCompare(String(a.nr || '')));
