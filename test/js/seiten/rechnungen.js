// Rechnungen: Liste, Detail (festgeschrieben), importierte Rechnungen, Entwurf → Editor
import { html, Icon, useState, useEffect, useStore, geheZu, euro, datum } from '../kern.js';
import { Badge, StatusBadge, Leer, Menue, Karte, Hinweis, SeitenKopf, Segment, FilterLeiste, app, toast, fehlerToast, dialog, bestaetigen, Feld, Zahl, Text } from '../ui.js';
import { useDaten, ctx } from '../zustand.js';
import * as G from '../geschaeft.js';
import * as A from '../aktionen.js';
import * as DB from '../speicher.js';
import { BelegEditor } from './beleg.js';
import { Papier, BelegListe, sortiereBelege, pdfMachen, PdfFassung } from './teile.js';
import { neu } from '../neu.js';
import { PapierkorbBanner, PapierkorbVerweis, rechnungEntfernenFragen, papierkorbAnzahl } from './papierkorb.js';

const L = globalThis.Logik;
const FILTER = [['alle', 'Alle'], ['entwurf', 'Entwürfe'], ['offen', 'Offen'], ['ueberfaellig', 'Überfällig'], ['bezahlt', 'Bezahlt'], ['storno', 'Storniert']];
function passt(i, r, f) {
  if (f === 'alle') return true;
  if (f === 'entwurf') return !r.nr;
  if (f === 'offen') return i.offen > 0;
  if (f === 'ueberfaellig') return i.status === 'Überfällig';
  if (f === 'bezahlt') return i.status === 'Bezahlt';
  if (f === 'storno') return i.status === 'Storno' || i.status === 'Storniert';
  return true;
}

export function RechnungenListe() {
  const { c } = useDaten();
  const { rechnungFilter } = useStore(app);
  const [filter, setFilter] = useState(rechnungFilter || 'alle');
  const [q, setQ] = useState('');
  const [jahr, setJahr] = useState('alle');
  useEffect(() => { if (rechnungFilter) { setFilter(rechnungFilter); app.set({ rechnungFilter: null }); } }, [rechnungFilter]);
  const mitInfo = c.rechnungenAktiv.map(r => ({ r, i: G.reInfo(c, r) }));
  const jahre = [...new Set(c.rechnungenAktiv.map(r => String(r.datum || '').slice(0, 4)).filter(Boolean))].sort().reverse();
  const n = q.trim().toLowerCase();
  const gefiltert = mitInfo.filter(({ r, i }) => passt(i, r, filter) && (jahr === 'alle' || String(r.datum).startsWith(jahr))
    && (!n || [r.nr || 'entwurf', i.kunde.name, i.kunde.nr, r.objekt, ...(r.positionen || []).map(p => p.text), L.zahl(i.gesamt, 2)].join(' ').toLowerCase().includes(n)));
  const zeilen = sortiereBelege(gefiltert.map(x => x.r));
  const sumOffen = gefiltert.reduce((s, x) => s + x.i.offen, 0);
  const zahl = f => mitInfo.filter(({ r, i }) => passt(i, r, f)).length;
  return html`<div class="seite">
    <${SeitenKopf} titel="Rechnungen" untertitel=${html`${zeilen.length} Belege${sumOffen > 0 ? html` · <span class="num">${euro(sumOffen)}</span> offen` : ''}`}>
      <${Menue} knopf=${({ umschalten }) => html`<button class="btn" onClick=${umschalten}><${Icon} n="upload" /><span class="nur-desktop">Importieren</span><${Icon} n="chevron-down" cls="klein" /></button>`}>
        <button onClick=${() => geheZu('rechnungen/import')}><${Icon} n="file-down" />Bestehende PDF-Rechnungen importieren</button>
        <button onClick=${() => geheZu('rechnungen/scan')}><${Icon} n="scan-line" />Papierrechnung scannen</button>
      <//>
      <button class="btn primary" onClick=${() => neu('RE')}><${Icon} n="plus" />Neue Rechnung</button>
    <//>
    <${FilterLeiste} label="Rechnungen filtern" wert=${filter} onChange=${setFilter} werte=${FILTER.map(([f, t]) => [f, t, zahl(f)])} />
    <div class="werkzeugleiste">
      <div class="suchfeld grow"><${Icon} n="search" cls="klein" /><input class="eingabe" type="search" placeholder="Nummer, Kunde, Objekt, Leistung oder Betrag …" value=${q} onInput=${e => setQ(e.target.value)} aria-label="Rechnungen durchsuchen" /></div>
      ${jahre.length > 1 && html`<select class="eingabe jahr-wahl" aria-label="Jahr" value=${jahr} onChange=${e => setJahr(e.target.value)}><option value="alle">Alle Jahre</option>${jahre.map(j => html`<option value=${j}>${j}</option>`)}</select>`}
    </div>
    <div class="karte"><${BelegListe} typ="RE" zeilen=${zeilen} c=${c}
      leer=${html`<${Leer} icon="receipt-euro" titel=${c.rechnungenAktiv.length ? 'Keine Rechnungen in dieser Ansicht' : 'Noch keine Rechnungen'} text=${c.rechnungenAktiv.length ? 'Filter oder Suche anpassen.' : 'Neue Rechnung schreiben oder bestehende PDF-Rechnungen importieren.'}
        aktion=${!c.rechnungenAktiv.length && html`<button class="btn primary" onClick=${() => neu('RE')}><${Icon} n="plus" />Neue Rechnung</button>`} />`} /></div>
    <${PapierkorbVerweis} anzahl=${papierkorbAnzahl(c)} art=${c.rechnungenEntfernt.length ? 'RE' : ''} />
  </div>`;
}

