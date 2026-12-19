// Papierkorb (v3.2): ein Ort für Rechnungen (Storno-Paare) und Angebote – wiederherstellen, einzeln löschen, leeren.
// Endgültig gelöscht wird nur, was keiner Aufbewahrungspflicht (mehr) unterliegt; alles andere bleibt geschützt liegen.
import { html, Icon, useState, geheZu, euro, datum } from '../kern.js';
import { Badge, Leer, Hinweis, SeitenKopf, FilterLeiste, toast, fehlerToast, bestaetigen, dialog } from '../ui.js';
import { useDaten, ctx } from '../zustand.js';
import * as G from '../geschaeft.js';
import * as A from '../aktionen.js';

const kundeName = (c, b) => (b.kunde || {}).name || ((c.kunden || []).find(k => k.id === b.kundeId) || {}).name || 'Kein Kunde';
const belegName = (typ, b) => typ === 'RE' ? (b.art === 'storno' ? 'Stornorechnung ' : 'Rechnung ') + b.nr : (b.nr ? 'Angebot ' + b.nr : 'Angebotsentwurf');
const bisText = b => datum(A.aufbewahrtBis(b));
export const papierkorbAnzahl = c => (c.rechnungenEntfernt || []).length + (c.angeboteEntfernt || []).length;

/* ---------- Rechnung (Storno-Paar) in den Papierkorb ---------- */
export async function rechnungEntfernenFragen(r) {
  const c = ctx();
  const grund = A.rechnungEntfernbar(c, r);
  if (grund) { toast(grund, { ton: 'fehler' }); return false; }
  const p = A.stornoPartner(c, r);
  const pOffen = p && !A.imPapierkorb(p);
  const w = await dialog({
    titel: belegName('RE', r) + ' in den Papierkorb?',
    start: { partner: true },
    inhalt: (w, setze) => html`<div class="stack eng">
      <p>Der Beleg verschwindet aus der Rechnungsliste – auf allen Geräten. Er wird <b>nicht gelöscht</b>: Inhalt, Nummer, Storno-Vermerk und Original-PDF bleiben unverändert erhalten.</p>
      ${pOffen && html`<label class="auswahl-zeile"><input type="checkbox" checked=${w.partner} onChange=${e => setze({ partner: e.target.checked })} />
        <span class="grow"><span class="medium">${p.art === 'storno' ? 'Zugehörige Stornorechnung ' : 'Stornierte Rechnung '}${p.nr} ebenfalls verschieben</span><span class="small muted" style="display:block">Rechnung und Storno gehören zusammen und bleiben so gemeinsam nachvollziehbar.</span></span></label>`}
      <p class="small muted">Aufbewahrungspflichtig bis ${bisText(r)} – bis dahin lässt sich der Beleg im Papierkorb jederzeit wiederherstellen, aber nicht endgültig löschen.</p></div>`,
    knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'In den Papierkorb', wert: 'werte', art: 'gefahr' }],
  });
  if (!w) return false;
  try {
    const ids = await A.rechnungEntfernen(r.id, { mitPartner: pOffen && w.partner });
    toast(ids.length > 1 ? 'Rechnung und Storno im Papierkorb' : belegName('RE', r) + ' im Papierkorb', { icon: 'trash-2', dauer: 8000,
      aktion: { text: 'Rückgängig', f: () => Promise.all(ids.map(i => A.rechnungWiederherstellen(i))).then(() => toast('Wiederhergestellt')).catch(fehlerToast) } });
    return true;
  } catch (e) { fehlerToast(e); return false; }
}

