// Angebote: Liste, Detail (Status, → Rechnung, → Vertrag), Entwurf → Editor
import { html, Icon, useState, geheZu, euro, datum } from '../kern.js';
import { Badge, StatusBadge, Leer, Menue, Karte, Hinweis, SeitenKopf, Segment, toast, fehlerToast, bestaetigen } from '../ui.js';
import { useDaten } from '../zustand.js';
import * as G from '../geschaeft.js';
import * as A from '../aktionen.js';
import { BelegEditor } from './beleg.js';
import { Papier, BelegListe, sortiereBelege, angebotEntfernenFragen } from './teile.js';
import { Notiz } from './rechnungen.js';
import { neu } from '../neu.js';

const L = globalThis.Logik;
const FILTER = [['alle', 'Alle'], ['Entwurf', 'Entwürfe'], ['Offen', 'Offen'], ['Angenommen', 'Angenommen'], ['Abgelehnt', 'Abgelehnt'], ['Abgelaufen', 'Abgelaufen']];

export function AngeboteListe() {
  const { c } = useDaten();
  const [filter, setFilter] = useState('alle');
  const [q, setQ] = useState('');
  const mit = c.angebote.map(a => ({ a, i: G.angInfo(c, a) }));
  const n = q.trim().toLowerCase();
  const passt = (x, f) => f === 'alle' || x.i.status === f || (f === 'Entwurf' && x.i.status === 'Vorgemerkt');
  const zeilen = sortiereBelege(mit.filter(x => passt(x, filter) && (!n || [x.a.nr || 'entwurf', x.i.kunde.name, x.a.objekt, x.a.betreff, ...(x.a.positionen || []).map(p => p.text)].join(' ').toLowerCase().includes(n))).map(x => x.a));
  return html`<div class="seite">
    <${SeitenKopf} titel="Angebote" untertitel=${`${c.angebote.filter(a => L.angebotStatus(a) === 'Offen').length} offen · ${c.angebote.filter(a => a.status === 'Angenommen').length} angenommen`}>
      <button class="btn primary" onClick=${() => neu('ANG')}><${Icon} n="plus" />Neues Angebot</button>
    <//>
    <div class="tabs" role="tablist" style="margin-bottom:var(--s-4)">
      ${FILTER.map(([f, t]) => html`<button role="tab" aria-selected=${filter === f} onClick=${() => setFilter(f)}>${t}<span class="zaehler">${mit.filter(x => passt(x, f)).length}</span></button>`)}
    </div>
    <div class="werkzeugleiste"><div class="suchfeld grow"><${Icon} n="search" cls="klein" /><input class="eingabe" type="search" placeholder="Nummer, Kunde, Objekt oder Leistung …" value=${q} onInput=${e => setQ(e.target.value)} aria-label="Angebote durchsuchen" /></div></div>
    <div class="karte"><${BelegListe} typ="ANG" zeilen=${zeilen} c=${c}
      leer=${html`<${Leer} icon="file-pen-line" titel=${c.angebote.length ? 'Keine Angebote in dieser Ansicht' : 'Noch keine Angebote'} aktion=${!c.angebote.length && html`<button class="btn primary" onClick=${() => neu('ANG')}><${Icon} n="plus" />Neues Angebot</button>`} />`} /></div>
    ${c.angeboteEntfernt.length > 0 && html`<${EntfernteAngebote} c=${c} />`}
  </div>`;
}

// Entfernte Angebote: zusammengeklappt unter der Liste, jederzeit wiederherstellbar
function EntfernteAngebote({ c }) {
  const [offen, setOffen] = useState(false);
  const l = sortiereBelege(c.angeboteEntfernt);
  return html`<div class="entfernt-bereich">
    <div class="mehr-anzeigen"><button class="btn sm ghost" aria-expanded=${offen} onClick=${() => setOffen(!offen)}><${Icon} n=${offen ? 'chevron-up' : 'chevron-down'} cls="klein" />Entfernte Angebote (${l.length})</button></div>
    ${offen && html`<div class="karte"><ul class="liste entfernt-liste">${l.map(a => html`<li class="listzeile" key=${a.id}>
      <a class="grow" href=${'#/angebote/' + a.id}><div class="titel truncate">${(a.kunde || {}).name || 'Kein Kunde'}</div><div class="unter num">${a.nr} · entfernt am ${datum(a.entfernt.slice(0, 10))}</div></a>
      <button class="btn sm" onClick=${() => A.angebotWiederherstellen(a.id).then(() => toast('Angebot ' + a.nr + ' wiederhergestellt')).catch(fehlerToast)}><${Icon} n="archive-restore" cls="klein" />Wiederherstellen</button></li>`)}</ul></div>`}
  </div>`;
}