export function RechnungSeite({ id }) {
  const { c } = useDaten();
  const r = c.rechnungen.find(x => x.id === id);
  if (!r) return html`<div class="seite"><${Leer} icon="receipt-euro" titel="Rechnung nicht gefunden" text="Sie wurde gelöscht oder ist auf diesem Gerät noch nicht vorhanden." aktion=${html`<a class="btn" href="#/rechnungen">Zu den Rechnungen</a>`} /></div>`;
  if (!r.nr) return html`<${BelegEditor} typ="RE" id=${id} key=${id} />`;
  return html`<${RechnungDetail} r=${r} c=${c} />`;
}

export function zahlungDialog(r, c) {
  const i = G.reInfo(c, r);
  return dialog({
    titel: 'Zahlung erfassen', untertitel: `${r.nr} · offen ${euro(i.offen)}`,
    start: { betrag: i.offen, datum: L.heute(), art: 'Überweisung', notiz: '' },
    inhalt: (w, setze) => html`<div class="stack">
      <div class="raster-2"><${Zahl} label="Betrag" einheit="€" wert=${w.betrag} setze=${x => setze({ betrag: x })} />
        <${Text} label="Zahlungsdatum" typ="date" wert=${w.datum} setze=${x => setze({ datum: x })} /></div>
      <${Feld} label="Zahlungsart"><select class="eingabe" value=${w.art} onChange=${e => setze({ art: e.target.value })}>${['Überweisung', 'Bar', 'Lastschrift', 'EC-Karte', 'Sonstiges'].map(x => html`<option>${x}</option>`)}</select><//>
      <${Text} label="Notiz (optional)" wert=${w.notiz} setze=${x => setze({ notiz: x })} platzhalter="z. B. Verwendungszweck" />
      ${L.num(w.betrag) > i.offen + 0.005 && html`<${Hinweis} ton="warn">Der Betrag ist höher als der offene Betrag (${euro(i.offen)}).<//>`}
    </div>`,
    knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Zahlung speichern', wert: 'werte', art: 'primary', pruefe: w => L.num(w.betrag) > 0 && !!w.datum }],
  }).then(async w => {
    if (!w) return;
    try { await A.zahlungHinzufuegen(r.id, w); toast('Zahlung über ' + euro(w.betrag) + ' gespeichert'); } catch (e) { fehlerToast(e); }
  });
}

function RechnungDetail({ r, c }) {
  const i = G.reInfo(c, r);
  const storno = r.art === 'storno';
  const v = G.rechnungVoll(c, r);
  const [tab, setTab] = useState('beleg');
  const darfZurueck = G.darfZuruecknehmen(c, r);
  const pdf = was => pdfMachen('RE', r, was);
  const vertrag = r.vertragId && c.vertraege.find(x => x.id === r.vertragId);
  const stornoBeleg = r.storniertDurch && c.rechnungen.find(x => x.nr === r.storniertDurch);
  const original = storno && c.rechnungen.find(x => x.nr === r.stornoVon);

  const doStorno = async () => {
    const ok = await bestaetigen('Rechnung stornieren?', html`<p>Es wird eine <b>Stornorechnung mit eigener, neuer Nummer</b> und negativen Beträgen erstellt. Die Rechnung ${r.nr} bleibt unverändert erhalten und wird als storniert gekennzeichnet.</p><p class="small muted">Danach kann eine korrigierte Rechnung neu erstellt werden.</p>`, { ok: 'Stornorechnung erstellen', gefahr: true, eingabe: { label: 'Zur Bestätigung die Rechnungsnummer eingeben', erwartet: r.nr } });
    if (!ok) return;
    try { const s = await A.stornieren(r.id); toast('Stornorechnung ' + s.nr + ' erstellt'); if (s.id) geheZu('rechnungen/' + s.id); } catch (e) { fehlerToast(e); }
  };
  const doZurueck = async () => {
    const ok = await bestaetigen('Letzte Rechnung zurücknehmen?', html`<p>Nur für eine <b>versehentlich festgeschriebene Rechnung, die noch nicht versendet wurde</b>. ${r.nr} wird wieder zum Entwurf; die Nummer wird beim nächsten Festschreiben erneut vergeben.</p><p class="small muted">Bereits versendete Rechnungen bitte stornieren.</p>`, { ok: 'Zurücknehmen', gefahr: true, eingabe: { label: 'Zur Bestätigung die Rechnungsnummer eingeben', erwartet: r.nr } });
    if (!ok) return;
    try { await A.zuruecknehmen(r.id); toast(r.nr + ' ist wieder ein Entwurf'); } catch (e) { fehlerToast(e); }
  };
  const folge = async () => { try { const e = await A.neuerEntwurf('RE', G.folgeEntwurf(c, r)); toast('Entwurf für den Folgemonat angelegt'); geheZu('rechnungen/' + e.id); } catch (e) { fehlerToast(e); } };
  const kopie = async () => { try { const e = G.folgeEntwurf(c, r); Object.assign(e, { von: r.von, bis: r.bis, datum: L.heute() }); await A.neuerEntwurf('RE', e); toast('Kopie als Entwurf angelegt'); geheZu('rechnungen/' + e.id); } catch (e) { fehlerToast(e); } };
  const zahlungWeg = async z => {
    if (!await bestaetigen('Zahlung entfernen?', `Zahlung über ${euro(z.betrag)} vom ${datum(z.datum)} entfernen?`, { ok: 'Entfernen', gefahr: true })) return;
    try { await A.zahlungEntfernen(r.id, z.id, r.zahlungen.indexOf(z)); } catch (e) { fehlerToast(e); }
  };

  const schritte = [
    { t: 'Festgeschrieben', d: (r.festgeschrieben || '').slice(0, 10) || r.datum, icon: 'lock', ton: 'info', info: r.historisch ? 'importiert' : 'Inhalt und Nummer gesperrt' },
    ...(r.versendet ? [{ t: 'Als versendet markiert', d: r.versendet.slice(0, 10), icon: 'send', ton: 'info' }] : []),
    ...(r.zahlungen || []).map(z => ({ t: `Zahlung ${euro(z.betrag)}`, d: z.datum, icon: 'hand-coins', ton: 'ok', info: [z.art, z.notiz].filter(Boolean).join(' · ') })),
    ...(r.storniertDurch ? [{ t: 'Storniert durch ' + r.storniertDurch, d: stornoBeleg ? stornoBeleg.datum : '', icon: 'ban', ton: 'neutral' }] : []),
    ...(!storno && !r.storniertDurch && i.offen > 0 ? [{ t: i.status === 'Überfällig' ? `Überfällig seit ${Math.max(0, Math.round((Date.parse(L.heute()) - Date.parse(v.faellig)) / 864e5))} Tagen` : `Fällig am ${datum(v.faellig)}`, icon: i.status === 'Überfällig' ? 'triangle-alert' : 'clock', ton: i.status === 'Überfällig' ? 'warn' : 'offen' }] : []),
    ...(i.status === 'Bezahlt' ? [{ t: 'Vollständig bezahlt', d: (r.zahlungen || []).slice(-1)[0]?.datum, icon: 'circle-check', ton: 'ok' }] : []),
  ];

  const weg = A.imPapierkorb(r);
  const kannWeg = !weg && !A.rechnungEntfernbar(c, r);
  const entfernen = async () => { if (await rechnungEntfernenFragen(r)) geheZu('rechnungen', true); };
  return html`<div class="seite">
    ${weg && html`<${PapierkorbBanner} typ="RE" b=${r} zurueck="papierkorb" />`}
    <div class="detail-kopf">
      <div class="grow">
        <div class="row wrap"><h1 class="detail-titel num">${r.nr}</h1><${StatusBadge} s=${i.status} />${r.historisch && html`<${Badge} ton="neutral" ohnePunkt>importiert<//>`}</div>
        <div class="small muted">${i.kunde.name}${r.objekt ? ' · ' + r.objekt : ''} · ${datum(r.datum)}${storno ? html` · Storno zu ${original ? html`<a href=${'#/rechnungen/' + original.id}>${r.stornoVon}</a>` : r.stornoVon}` : ''}</div>
        ${!r.historisch && html`<${PdfFassung} b=${r} />`}
      </div>
      <div class="aktionen row">
        ${!r.historisch && html`<button class="btn" onClick=${() => pdf('teilen')}><${Icon} n="share-2" /><span class="nur-desktop">PDF</span></button>`}
        ${r.historisch && r.dateiId && html`<button class="btn" onClick=${() => originalOeffnen(r, true)}><${Icon} n="file-text" /><span class="nur-desktop">Original</span></button>`}
        ${!storno && !r.storniertDurch && i.offen > 0 && html`<button class="btn primary" onClick=${() => zahlungDialog(r, c)}><${Icon} n="hand-coins" />Zahlung</button>`}
        <${Menue} knopf=${({ umschalten }) => html`<button class="btn icon-only" aria-label="Weitere Aktionen" onClick=${umschalten}><${Icon} n="ellipsis" /></button>`}>
          ${!r.historisch && html`<button onClick=${() => pdf('oeffnen')}><${Icon} n="eye" />PDF ansehen / drucken</button><button onClick=${() => pdf('herunterladen')}><${Icon} n="download" />PDF herunterladen</button>`}
          ${r.historisch && r.dateiId && html`<button onClick=${() => originalOeffnen(r, false)}><${Icon} n="share-2" />Original-Dokument teilen</button>`}
          <button onClick=${() => A.versendetSetzen('RE', r.id, r.versendet ? null : new Date().toISOString()).catch(fehlerToast)}><${Icon} n="send" />${r.versendet ? 'Markierung „versendet“ entfernen' : 'Als versendet markieren'}</button>
          ${!storno && html`<hr /><button onClick=${folge}><${Icon} n="calendar-clock" />Kopie für Folgemonat</button><button onClick=${kopie}><${Icon} n="copy" />Als Vorlage kopieren</button>`}
          ${!storno && !r.storniertDurch && html`<hr /><button class="danger" onClick=${doStorno}><${Icon} n="ban" />Rechnung stornieren</button>`}
          ${kannWeg && html`<hr /><button class="danger" onClick=${entfernen}><${Icon} n="trash-2" />In den Papierkorb</button>`}
          ${darfZurueck && html`<button class="danger" onClick=${doZurueck}><${Icon} n="rotate-ccw" />Letzte Rechnung zurücknehmen</button>`}
          ${r.historisch && html`<hr /><button onClick=${() => geheZu('rechnungen/import?id=' + r.id)}><${Icon} n="pencil" />Erfasste Angaben korrigieren</button><button class="danger" onClick=${() => importEntfernen(r)}><${Icon} n="trash-2" />Import entfernen</button>`}
        <//>
      </div>
    </div>

    <div class="beleg-raster">
      <div class="stack">
        ${r.historisch ? html`<${HistorischInfo} r=${r} />` : html`<${Papier} typ="RE" b=${r} c=${c} />`}
      </div>
      <div class="stack">
        <${Karte} titel="Betrag">
          <dl class="daten"><dt>Rechnungsbetrag</dt><dd class="medium num">${euro(i.gesamt)}</dd>
            ${!storno && html`<dt>Bezahlt</dt><dd class="num">${euro(i.bezahlt)}</dd><dt class="semibold" style="color:var(--text)">Offen</dt><dd class="semibold num" style=${i.status === 'Überfällig' ? 'color:var(--fehler)' : ''}>${euro(i.offen)}</dd>
            <dt>Fällig am</dt><dd class="num">${datum(v.faellig)}</dd>`}</dl>
          ${!storno && !r.storniertDurch && i.gesamt > 0 && html`<div class="balken ok" style="margin-top:var(--s-4)"><span style=${`width:${Math.min(100, i.bezahlt / i.gesamt * 100)}%`}></span></div>`}
        <//>
        ${!storno && !r.storniertDurch && html`<${Karte} titel="Zahlungseingänge">
          ${(r.zahlungen || []).length ? html`<ul class="zahlungen">${r.zahlungen.map(z => html`<li key=${z.id || z.datum}><div class="grow"><div class="medium num">${euro(z.betrag)}</div><div class="micro muted">${datum(z.datum)}${z.art ? ' · ' + z.art : ''}${z.notiz ? ' · ' + z.notiz : ''}</div></div>
            <button class="btn ghost icon-only sm" aria-label="Zahlung entfernen" onClick=${() => zahlungWeg(z)}><${Icon} n="trash-2" cls="klein" /></button></li>`)}</ul>` : html`<p class="small muted">Noch keine Zahlung erfasst.</p>`}
        <//>`}
        <${Karte} titel="Verlauf">
          <ul class="zeitleiste">${schritte.map(x => html`<li><span class=${'punkt ' + x.ton}><${Icon} n=${x.icon} /></span>
            <div><div class="small medium">${x.t}</div><div class="micro muted">${x.d ? datum(x.d) : ''}${x.info ? (x.d ? ' · ' : '') + x.info : ''}</div></div></li>`)}</ul>
        <//>
        ${(vertrag || r.angebotNr || stornoBeleg) && html`<${Karte} titel="Bezüge"><div class="stack eng small">
          ${vertrag && html`<a class="kontakt-link" href=${'#/vertraege/' + vertrag.id}><${Icon} n="repeat" cls="klein" />Vertrag ${vertrag.nr} · ${vertrag.bezeichnung}</a>`}
          ${r.angebotNr && html`<div class="kontakt-link"><${Icon} n="file-pen-line" cls="klein" />Angebot ${r.angebotNr}</div>`}
          ${stornoBeleg && html`<a class="kontakt-link" href=${'#/rechnungen/' + stornoBeleg.id}><${Icon} n="ban" cls="klein" />Stornorechnung ${stornoBeleg.nr}</a>`}</div><//>`}
        <${Notiz} typ="RE" b=${r} />
        ${kannWeg && html`<div class="papierkorb-aktion"><button class="btn danger" onClick=${entfernen}><${Icon} n="trash-2" />In den Papierkorb</button>
          <span class="small muted">Rechnung und Storno bleiben vollständig erhalten und lassen sich jederzeit wiederherstellen.</span></div>`}
        ${i.status === 'Überfällig' && html`<${Hinweis} ton="warn"><b>Zahlung überfällig.</b> Die App versendet nichts automatisch – bitte den Kunden selbst erinnern.<//>`}
      </div>
    </div>
  </div>`;
}

// Interne Notiz (änderbar auch bei festgeschriebenen Belegen, erscheint nicht auf dem Beleg)
export function Notiz({ typ, b }) {
  const [t, setT] = useState(b.notizIntern || '');
  useEffect(() => setT(b.notizIntern || ''), [b.notizIntern]);
  const speichern = () => { if ((b.notizIntern || '') !== t) A.notizSetzen(typ, b.id, t).then(() => toast('Notiz gespeichert')).catch(fehlerToast); };
  return html`<${Karte} titel="Interne Notiz"><textarea class="eingabe" rows="3" placeholder="Nur für Sie – erscheint nicht auf dem Beleg" value=${t} onInput=${e => setT(e.target.value)} onBlur=${speichern}></textarea><//>`;
}

/* ---------- Importierte Rechnungen ---------- */
async function originalOeffnen(r, ansehen) {
  try {
    const d = await DB.datei(r.dateiId);
    if (!d) { toast('Das Original-Dokument ist auf diesem Gerät nicht vorhanden (wird beim Abgleich geladen).', { ton: 'fehler' }); return; }
    const f = A.b64Datei(d.base64, d.name || (r.nr + '.pdf'), d.mime || 'application/pdf');
    if (ansehen) A.oeffnen(f); else A.teilen(f, r.nr);
  } catch (e) { fehlerToast(e); }
}
function HistorischInfo({ r }) {
  const h = G.histSumme(r);
  return html`<${Karte} titel="Importierte Rechnung" untertitel="Übernommen mit Originalnummer, -datum und -betrag. Das Original-Dokument bleibt unverändert.">
    <dl class="daten">
      <dt>Rechnungsnummer</dt><dd class="num">${r.nr}</dd><dt>Datum</dt><dd>${datum(r.datum)}</dd>
      ${r.von && html`<dt>Leistungszeitraum</dt><dd>${datum(r.von)} – ${datum(r.bis)}</dd>`}
      <dt>Kunde</dt><dd>${[(r.kunde || {}).name, (r.kunde || {}).strasse, [(r.kunde || {}).plz, (r.kunde || {}).ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</dd>
      ${h.ust ? html`<dt>Netto</dt><dd class="num">${euro(h.netto)}</dd><dt>USt.</dt><dd class="num">${euro(h.ust)}</dd>` : ''}
      <dt>Gesamtbetrag</dt><dd class="num semibold">${euro(h.gesamt)}</dd>
      <dt>Original-Dokument</dt><dd>${r.dateiId ? (r.dateiName || 'vorhanden') : 'keins'}</dd>
    </dl>
    ${(r.positionen || []).length > 0 && html`<div class="tabelle-wrap" style="margin-top:var(--s-4)"><table class="tabelle kompakt"><thead><tr><th>Leistung</th><th class="rechts">Betrag</th></tr></thead>
      <tbody>${r.positionen.map(p => html`<tr><td>${p.text}</td><td class="rechts num">${euro(L.posBetrag(p))}</td></tr>`)}</tbody></table></div>`}
  <//>`;
}
async function importEntfernen(r) {
  if (r.zahlungen && r.zahlungen.length) { toast('Bitte zuerst die Zahlungen entfernen.', { ton: 'fehler' }); return; }
  const ok = await bestaetigen('Import entfernen?', html`<p>Die importierte Rechnung ${r.nr} wird aus der App entfernt (z. B. weil sie doppelt oder falsch importiert wurde). Die Nummer bleibt im Nummernregister und wird nie neu vergeben.</p>`,
    { ok: 'Entfernen', gefahr: true, eingabe: { label: 'Zur Bestätigung die Rechnungsnummer eingeben', erwartet: r.nr } });
  if (!ok) return;
  try { await DB.loesche('rechnungen', r.id); toast('Import entfernt'); geheZu('rechnungen', true); } catch (e) { fehlerToast(e); }
}
