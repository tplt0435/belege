// Verträge (wiederkehrende Reinigungsaufträge): fällige Zeiträume → Rechnungsentwürfe
import { html, Icon, useState, useEffect, useRef, geheZu, euro, datum, abfrage } from '../kern.js';
import { Badge, StatusBadge, Leer, Menue, Karte, Hinweis, SeitenKopf, Segment, FilterLeiste, Text, Bereich, Auswahl, Zahl, Schalter, toast, fehlerToast, bestaetigen, useAutoSpeichern } from '../ui.js';
import { useDaten, ctx } from '../zustand.js';
import * as G from '../geschaeft.js';
import * as A from '../aktionen.js';
import { Positionen } from './beleg.js';
import { neu } from '../neu.js';

const L = globalThis.Logik;
const vStatus = (v, heute) => v.aktiv === false || (v.ende && v.ende < heute) ? 'Beendet' : 'Aktiv';

export function VertraegeListe() {
  const { c } = useDaten();
  const heute = L.heute();
  const [filter, setFilter] = useState('Aktiv');
  const [laeuft, setLaeuft] = useState(false);
  const vk = G.vertragsKandidaten(c, heute);
  const zeilen = c.vertraege.filter(v => filter === 'alle' || vStatus(v, heute) === filter)
    .sort((a, b) => String((G.kundeVon(c, a.kundeId) || {}).name || '').localeCompare(String((G.kundeVon(c, b.kundeId) || {}).name || ''), 'de'));
  const alleAbrechnen = async () => {
    setLaeuft(true);
    try { const l = await A.vertragsEntwuerfe(vk); toast(l.length + ' Rechnungsentwürfe angelegt'); geheZu('rechnungen'); } catch (e) { fehlerToast(e); } finally { setLaeuft(false); }
  };
  return html`<div class="seite">
    <${SeitenKopf} titel="Verträge" untertitel="Wiederkehrende Reinigungsaufträge – fällige Abrechnungen werden automatisch vorgeschlagen">
      <button class="btn primary" onClick=${() => neu('vertrag')}><${Icon} n="plus" />Neuer Vertrag</button>
    <//>
    ${vk.length > 0 && html`<div style="margin-bottom:var(--s-4)"><${Hinweis} ton="info" icon="calendar-clock"><b>${vk.length} Abrechnung${vk.length > 1 ? 'en' : ''} fällig:</b> ${vk.map(x => `${(G.kundeVon(c, x.v.kundeId) || {}).name} (${datum(x.p.von)} – ${datum(x.p.bis)})`).slice(0, 4).join(', ')}${vk.length > 4 ? ' …' : ''}
      <div style="margin-top:8px"><button class="btn sm primary" disabled=${laeuft} onClick=${alleAbrechnen}>Rechnungsentwürfe anlegen</button></div><//></div>`}
    <${FilterLeiste} label="Verträge filtern" wert=${filter} onChange=${setFilter} werte=${[['Aktiv', 'Aktiv'], ['Beendet', 'Beendet'], ['alle', 'Alle']].map(([f, t]) => [f, t, c.vertraege.filter(v => f === 'alle' || vStatus(v, heute) === f).length])} />
    <div class="karte">${!zeilen.length ? html`<${Leer} icon="repeat" titel=${c.vertraege.length ? 'Keine Verträge in dieser Ansicht' : 'Noch keine Verträge'} text="Ein Vertrag beschreibt eine regelmäßige Reinigung mit festem Preis. Die App schlägt dann jeden Monat (bzw. jedes Quartal …) die Rechnung vor." aktion=${!c.vertraege.length && html`<button class="btn primary" onClick=${() => neu('vertrag')}><${Icon} n="plus" />Neuer Vertrag</button>`} />` : html`
      <div class="tabelle-wrap nur-desktop"><table class="tabelle"><thead><tr><th>Vertrag</th><th>Kunde / Objekt</th><th class="spalte-neben">Rhythmus</th><th class="rechts">Monatswert</th><th>Nächste Abrechnung</th><th>Status</th></tr></thead>
        <tbody>${zeilen.map(v => { const k = G.kundeVon(c, v.kundeId); const na = G.naechsteAbrechnung(c, v, heute); return html`<tr class="klickbar" key=${v.id} onClick=${() => geheZu('vertraege/' + v.id)}>
          <td><div class="primaer">${v.nr}</div><div class="sekundaer truncate">${v.bezeichnung}</div></td>
          <td class="spalte-text"><div class="primaer truncate">${k ? k.name : html`<span class="muted">Kein Kunde</span>`}</div><div class="sekundaer truncate">${v.objekt}</div></td>
          <td class="muted spalte-neben">${G.rhythmusText(v.rhythmus)}${v.abrechnung === 'voraus' ? ' · im Voraus' : ''}</td><td class="rechts num">${euro(G.vertragMonatswert(v))}</td>
          <td class="muted num">${vStatus(v, heute) === 'Aktiv' && na ? datum(na.datum) : '–'}</td><td><${StatusBadge} s=${vStatus(v, heute)} /></td></tr>`; })}</tbody></table></div>
      <div class="liste nur-mobil">${zeilen.map(v => { const k = G.kundeVon(c, v.kundeId); return html`<a class="listzeile" key=${v.id} href=${'#/vertraege/' + v.id}>
        <span class="icon-box"><${Icon} n="repeat" /></span><div class="grow"><div class="titel truncate">${k ? k.name : 'Kein Kunde'}</div><div class="unter truncate">${v.nr} · ${G.rhythmusText(v.rhythmus)}${v.objekt ? ' · ' + v.objekt : ''}</div></div>
        <div class="wert"><span class="num medium">${euro(G.vertragMonatswert(v))}</span><span class="micro muted">/ Monat</span></div></a>`; })}</div>`}
    </div>
  </div>`;
}

// Erst anzeigen, wenn der Datensatz geladen ist (z. B. direkt nach „Neu“) – sonst würde der Editor ohne Daten starten
export function VertragSeite({ id }) {
  const { c } = useDaten();
  if (!c.vertraege.some(x => x.id === id)) return html`<div class="seite"><${Leer} icon="repeat" titel="Vertrag nicht gefunden" aktion=${html`<a class="btn" href="#/vertraege">Zu den Verträgen</a>`} /></div>`;
  return html`<${VertragSeiteInhalt} id=${id} />`;
}
function VertragSeiteInhalt({ id }) {
  const { c } = useDaten();
  const gespeichert = c.vertraege.find(x => x.id === id);
  const [v, setV] = useState(() => G.klon(gespeichert));
  const vRef = useRef(v); vRef.current = v;
  const auto = useAutoSpeichern(v, { speichern: x => A.vertragSpeichern(x) });
  useEffect(() => {
    const ohne = x => JSON.stringify({ ...x, geaendert: 0, erstellt: 0 });
    if (gespeichert && !auto.offen() && ohne(gespeichert) !== ohne(vRef.current)) { const n = G.klon(gespeichert); auto.uebernehmen(n); setV(n); }
  }, [gespeichert && gespeichert.geaendert]);
  if (!gespeichert || !v) return html`<div class="seite"><${Leer} icon="repeat" titel="Vertrag nicht gefunden" aktion=${html`<a class="btn" href="#/vertraege">Zu den Verträgen</a>`} /></div>`;
  const heute = L.heute();
  const setze = t => setV(a => ({ ...a, ...(typeof t === 'function' ? t(a) : t) }));
  const k = G.kundeVon(c, v.kundeId);
  const objekte = G.kundenObjekte(k);
  const kandidaten = G.vertragsKandidaten({ ...c, vertraege: [v] }, heute);
  const na = G.naechsteAbrechnung(c, v, heute);
  const rechnungen = c.rechnungen.filter(r => r.vertragId === v.id).sort((a, b) => String(b.von || b.datum).localeCompare(String(a.von || a.datum)));
  const summe = G.aktivePos(v).reduce((s, p) => s + L.posBetrag(p), 0);
  const posSetzen = (i, t) => setze(a => ({ positionen: a.positionen.map((p, j) => j === i ? { ...p, ...t } : p) }));
  const leistungWaehlen = (i, lid) => { const l = G.leistungVon(c, lid); if (!l) return posSetzen(i, { leistungId: '' }); const kp = L.kundenPreis(k, l); posSetzen(i, { leistungId: l.id, text: l.text, einheit: l.einheit || '', preis: kp.preis, menge: v.positionen[i].menge || 1 }); };
  const abrechnen = async () => {
    if (!await auto.jetzt()) return;
    try { const l = await A.vertragsEntwuerfe(G.vertragsKandidaten({ ...ctx(), vertraege: [vRef.current] }, heute)); toast(l.length + ' Rechnungsentw' + (l.length === 1 ? 'urf' : 'ürfe') + ' angelegt'); if (l.length === 1) geheZu('rechnungen/' + l[0].id); }
    catch (e) { fehlerToast(e); }
  };
  const loeschen = async () => {
    if (!await bestaetigen('Vertrag löschen?', 'Der Vertrag wird entfernt. Bereits erstellte Rechnungen bleiben unverändert.', { ok: 'Löschen', gefahr: true })) return;
    try { await A.vertragLoeschen(gespeichert); geheZu('vertraege', true); toast('Vertrag gelöscht'); } catch (e) { fehlerToast(e); }
  };
  const status = vStatus(v, heute);
  return html`<div class="seite">
    <div class="detail-kopf">
      <span class="icon-box gross"><${Icon} n="repeat" /></span>
      <div class="grow">
        <div class="row wrap"><h1 class="detail-titel">${v.bezeichnung || 'Vertrag'}</h1><${StatusBadge} s=${status} /></div>
        <div class="small muted">${v.nr}${k ? html` · <a href=${'#/kunden/' + k.id}>${k.name}</a>` : ''} · ${G.rhythmusText(v.rhythmus)} · ${euro(G.vertragMonatswert(v))} / Monat</div>
      </div>
      <div class="aktionen row">
        ${kandidaten.length > 0 && html`<button class="btn primary" onClick=${abrechnen}><${Icon} n="receipt-euro" />${kandidaten.length} Abrechnung${kandidaten.length > 1 ? 'en' : ''} anlegen</button>`}
        <${Menue} knopf=${({ umschalten }) => html`<button class="btn icon-only" aria-label="Weitere Aktionen" onClick=${umschalten}><${Icon} n="ellipsis" /></button>`}>
          ${status === 'Aktiv' ? html`<button onClick=${() => setze({ ende: v.ende || L.monatsende(heute), aktiv: true })}><${Icon} n="calendar-range" />Vertrag zum Monatsende beenden</button>` : html`<button onClick=${() => setze({ aktiv: true, ende: '' })}><${Icon} n="rotate-ccw" />Wieder aktivieren</button>`}
          <hr /><button class="danger" onClick=${loeschen}><${Icon} n="trash-2" />Vertrag löschen</button>
        <//>
      </div>
    </div>
    <div class="editor-raster">
      <div class="stack">
        <${Karte} titel="Kunde & Objekt">
          <div class="raster-2">
            <${Auswahl} label="Kunde" wert=${v.kundeId} leer="Kunde wählen …" optionen=${c.kunden.filter(x => x.aktiv !== false || x.id === v.kundeId).map(x => [x.id, x.name])}
              setze=${kid => { const ob = G.kundenObjekte(G.kundeVon(c, kid)); setze({ kundeId: kid, objektId: ob.length === 1 ? ob[0].id : '', objekt: ob.length === 1 ? ob[0].text : '' }); }} />
            <${Auswahl} label="Objekt" wert=${v.objektId} leer=${objekte.length ? 'Objekt wählen …' : 'ohne Objekt'} optionen=${objekte.map(o => [o.id, o.text])}
              setze=${oid => { const o = objekte.find(x => x.id === oid); setze({ objektId: oid, objekt: o ? o.text : '' }); }} />
          </div>
          <div class="stack" style="margin-top:var(--s-4)">
            <${Text} label="Bezeichnung" wert=${v.bezeichnung} setze=${x => setze({ bezeichnung: x })} platzhalter="z. B. Unterhaltsreinigung Büro" />
            <${Text} label="Leistungsplan (intern)" wert=${v.leistungsplan} setze=${x => setze({ leistungsplan: x })} platzhalter="z. B. Mo/Mi/Fr ab 18 Uhr" />
          </div>
        <//>
        <${Karte} titel="Abrechnung">
          <div class="raster-2">
            <${Auswahl} label="Rhythmus" wert=${v.rhythmus} setze=${x => setze({ rhythmus: x })} optionen=${G.RHYTHMEN.map(r => [r[0], r[1]])} />
            <${Auswahl} label="Abrechnung" wert=${v.abrechnung} setze=${x => setze({ abrechnung: x })} optionen=${[['nachtraeglich', 'nachträglich (nach Ablauf des Zeitraums)'], ['voraus', 'im Voraus (zu Beginn des Zeitraums)']]} />
            <${Text} label="Vertragsbeginn" typ="date" wert=${v.beginn} setze=${x => setze({ beginn: x })} />
            <${Text} label="Vertragsende (optional)" typ="date" wert=${v.ende} setze=${x => setze({ ende: x })} />
            <${Text} label="Abgerechnet bis" typ="date" wert=${v.abgerechnetBis} setze=${x => setze({ abgerechnetBis: x })} hilfe="Zeiträume bis zu diesem Datum gelten als bereits abgerechnet (z. B. vor Einführung der App)." />
            <${Zahl} label="Zahlungsziel (Tage, optional)" stellen=${0} wert=${v.zielEingabe} setze=${x => setze({ zielEingabe: x })} platzhalter=${String((k && k.ziel) || c.einst.zahlungsziel)} />
          </div>
          <div style="margin-top:var(--s-4)"><${Bereich} label="Hinweis auf jeder Rechnung (optional)" zeilen=${2} wert=${v.hinweis} setze=${x => setze({ hinweis: x })} /></div>
        <//>
        <${Positionen} typ="RE" b=${{ ...v, datum: na ? na.p.von : heute, von: na ? na.p.von : v.beginn }} k=${k} c=${c} setze=${setze} posSetzen=${posSetzen} leistungWaehlen=${leistungWaehlen} summe=${{ gesamt: summe }} />
        <p class="micro muted">Tipp: [Monatsname] im Text wird auf der Rechnung zum Leistungsmonat, z. B. „Unterhaltsreinigung ([Monatsname])“. Die Beträge gelten je Abrechnungszeitraum (${G.rhythmusText(v.rhythmus)}).</p>
      </div>
      <div class="stack editor-seite">
        <${Karte} titel="Übersicht"><dl class="daten">
          <dt>Betrag je Zeitraum</dt><dd class="num medium">${euro(summe)}</dd><dt>Monatswert</dt><dd class="num">${euro(G.vertragMonatswert(v))}</dd>
          <dt>Nächste Abrechnung</dt><dd>${status === 'Aktiv' && na ? datum(na.datum) : '–'}</dd>${na && html`<dt>Zeitraum</dt><dd>${datum(na.p.von)} – ${datum(na.p.bis)}</dd>`}
        </dl>${!v.kundeId && html`<div style="margin-top:var(--s-3)"><${Hinweis} ton="warn">Ohne Kunde werden keine Abrechnungen vorgeschlagen.<//></div>`}<//>
        <${Karte} titel="Abrechnungen" untertitel=${rechnungen.length + ' Rechnung' + (rechnungen.length === 1 ? '' : 'en')}>
          ${rechnungen.length ? html`<ul class="zahlungen">${rechnungen.slice(0, 24).map(r => { const i = G.reInfo(c, r); return html`<li key=${r.id}><a class="grow" href=${'#/rechnungen/' + r.id}><div class="medium">${r.nr || 'Entwurf'}</div><div class="micro muted">${r.von ? datum(r.von) + ' – ' + datum(r.bis) : datum(r.datum)}</div></a><span class="num small">${euro(i.gesamt)}</span><${StatusBadge} s=${i.status} /></li>`; })}</ul>` : html`<p class="small muted">Noch keine Rechnungen zu diesem Vertrag.</p>`}
        <//>
        <${Karte} titel="Notiz"><textarea class="eingabe" rows="3" value=${v.notiz || ''} onInput=${e => setze({ notiz: e.target.value })} placeholder="Intern"></textarea><//>
      </div>
    </div>
  </div>`;
}