export function wiederherstellen(typ, b) {
  const f = typ === 'RE' ? A.rechnungWiederherstellen(b.id, { mitPartner: true }) : A.angebotWiederherstellen(b.id);
  return f.then(x => toast(Array.isArray(x) && x.length > 1 ? 'Rechnung und Storno wiederhergestellt' : belegName(typ, b) + ' wiederhergestellt', { icon: 'archive-restore' })).catch(fehlerToast);
}
export async function endgueltigFragen(typ, b) {
  if (!A.endgueltigLoeschbar(b)) { toast('Aufbewahrungspflichtig bis ' + bisText(b) + ' – noch nicht endgültig löschbar.', { ton: 'fehler' }); return false; }
  const ok = await bestaetigen(belegName(typ, b) + ' endgültig löschen?', html`<div class="stack eng"><p>${belegName(typ, b)}${b.nr ? '' : ` für ${kundeName(ctx(), b)}`} wird auf allen Geräten endgültig gelöscht.</p>
    <${Hinweis} ton="fehler" icon="triangle-alert"><b>Das lässt sich nicht rückgängig machen.</b> Auch ein älteres Backup holt den Beleg nicht zurück.<//></div>`, { ok: 'Endgültig löschen', gefahr: true });
  if (!ok) return false;
  try { await A.endgueltigLoeschen(typ, b.id); toast('Endgültig gelöscht', { icon: 'trash-2' }); return true; } catch (e) { fehlerToast(e); return false; }
}

