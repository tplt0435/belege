// Objekte (Leistungsorte) aller Kunden
import { html, Icon, useState, geheZu, euro, datum } from '../kern.js';
import { Leer, Karte, Hinweis, SeitenKopf, StatusBadge, Auswahl, toast, fehlerToast, dialog, bestaetigen } from '../ui.js';
import { useDaten, ctx } from '../zustand.js';
import * as G from '../geschaeft.js';
import * as A from '../aktionen.js';
import { objektDialog } from './kunden.js';
import { BelegListe, sortiereBelege } from './teile.js';

const L = globalThis.Logik;

async function objektHinzufuegen(c) {
  const kunden = c.kunden.filter(k => k.aktiv !== false);
  if (!kunden.length) { toast('Bitte zuerst einen Kunden anlegen.', { icon: 'info' }); return; }
  const w = await dialog({ titel: 'Objekt hinzufügen', untertitel: 'Zu welchem Kunden gehört das Objekt?', start: { kid: kunden.length === 1 ? kunden[0].id : '' },
    inhalt: (w2, s) => html`<${Auswahl} label="Kunde" wert=${w2.kid} setze=${x => s({ kid: x })} leer="Kunde wählen …" optionen=${kunden.map(k => [k.id, k.name])} />`,
    knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Weiter', wert: 'werte', art: 'primary', pruefe: x => !!x.kid }] });
  if (!w) return;
  const o = await objektDialog(A.neuesObjekt());
  if (!o) return;
  const k = ctx().kunden.find(x => x.id === w.kid);
  try { await A.kundeSpeichern({ ...k, objekte: [...(k.objekte || []), o] }); toast('Objekt angelegt'); geheZu('objekte/' + o.id); } catch (e) { fehlerToast(e); }
}

export function ObjekteListe() {
  const { c } = useDaten();
  const [q, setQ] = useState('');
  const n = q.trim().toLowerCase();
  const alle = G.alleObjekte(c).filter(o => o.kunde.aktiv !== false || n);
  const zeilen = alle.filter(o => !n || [o.text, o.kunde.name, o.zugang, o.hinweis].join(' ').toLowerCase().includes(n));
  const vertragVon = o => c.vertraege.filter(v => v.aktiv !== false && v.objektId === o.id);
  return html`<div class="seite">
    <${SeitenKopf} titel="Objekte" untertitel=${`${zeilen.length} Leistungsorte von ${new Set(zeilen.map(o => o.kunde.id)).size} Kunden`}>
      <button class="btn primary" onClick=${() => objektHinzufuegen(c)}><${Icon} n="plus" />Objekt hinzufügen</button>
    <//>
    <div class="werkzeugleiste"><div class="suchfeld grow"><${Icon} n="search" cls="klein" /><input class="eingabe" type="search" placeholder="Objekt, Anschrift oder Kunde …" value=${q} onInput=${e => setQ(e.target.value)} aria-label="Objekte durchsuchen" /></div></div>
    <div class="karte">${!zeilen.length ? html`<${Leer} icon="building-2" titel="Keine Objekte" text="Objekte sind die Leistungsorte eines Kunden (z. B. Büro, Treppenhaus). Sie erscheinen auf Angeboten und Rechnungen." />` : html`
      <div class="tabelle-wrap nur-desktop"><table class="tabelle"><thead><tr><th>Objekt</th><th>Kunde</th><th class="rechts">Fläche</th><th>Vertrag</th></tr></thead>
        <tbody>${zeilen.map(o => { const v = vertragVon(o); return html`<tr class="klickbar" key=${o.id} onClick=${() => geheZu('objekte/' + o.id)}>
          <td><div class="row gap-3"><span class="icon-box"><${Icon} n="building-2" /></span><div class="truncate"><div class="primaer truncate">${o.bezeichnung || o.strasse}</div><div class="sekundaer truncate">${[o.strasse, [o.plz, o.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</div></div></div></td>
          <td class="muted">${o.kunde.name}</td><td class="rechts num muted">${o.flaeche ? L.zahl(o.flaeche, 0) + ' m²' : '–'}</td>
          <td class="muted">${v.length ? v.map(x => x.nr + ' · ' + euro(G.vertragMonatswert(x)) + '/Mon.').join(', ') : '–'}</td></tr>`; })}</tbody></table></div>
      <div class="liste nur-mobil">${zeilen.map(o => html`<a class="listzeile" key=${o.id} href=${'#/objekte/' + o.id}><span class="icon-box"><${Icon} n="building-2" /></span>
        <div class="grow"><div class="titel truncate">${o.bezeichnung || o.strasse}</div><div class="unter truncate">${o.kunde.name}${o.ort ? ' · ' + o.ort : ''}</div></div><${Icon} n="chevron-right" cls="klein subtle" /></a>`)}</div>`}
    </div>
  </div>`;
}

export function ObjektSeite({ id }) {
  const { c } = useDaten();
  const o = G.objektVon(c, id);
  if (!o) return html`<div class="seite"><${Leer} icon="building-2" titel="Objekt nicht gefunden" aktion=${html`<a class="btn" href="#/objekte">Zu den Objekten</a>`} /></div>`;
  const k = o.kunde;
  const rechnungen = sortiereBelege(c.rechnungenAktiv.filter(b => G.gehoertZuObjekt(b, o)));
  const angebote = sortiereBelege(c.angebote.filter(b => G.gehoertZuObjekt(b, o)));
  const vertraege = c.vertraege.filter(v => v.objektId === o.id);
  const bearbeiten = async () => {
    const roh = (k.objekte || []).find(x => x.id === id);
    const n = await objektDialog(roh);
    if (!n) return;
    try { await A.kundeSpeichern({ ...k, objekte: k.objekte.map(x => x.id === id ? n : x) }); toast('Objekt gespeichert'); } catch (e) { fehlerToast(e); }
  };
  const neuerBeleg = async typ => { const b = G.neuerBeleg(typ); Object.assign(b, { kundeId: k.id, objektId: o.id, objekt: o.text }); await A.neuerEntwurf(typ, b); geheZu((typ === 'RE' ? 'rechnungen/' : 'angebote/') + b.id); };
  const umsatz = rechnungen.filter(r => r.nr && r.art !== 'storno' && !r.storniertDurch).reduce((s, r) => s + G.reInfo(c, r).gesamt, 0);
  return html`<div class="seite">
    <div class="detail-kopf">
      <span class="icon-box gross"><${Icon} n="building-2" /></span>
      <div class="grow"><h1 class="detail-titel">${o.bezeichnung || o.strasse}</h1><div class="small muted"><a href=${'#/kunden/' + k.id}>${k.name}</a> · ${[o.strasse, [o.plz, o.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</div></div>
      <div class="aktionen row">
        <button class="btn" onClick=${bearbeiten}><${Icon} n="pencil" /><span class="nur-desktop">Bearbeiten</span></button>
        <button class="btn primary" onClick=${() => neuerBeleg('RE')}><${Icon} n="plus" />Rechnung</button>
      </div>
    </div>
    <div class="detail-raster">
      <div class="stack">
        <${Karte} titel="Rechnungen" eng><${BelegListe} typ="RE" kompakt zeilen=${rechnungen} c=${c} leer=${html`<p class="small muted" style="padding:var(--s-4)">Noch keine Rechnungen für dieses Objekt.</p>`} /><//>
        ${angebote.length > 0 && html`<${Karte} titel="Angebote" eng><${BelegListe} typ="ANG" kompakt zeilen=${angebote} c=${c} /><//>`}
      </div>
      <div class="stack">
        <${Karte} titel="Objektdaten"><dl class="daten">
          <dt>Kunde</dt><dd><a href=${'#/kunden/' + k.id}>${k.name}</a></dd>
          <dt>Fläche</dt><dd>${o.flaeche ? L.zahl(o.flaeche, Number(o.flaeche) % 1 ? 2 : 0) + ' m²' : '–'}</dd>
          <dt>Zugang</dt><dd>${o.zugang || '–'}</dd><dt>Umsatz gesamt</dt><dd class="num">${euro(umsatz)}</dd></dl>
          ${o.hinweis && html`<p class="small muted" style="margin-top:var(--s-3)">${o.hinweis}</p>`}<//>
        <${Karte} titel="Verträge" aktionen=${html`<button class="btn sm soft" onClick=${async () => { const v = G.neuerVertrag(c); Object.assign(v, { kundeId: k.id, objektId: o.id, objekt: o.text }); await A.vertragSpeichern(v); geheZu('vertraege/' + v.id); }}><${Icon} n="plus" cls="klein" />Vertrag</button>`}>
          ${vertraege.length ? html`<ul class="zahlungen">${vertraege.map(v => html`<li key=${v.id}><a class="grow" href=${'#/vertraege/' + v.id}><div class="medium">${v.bezeichnung}</div><div class="micro muted">${v.nr} · ${G.rhythmusText(v.rhythmus)}</div></a><span class="num small">${euro(G.vertragMonatswert(v))} / Mon.</span></li>`)}</ul>` : html`<p class="small muted">Kein Vertrag.</p>`}<//>
      </div>
    </div>
  </div>`;
}
