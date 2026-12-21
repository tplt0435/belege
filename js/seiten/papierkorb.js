// Papierkorb (v3.3): ein Ort für alle gelöschten Rechnungen und Angebote – wiederherstellen, einzeln endgültig löschen, leeren.
// Keine Sperren: jeder Beleg im Papierkorb lässt sich endgültig löschen (mit klarer Bestätigung). Die Löschung gilt auf allen
// Geräten und bleibt auch gegen ältere Datenstände bestehen (Löschregister, siehe aktionen.js / merge.js).
import { html, Icon, useState, geheZu, euro, datum } from '../kern.js';
import { Leer, Hinweis, SeitenKopf, FilterLeiste, toast, fehlerToast, bestaetigen } from '../ui.js';
import { useDaten, ctx } from '../zustand.js';
import * as G from '../geschaeft.js';
import * as A from '../aktionen.js';

const kundeName = (c, b) => (b.kunde || {}).name || ((c.kunden || []).find(k => k.id === b.kundeId) || {}).name || 'Kein Kunde';
const artName = (typ, b) => typ === 'RE' ? (b.art === 'storno' ? 'Stornorechnung' : 'Rechnung') : 'Angebot';
const belegName = (typ, b) => b.nr ? artName(typ, b) + ' ' + b.nr : artName(typ, b) + 'sentwurf';
export const papierkorbAnzahl = c => (c.rechnungenEntfernt || []).length + (c.angeboteEntfernt || []).length;
// Kurzer, sachlicher Hinweis (sperrt nichts): gespeicherte Rechnungen sind in der Regel aufzubewahren
const Aufbewahrung = ({ n }) => n > 0 && html`<p class="small muted"><${Icon} n="info" cls="klein" /> Gespeicherte Rechnungen und Angebote sind in der Regel 8 Jahre aufzubewahren (§ 147 AO). Bei Bedarf das PDF vorher sichern.</p>`;

export function wiederherstellen(typ, b) {
  return A.wiederherstellen(typ, b.id).then(() => toast(belegName(typ, b) + ' wiederhergestellt', { icon: 'archive-restore' })).catch(fehlerToast);
}
export async function endgueltigFragen(typ, b) {
  const ok = await bestaetigen(belegName(typ, b) + ' endgültig löschen?', html`<div class="stack eng">
    <p>${belegName(typ, b)} für <b>${kundeName(ctx(), b)}</b> wird auf allen Geräten gelöscht – samt PDF. <b>Das lässt sich nicht rückgängig machen.</b></p>
    <${Aufbewahrung} n=${A.nochAufbewahren(b) ? 1 : 0} /></div>`, { ok: 'Endgültig löschen', gefahr: true });
  if (!ok) return false;
  try { await A.endgueltigLoeschen(typ, b.id); toast('Endgültig gelöscht', { icon: 'trash-2' }); return true; } catch (e) { fehlerToast(e); return false; }
}

/* ---------- Hinweis oben in der Detailansicht eines Belegs im Papierkorb ---------- */
export function PapierkorbBanner({ typ, b, zurueck }) {
  return html`<div class="papierkorb-banner"><${Hinweis} ton="warn" icon="trash-2"><b>Im Papierkorb</b> seit ${datum(b.entfernt.slice(0, 10))}${b.entferntGeraet ? ' (' + b.entferntGeraet + ')' : ''}.
    <div class="row wrap" style="margin-top:10px"><button class="btn sm" onClick=${() => wiederherstellen(typ, b)}><${Icon} n="archive-restore" cls="klein" />Wiederherstellen</button>
    <button class="btn sm danger" onClick=${async () => { if (await endgueltigFragen(typ, b)) geheZu(zurueck || 'papierkorb', true); }}><${Icon} n="trash-2" cls="klein" />Endgültig löschen</button></div><//></div>`;
}

/* ---------- Verweis am Ende einer Liste ---------- */
export function PapierkorbVerweis({ anzahl, art }) {
  if (!anzahl) return null;
  return html`<a class="papierkorb-verweis" href=${'#/papierkorb' + (art ? '?art=' + art : '')}><${Icon} n="trash-2" cls="klein" /><span class="grow">Papierkorb</span><span class="zaehler">${anzahl}</span><${Icon} n="chevron-right" cls="klein subtle" /></a>`;
}