/* ---------- Hinweis oben in der Detailansicht eines Belegs im Papierkorb ---------- */
export function PapierkorbBanner({ typ, b, zurueck }) {
  const loeschbar = A.endgueltigLoeschbar(b);
  return html`<div class="papierkorb-banner"><${Hinweis} ton="warn" icon="trash-2"><b>Im Papierkorb</b> seit ${datum(b.entfernt.slice(0, 10))}${b.entferntGeraet ? ' (Gerät: ' + b.entferntGeraet + ')' : ''}${b.entferntStatus ? ' · Status damals: ' + b.entferntStatus : ''}. Der Beleg erscheint in keiner Liste, bleibt aber vollständig erhalten.
    ${!loeschbar && b.nr && html`<div class="small" style="margin-top:4px"><${Icon} n="lock" cls="klein" /> Aufbewahrungspflichtig bis ${bisText(b)}.</div>`}
    <div class="row wrap" style="margin-top:10px"><button class="btn sm" onClick=${() => wiederherstellen(typ, b)}><${Icon} n="archive-restore" cls="klein" />Wiederherstellen</button>
    ${loeschbar && html`<button class="btn sm danger" onClick=${async () => { if (await endgueltigFragen(typ, b)) geheZu(zurueck || 'papierkorb', true); }}><${Icon} n="trash-2" cls="klein" />Endgültig löschen</button>`}</div><//></div>`;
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
  const loeschbar = alle.filter(x => A.endgueltigLoeschbar(x.b));
  const geschuetzt = alle.length - loeschbar.length;

  const leeren = async () => {
    const nRe = loeschbar.filter(x => x.typ === 'RE').length, nAng = loeschbar.length - nRe;
    const teile = [nAng && `${nAng} ${nAng === 1 ? 'Angebot' : 'Angebote'}`, nRe && `${nRe} ${nRe === 1 ? 'Rechnung' : 'Rechnungen'}`].filter(Boolean).join(' und ');
    const ok = await bestaetigen('Papierkorb leeren?', html`<div class="stack eng">
      <p><b>${loeschbar.length} ${loeschbar.length === 1 ? 'Beleg wird' : 'Belege werden'} endgültig gelöscht</b> (${teile}) – auf allen Geräten.</p>
      ${geschuetzt > 0 && html`<p class="small"><${Icon} n="lock" cls="klein" /> ${geschuetzt} aufbewahrungspflichtige${geschuetzt === 1 ? 'r Beleg bleibt' : ' Belege bleiben'} geschützt im Papierkorb.</p>`}
      <${Hinweis} ton="fehler" icon="triangle-alert"><b>Dieser Vorgang kann nicht rückgängig gemacht werden.</b> Auch ein älteres Backup oder ein anderes Gerät holt die Belege nicht zurück.<//></div>`,
      { ok: 'Endgültig löschen', gefahr: true, eingabe: { label: 'Zur Bestätigung LEEREN eingeben', erwartet: 'LEEREN' } });
    if (!ok) return;
    try { const e = await A.papierkorbLeeren(); toast(e.geloescht === 1 ? '1 Beleg endgültig gelöscht' : e.geloescht + ' Belege endgültig gelöscht', { icon: 'trash-2' }); } catch (e) { fehlerToast(e); }
  };

  return html`<div class="seite">
    <${SeitenKopf} titel="Papierkorb" untertitel=${alle.length ? `${alle.length} ${alle.length === 1 ? 'Beleg' : 'Belege'} · ${loeschbar.length} endgültig löschbar` : 'Leer'}>
      ${alle.length > 0 && html`<button class="btn danger" disabled=${!loeschbar.length} onClick=${leeren}><${Icon} n="trash-2" />Papierkorb leeren</button>`}
    <//>
    ${alle.length > 0 && html`<${FilterLeiste} label="Belegart" wert=${art} onChange=${setArt} werte=${[['alle', 'Alle', alle.length], ['RE', 'Rechnungen', alle.filter(x => x.typ === 'RE').length], ['ANG', 'Angebote', alle.filter(x => x.typ === 'ANG').length]]} />`}
    ${!alle.length ? html`<div class="karte"><${Leer} icon="trash-2" titel="Der Papierkorb ist leer" text="Angebote und stornierte Rechnungen, die Sie in den Papierkorb verschieben, erscheinen hier und lassen sich wiederherstellen." /></div>`
      : !l.length ? html`<div class="karte"><${Leer} icon="trash-2" titel="Keine Belege dieser Art im Papierkorb" /></div>`
      : html`<div class="karte"><ul class="liste korb-liste">${l.map(({ typ, b }) => { const ok = A.endgueltigLoeschbar(b); const i = typ === 'RE' ? G.reInfo(c, b) : G.angInfo(c, b); return html`<li class="listzeile korb-zeile" key=${typ + b.id}>
        <a class="korb-ziel" href=${'#/' + (typ === 'RE' ? 'rechnungen/' : 'angebote/') + b.id}>
          <span class=${'icon-box korb-art ' + (typ === 'RE' ? 're' : 'ang')}><${Icon} n=${typ === 'RE' ? (b.art === 'storno' ? 'ban' : 'receipt-euro') : 'file-pen-line'} /></span>
          <span class="grow" style="min-width:0"><span class="titel truncate" style="display:block">${kundeName(c, b)}</span>
            <span class="unter truncate num" style="display:block">${b.nr || 'Entwurf'}${b.entferntStatus ? ' · ' + b.entferntStatus : ''} · seit ${datum(b.entfernt.slice(0, 10))}</span></span>
          <span class="wert"><span class="num medium">${typ === 'RE' ? euro(i.gesamt) : i.hauptText}</span></span></a>
        <span class="korb-aktionen">
          ${ok ? html`<${Badge} ton="neutral" ohnePunkt>löschbar<//>` : html`<span class="korb-schutz" title=${'Aufbewahrungspflichtig bis ' + bisText(b)}><${Icon} n="lock" cls="klein" />bis ${bisText(b)}</span>`}
          <button class="btn sm" onClick=${() => wiederherstellen(typ, b)}><${Icon} n="archive-restore" cls="klein" /><span>Wiederherstellen</span></button>
          ${ok && html`<button class="btn sm ghost icon-only" aria-label=${'Endgültig löschen: ' + belegName(typ, b)} title="Endgültig löschen" onClick=${() => endgueltigFragen(typ, b)}><${Icon} n="trash-2" cls="klein" /></button>`}</span></li>`; })}</ul></div>`}
    ${alle.length > 0 && html`<div class="korb-fuss"><${Icon} n="shield-check" cls="klein" /><p class="small muted">Festgeschriebene Rechnungen, Stornorechnungen und Angebote sind bis zum Ende des 8. Jahres nach dem Belegdatum aufbewahrungspflichtig (§ 147 AO, § 14b UStG). Bis dahin bleiben sie geschützt – „Papierkorb leeren“ entfernt nur Entwürfe und Belege mit abgelaufener Frist. Im Zweifel bitte mit der Steuerberatung abstimmen.</p></div>`}
  </div>`;
}