export function AngebotSeite({ id }) {
  const { c } = useDaten();
  const a = c.angebote.find(x => x.id === id) || c.angeboteEntfernt.find(x => x.id === id);
  if (!a) return html`<div class="seite"><${Leer} icon="file-pen-line" titel="Angebot nicht gefunden" aktion=${html`<a class="btn" href="#/angebote">Zu den Angeboten</a>`} /></div>`;
  if (!a.nr) return html`<${BelegEditor} typ="ANG" id=${id} key=${id} />`;
  const i = G.angInfo(c, a);
  const datei = () => A.pdfDatei('ANG', a);
  const status = s => A.angebotStatusSetzen(a.id, s).then(() => toast('Status: ' + (s || 'Offen'))).catch(fehlerToast);
  const zurRechnung = async () => { try { const e = await A.neuerEntwurf('RE', G.rechnungAusAngebot(c, a)); toast('Rechnungsentwurf aus Angebot angelegt'); geheZu('rechnungen/' + e.id); } catch (e) { fehlerToast(e); } };
  const zumVertrag = async () => { try { const v = G.vertragAusAngebot(c, a); await A.vertragSpeichern(v); toast('Vertrag ' + v.nr + ' angelegt – bitte prüfen'); geheZu('vertraege/' + v.id); } catch (e) { fehlerToast(e); } };
  const kopie = async () => { try { const e = await A.neuerEntwurf('ANG', G.angebotKopie(c, a)); toast('Kopie als Entwurf angelegt'); geheZu('angebote/' + e.id); } catch (e) { fehlerToast(e); } };
  const regelmaessig = (a.positionen || []).some(p => p.intervall && p.intervall !== 'einmalig');
  const vertraege = c.vertraege.filter(v => v.angebotNr && v.angebotNr === a.nr);
  const rechnungen = c.rechnungen.filter(r => r.angebotNr && r.angebotNr === a.nr);
  const grund = A.angebotEntfernbar(c, a);
  const entfernen = async () => { if (await angebotEntfernenFragen(a)) geheZu('angebote', true); };
  return html`<div class="seite">
    ${a.entfernt && html`<div style="margin-bottom:var(--s-4)"><${Hinweis} ton="warn" icon="trash-2"><b>Entfernt am ${datum(a.entfernt.slice(0, 10))}.</b> Das Angebot erscheint nicht mehr in der Liste.
      <div style="margin-top:8px"><button class="btn sm" onClick=${() => A.angebotWiederherstellen(a.id).then(() => toast('Angebot wiederhergestellt')).catch(fehlerToast)}><${Icon} n="archive-restore" cls="klein" />Wiederherstellen</button></div><//></div>`}
    <div class="detail-kopf">
      <div class="grow">
        <div class="row wrap"><h1 class="detail-titel num">${a.nr}</h1><${StatusBadge} s=${i.status} /></div>
        <div class="small muted">${i.kunde.name}${a.objekt ? ' · ' + a.objekt : ''} · ${datum(a.datum)} · gültig bis ${datum(a.gueltigBis)}</div>
      </div>
      <div class="aktionen row">
        <button class="btn" onClick=${() => A.teilen(datei(), a.nr)}><${Icon} n="share-2" /><span class="nur-desktop">PDF</span></button>
        <button class="btn primary" onClick=${zurRechnung}><${Icon} n="receipt-euro" /><span class="nur-desktop">In Rechnung übernehmen</span><span class="nur-mobil">Rechnung</span></button>
        <${Menue} knopf=${({ umschalten }) => html`<button class="btn icon-only" aria-label="Weitere Aktionen" onClick=${umschalten}><${Icon} n="ellipsis" /></button>`}>
          <button onClick=${() => A.oeffnen(datei())}><${Icon} n="eye" />PDF ansehen / drucken</button><button onClick=${() => A.herunterladen(datei())}><${Icon} n="download" />PDF herunterladen</button>
          <button onClick=${() => A.versendetSetzen('ANG', a.id, a.versendet ? null : new Date().toISOString()).catch(fehlerToast)}><${Icon} n="send" />${a.versendet ? 'Markierung „versendet“ entfernen' : 'Als versendet markieren'}</button>
          <hr />${regelmaessig && html`<button onClick=${zumVertrag}><${Icon} n="repeat" />Vertrag daraus anlegen</button>`}<button onClick=${kopie}><${Icon} n="copy" />Als neues Angebot kopieren</button>
        <//>
      </div>
    </div>
    <div class="beleg-raster">
      <div class="stack"><${Papier} typ="ANG" b=${a} c=${c} /></div>
      <div class="stack">
        <${Karte} titel="Status">
          <${Segment} label="Status des Angebots" wert=${a.status === 'Angenommen' || a.status === 'Abgelehnt' ? a.status : ''} onChange=${status}
            werte=${[['', i.status === 'Abgelaufen' ? 'Abgelaufen' : 'Offen'], ['Angenommen', 'Angenommen'], ['Abgelehnt', 'Abgelehnt']]} />
          ${a.status === 'Angenommen' && regelmaessig && !vertraege.length && html`<div style="margin-top:var(--s-4)"><${Hinweis}>Regelmäßige Leistungen? <button class="link" onClick=${zumVertrag}>Vertrag daraus anlegen</button> – dann erscheinen die Abrechnungen automatisch.<//></div>`}
        <//>
        <${Karte} titel="Summen"><dl class="daten">${i.s.end.zeilen.map(z => html`<dt>${z[0]}</dt><dd class="num medium">${euro(z[1])}</dd>`)}</dl>
          ${i.s.end.erklaerung && html`<p class="micro muted" style="margin-top:var(--s-2)">${i.s.end.erklaerung}</p>`}<//>
        ${(vertraege.length > 0 || rechnungen.length > 0) && html`<${Karte} titel="Daraus entstanden"><div class="stack eng small">
          ${vertraege.map(v => html`<a class="kontakt-link" href=${'#/vertraege/' + v.id}><${Icon} n="repeat" cls="klein" />Vertrag ${v.nr}</a>`)}
          ${rechnungen.map(r => html`<a class="kontakt-link" href=${'#/rechnungen/' + r.id}><${Icon} n="receipt-euro" cls="klein" />${r.nr || 'Rechnungsentwurf'}</a>`)}</div><//>`}
        <${Notiz} typ="ANG" b=${a} />
      </div>
    </div>
    ${!a.entfernt && html`<div class="entwurf-loeschen">
      <button class="btn danger" disabled=${!!grund} onClick=${entfernen}><${Icon} n="trash-2" />Angebot entfernen</button>
      <span class="small muted">${grund || 'Nie versendet: kann aus der Liste entfernt und später wiederhergestellt werden.'}</span>
    </div>`}
  </div>`;
}