/* ---------- Seite ---------- */
export function PapierkorbSeite() {
  const { c } = useDaten();
  const [art, setArt] = useState(() => (/[?&]art=(RE|ANG)/.exec(location.hash) || [])[1] || 'alle');
  const alle = [...(c.rechnungenEntfernt || []).map(b => ({ typ: 'RE', b })), ...(c.angeboteEntfernt || []).map(b => ({ typ: 'ANG', b }))]
    .sort((x, y) => String(y.b.entfernt).localeCompare(String(x.b.entfernt)));
  const l = alle.filter(x => art === 'alle' || x.typ === art);
  const nRe = alle.filter(x => x.typ === 'RE').length, nAng = alle.length - nRe;

  const leeren = async () => {
    const teile = [nRe && `${nRe} ${nRe === 1 ? 'Rechnung' : 'Rechnungen'}`, nAng && `${nAng} ${nAng === 1 ? 'Angebot' : 'Angebote'}`].filter(Boolean).join(' und ');
    const ok = await bestaetigen('Papierkorb leeren?', html`<div class="stack eng">
      <p><b>${teile}</b> ${alle.length === 1 ? 'wird' : 'werden'} auf allen Geräten endgültig gelöscht – samt PDF. <b>Das lässt sich nicht rückgängig machen.</b></p>
      <${Aufbewahrung} n=${alle.filter(x => A.nochAufbewahren(x.b)).length} /></div>`, { ok: 'Papierkorb leeren', gefahr: true });
    if (!ok) return;
    try { const e = await A.papierkorbLeeren(); toast(e.geloescht === 1 ? '1 Beleg endgültig gelöscht' : e.geloescht + ' Belege endgültig gelöscht', { icon: 'trash-2' }); } catch (e) { fehlerToast(e); }
  };

  return html`<div class="seite">
    <${SeitenKopf} titel="Papierkorb" untertitel=${alle.length ? `${alle.length} ${alle.length === 1 ? 'Beleg' : 'Belege'}` : 'Leer'}>
      ${alle.length > 0 && html`<button class="btn danger" onClick=${leeren}><${Icon} n="trash-2" />Papierkorb leeren</button>`}
    <//>
    ${alle.length > 0 && html`<${FilterLeiste} label="Belegart" wert=${art} onChange=${setArt} werte=${[['alle', 'Alle', alle.length], ['RE', 'Rechnungen', nRe], ['ANG', 'Angebote', nAng]]} />`}
    ${!alle.length ? html`<div class="karte"><${Leer} icon="trash-2" titel="Der Papierkorb ist leer" text="Gelöschte Rechnungen und Angebote landen zuerst hier und lassen sich wiederherstellen." /></div>`
      : !l.length ? html`<div class="karte"><${Leer} icon="trash-2" titel="Keine Belege dieser Art im Papierkorb" /></div>`
      : html`<div class="karte"><ul class="liste korb-liste">${l.map(({ typ, b }) => { const i = typ === 'RE' ? G.reInfo(c, b) : G.angInfo(c, b); return html`<li class="listzeile korb-zeile" key=${typ + b.id}>
        <a class="korb-ziel" href=${'#/' + (typ === 'RE' ? 'rechnungen/' : 'angebote/') + b.id}>
          <span class=${'icon-box korb-art ' + (typ === 'RE' ? 're' : 'ang')}><${Icon} n=${typ === 'RE' ? 'receipt-euro' : 'file-pen-line'} /></span>
          <span class="grow" style="min-width:0"><span class="titel truncate" style="display:block">${kundeName(c, b)}</span>
            <span class="unter truncate num" style="display:block"><span class=${'korb-typ ' + (typ === 'RE' ? 're' : 'ang')}>${artName(typ, b)}</span> ${b.nr || 'Entwurf'} · gelöscht ${datum(b.entfernt.slice(0, 10))}</span></span>
          <span class="wert"><span class="num medium">${typ === 'RE' ? euro(i.gesamt) : i.hauptText}</span></span></a>
        <span class="korb-aktionen">
          <button class="btn sm" onClick=${() => wiederherstellen(typ, b)}><${Icon} n="archive-restore" cls="klein" /><span>Wiederherstellen</span></button>
          <button class="btn sm danger-leise" aria-label=${'Endgültig löschen: ' + belegName(typ, b)} onClick=${() => endgueltigFragen(typ, b)}><${Icon} n="trash-2" cls="klein" /><span>Endgültig löschen</span></button></span></li>`; })}</ul></div>`}
  </div>`;
}
