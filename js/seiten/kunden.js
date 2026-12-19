// Kunden: Liste und Kundenakte (Stammdaten, Objekte, Ansprechpartner, Kundenpreise, Belege, Verträge)
import { html, Icon, useState, useEffect, useRef, geheZu, euro, euro0, datum, initialen, klassen, abfrage } from '../kern.js';
import { Badge, StatusBadge, Leer, Menue, Karte, Hinweis, SeitenKopf, Segment, Kennzahl, Text, Bereich, Auswahl, Zahl, Schalter, Feld, toast, fehlerToast, bestaetigen, dialog, useAutoSpeichern } from '../ui.js';
import { useDaten, ctx } from '../zustand.js';
import * as G from '../geschaeft.js';
import * as A from '../aktionen.js';
import { BelegListe, sortiereBelege } from './teile.js';
import { neu } from '../neu.js';

const L = globalThis.Logik;
const ARTEN = ['Gewerbe', 'Büro', 'Praxis', 'Hausverwaltung', 'WEG', 'Privat', 'Öffentlich', 'Verein'];

function kundenZahlen(c, k) {
  const res = G.belegeVonKunde(c.rechnungen, k).filter(r => r.nr).map(r => ({ r, ...G.reInfo(c, r) }));
  const j = L.jahr(L.heute());
  return {
    offen: L.round2(res.reduce((s, x) => s + x.offen, 0)), ueber: res.some(x => x.status === 'Überfällig'),
    umsatzJahr: L.round2(res.filter(x => L.jahr(x.r.datum) === j && x.r.art !== 'storno' && !x.r.storniertDurch).reduce((s, x) => s + x.gesamt, 0)),
    umsatzGesamt: L.round2(res.filter(x => x.r.art !== 'storno' && !x.r.storniertDurch).reduce((s, x) => s + x.gesamt, 0)), anzahl: res.length,
  };
}

export function KundenListe() {
  const { c } = useDaten();
  const [q, setQ] = useState(''); const [filter, setFilter] = useState('aktiv');
  const n = q.trim().toLowerCase();
  const zeilen = c.kunden.map(k => ({ k, ...kundenZahlen(c, k) }))
    .filter(({ k, offen }) => filter === 'alle' || (filter === 'aktiv' && k.aktiv !== false) || (filter === 'inaktiv' && k.aktiv === false) || (filter === 'offen' && offen > 0))
    .filter(({ k }) => !n || [k.name, k.zusatz, k.nr, k.ort, k.strasse, k.art, ...(k.objekte || []).map(G.objektText), ...(k.ansprechpartner || []).map(a => a.name)].join(' ').toLowerCase().includes(n));
  const anzahl = f => c.kunden.filter(k => f(k)).length;
  return html`<div class="seite">
    <${SeitenKopf} titel="Kunden" untertitel=${`${anzahl(k => k.aktiv !== false)} aktive Kunden · ${c.kunden.reduce((s, k) => s + (k.objekte || []).length, 0)} Objekte`}>
      <button class="btn primary" onClick=${() => neu('kunde')}><${Icon} n="user-plus" />Kunde anlegen</button>
    <//>
    <div class="werkzeugleiste">
      <div class="suchfeld grow"><${Icon} n="search" cls="klein" /><input class="eingabe" type="search" placeholder="Name, Nummer, Ort, Objekt oder Ansprechpartner …" value=${q} onInput=${e => setQ(e.target.value)} aria-label="Kunden durchsuchen" /></div>
      <${Segment} label="Filter" wert=${filter} onChange=${setFilter} werte=${[['aktiv', 'Aktiv'], ['offen', 'Offene Posten'], ['inaktiv', 'Inaktiv'], ['alle', 'Alle']]} />
    </div>
    <div class="karte">${zeilen.length === 0 ? html`<${Leer} icon="users" titel=${c.kunden.length ? 'Keine Kunden gefunden' : 'Noch keine Kunden'} text=${c.kunden.length ? 'Suchbegriff oder Filter anpassen.' : ''} aktion=${!c.kunden.length && html`<button class="btn primary" onClick=${() => neu('kunde')}><${Icon} n="user-plus" />Kunde anlegen</button>`} />` : html`
      <div class="tabelle-wrap nur-desktop"><table class="tabelle">
        <thead><tr><th>Kunde</th><th>Art</th><th>Ort</th><th class="rechts">Objekte</th><th class="rechts">Umsatz ${L.jahr(L.heute())}</th><th class="rechts">Offen</th><th>Status</th></tr></thead>
        <tbody>${zeilen.map(({ k, umsatzJahr, offen, ueber }) => html`<tr class="klickbar" key=${k.id} onClick=${() => geheZu('kunden/' + k.id)}>
          <td class="spalte-text"><div class="row gap-3"><span class=${klassen('avatar', k.aktiv === false && 'inaktiv')}>${initialen(k.name)}</span><div class="truncate"><div class="primaer truncate">${k.name || html`<span class="muted">(ohne Namen)</span>`}</div><div class="sekundaer">${k.nr}</div></div></div></td>
          <td class="muted">${k.art}</td><td class="muted">${k.ort}</td><td class="rechts num">${(k.objekte || []).length}</td><td class="rechts num">${euro0(umsatzJahr)}</td>
          <td class="rechts num">${offen > 0 ? html`<span style=${ueber ? 'color:var(--fehler)' : ''} class="medium">${euro(offen)}</span>` : html`<span class="subtle">–</span>`}</td>
          <td>${k.aktiv === false ? html`<${Badge} ton="neutral">Inaktiv<//>` : ueber ? html`<${Badge} ton="fehler">Überfällig<//>` : html`<${Badge} ton="ok">Aktiv<//>`}</td></tr>`)}</tbody></table></div>
      <div class="liste nur-mobil">${zeilen.map(({ k, offen, ueber }) => html`<a class="listzeile" key=${k.id} href=${'#/kunden/' + k.id}>
        <span class=${klassen('avatar', k.aktiv === false && 'inaktiv')}>${initialen(k.name)}</span>
        <div class="grow"><div class="titel truncate">${k.name || '(ohne Namen)'}</div><div class="unter truncate">${[k.ort, (k.objekte || []).length + ((k.objekte || []).length === 1 ? ' Objekt' : ' Objekte')].filter(Boolean).join(' · ')}</div></div>
        <div class="wert">${offen > 0 ? html`<span class="num medium" style=${ueber ? 'color:var(--fehler)' : ''}>${euro0(offen)}</span><span class="micro muted">offen</span>` : ''}</div>
        <${Icon} n="chevron-right" cls="klein subtle" /></a>`)}</div>`}
    </div>
  </div>`;
}

/* ---------- Objekt-Dialog (auch auf der Objekte-Seite) ---------- */
export function objektDialog(o, titel) {
  return dialog({
    titel: titel || (o.bezeichnung ? 'Objekt bearbeiten' : 'Objekt hinzufügen'), start: G.klon(o),
    inhalt: (w, s) => html`<div class="stack">
      <${Text} label="Bezeichnung" wert=${w.bezeichnung} setze=${x => s({ bezeichnung: x })} platzhalter="z. B. Büro Erdgeschoss, Treppenhaus Haus 2" />
      <${Text} label="Straße und Hausnummer" wert=${w.strasse} setze=${x => s({ strasse: x })} />
      <div class="raster-2"><${Text} label="PLZ" wert=${w.plz} setze=${x => s({ plz: x })} extra=${{ inputmode: 'numeric' }} /><${Text} label="Ort" wert=${w.ort} setze=${x => s({ ort: x })} /></div>
      <div class="raster-2"><${Zahl} label="Fläche (optional)" einheit="m²" stellen="auto" wert=${w.flaeche} setze=${x => s({ flaeche: x })} /><${Text} label="Zugang / Schlüssel (optional)" wert=${w.zugang} setze=${x => s({ zugang: x })} /></div>
      <${Bereich} label="Hinweis (intern)" zeilen=${2} wert=${w.hinweis} setze=${x => s({ hinweis: x })} />
      <p class="micro muted">Die Objektangabe (Bezeichnung, Anschrift) erscheint auf Angeboten und Rechnungen. Bereits festgeschriebene Belege bleiben unverändert.</p>
    </div>`,
    knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Übernehmen', wert: 'werte', art: 'primary', pruefe: w => !!(String(w.bezeichnung || '').trim() || String(w.strasse || '').trim()) }],
  });
}
function ansprechpartnerDialog(a) {
  return dialog({
    titel: a.name ? 'Ansprechpartner bearbeiten' : 'Ansprechpartner hinzufügen', start: G.klon(a),
    inhalt: (w, s) => html`<div class="stack">
      <div class="raster-2"><${Text} label="Name" wert=${w.name} setze=${x => s({ name: x })} /><${Text} label="Funktion" wert=${w.funktion} setze=${x => s({ funktion: x })} platzhalter="z. B. Hausmeister" /></div>
      <div class="raster-2"><${Text} label="Telefon" typ="tel" wert=${w.tel} setze=${x => s({ tel: x })} /><${Text} label="E-Mail" typ="email" wert=${w.mail} setze=${x => s({ mail: x })} /></div>
      <${Bereich} label="Notizen" zeilen=${2} wert=${w.notiz} setze=${x => s({ notiz: x })} />
    </div>`,
    knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Übernehmen', wert: 'werte', art: 'primary', pruefe: w => !!String(w.name || '').trim() }],
  });
}

// Erst anzeigen, wenn der Datensatz geladen ist (z. B. direkt nach „Neu“) – sonst würde der Editor ohne Daten starten
export function KundeSeite({ id }) {
  const { c } = useDaten();
  if (!c.kunden.some(x => x.id === id)) return html`<div class="seite"><${Leer} icon="users" titel="Kunde nicht gefunden" aktion=${html`<a class="btn" href="#/kunden">Zu den Kunden</a>`} /></div>`;
  return html`<${KundeSeiteInhalt} id=${id} />`;
}
function KundeSeiteInhalt({ id }) {
  const { c } = useDaten();
  const gespeichert = c.kunden.find(x => x.id === id);
  const istNeu = abfrage().get('neu') === '1';
  const [k, setK] = useState(() => G.klon(gespeichert));
  const [tab, setTab] = useState(istNeu ? 'stamm' : 'uebersicht');
  const kRef = useRef(k); kRef.current = k;
  const auto = useAutoSpeichern(k, { speichern: x => A.kundeSpeichern(x), pruefen: x => String(x.name || '').trim() ? null : 'Bitte einen Namen eingeben – sonst wird nicht gespeichert' });
  useEffect(() => {
    const ohne = x => JSON.stringify({ ...x, geaendert: 0, erstellt: 0 });
    if (gespeichert && !auto.offen() && ohne(gespeichert) !== ohne(kRef.current)) { const n = G.klon(gespeichert); auto.uebernehmen(n); setK(n); }
  }, [gespeichert && gespeichert.geaendert]);
  // Neu angelegter, nie benannter Kunde wird beim Verlassen wieder entfernt
  useEffect(() => () => setTimeout(() => { const x = ctx().kunden.find(y => y.id === id); if (x && !String(x.name || '').trim() && !(x.objekte || []).length) A.kundeLoeschen(x).catch(() => {}); }, 400), []);
  if (!gespeichert || !k) return html`<div class="seite"><${Leer} icon="users" titel="Kunde nicht gefunden" aktion=${html`<a class="btn" href="#/kunden">Zu den Kunden</a>`} /></div>`;
  const setze = t => setK(a => ({ ...a, ...(typeof t === 'function' ? t(a) : t) }));
  const z = kundenZahlen(c, k);
  const rechnungen = sortiereBelege(G.belegeVonKunde(c.rechnungen, k));
  const angebote = sortiereBelege(G.belegeVonKunde(c.angebote, k));
  const vertraege = c.vertraege.filter(v => v.kundeId === k.id);
  const tel = k.tel || ((k.ansprechpartner || []).find(a => a.tel) || {}).tel;

  const neuerBeleg = async typ => { await auto.jetzt(); try { const b = G.neuerBeleg(typ); const ob = G.kundenObjekte(k); Object.assign(b, { kundeId: k.id, objektId: ob.length === 1 ? ob[0].id : '', objekt: ob.length === 1 ? ob[0].text : '' }); await A.neuerEntwurf(typ, b); geheZu((typ === 'RE' ? 'rechnungen/' : 'angebote/') + b.id); } catch (e) { fehlerToast(e); } };
  const neuerVertrag = async () => { await auto.jetzt(); const v = G.neuerVertrag(c); const ob = G.kundenObjekte(k); Object.assign(v, { kundeId: k.id, objektId: ob.length === 1 ? ob[0].id : '', objekt: ob.length === 1 ? ob[0].text : '' }); await A.vertragSpeichern(v); geheZu('vertraege/' + v.id); };
  const objektNeu = async () => { const o = await objektDialog(A.neuesObjekt()); if (o) setze(a => ({ objekte: [...(a.objekte || []), o] })); };
  const objektBearbeiten = async o => { const n = await objektDialog(o); if (n) setze(a => ({ objekte: a.objekte.map(x => x.id === o.id ? n : x) })); };
  const objektWeg = async o => {
    const benutzt = [...c.rechnungen, ...c.angebote, ...c.vertraege].some(b => b.objektId === o.id && (!b.nr || b.vertragId === undefined));
    if (!await bestaetigen('Objekt entfernen?', benutzt ? 'Das Objekt wird in Belegen oder Verträgen verwendet. Festgeschriebene Belege behalten ihre Objektangabe. Trotzdem entfernen?' : `„${G.objektText(o)}“ entfernen?`, { ok: 'Entfernen', gefahr: true })) return;
    setze(a => ({ objekte: a.objekte.filter(x => x.id !== o.id) }));
  };
  const apNeu = async () => { const a = await ansprechpartnerDialog({ id: G.uid(), name: '', funktion: '', tel: '', mail: '', notiz: '' }); if (a) setze(x => ({ ansprechpartner: [...(x.ansprechpartner || []), a] })); };
  const apBearbeiten = async a0 => { const a = await ansprechpartnerDialog(a0); if (a) setze(x => ({ ansprechpartner: x.ansprechpartner.map(y => y.id === a0.id ? a : y) })); };
  const loeschen = async () => {
    if (!await bestaetigen('Kunde löschen?', `${k.name} wird endgültig gelöscht.`, { ok: 'Löschen', gefahr: true })) return;
    try { await A.kundeLoeschen(gespeichert); toast('Kunde gelöscht'); geheZu('kunden', true); } catch (e) { fehlerToast(e); }
  };
  const preisSetzen = (lid, preis) => setze(a => { const p = (a.preise || []).filter(x => x.leistungId !== lid); if (preis !== '' && preis !== null && preis !== undefined) p.push({ leistungId: lid, preis }); return { preise: p }; });
  const tabs = [['uebersicht', 'Übersicht'], ['stamm', 'Stammdaten'], ['objekte', 'Objekte', (k.objekte || []).length], ['kontakte', 'Ansprechpartner', (k.ansprechpartner || []).length], ['preise', 'Kundenpreise', (k.preise || []).length], ['belege', 'Belege', rechnungen.length + angebote.length]];

  return html`<div class="seite">
    <div class="detail-kopf">
      <span class="avatar gross">${initialen(k.name)}</span>
      <div class="grow">
        <div class="row wrap"><h1 class="detail-titel">${k.name || 'Neuer Kunde'}</h1>${k.aktiv === false ? html`<${Badge} ton="neutral">Inaktiv<//>` : z.ueber ? html`<${Badge} ton="fehler">Zahlung überfällig<//>` : html`<${Badge} ton="ok">Aktiv<//>`}</div>
        <div class="small muted">${[k.nr, k.art, [k.plz, k.ort].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}</div>
      </div>
      <div class="aktionen row">
        ${tel && html`<a class="btn icon-only nur-mobil" href=${'tel:' + String(tel).replace(/[^\d+]/g, '')} aria-label="Anrufen"><${Icon} n="phone" /></a>`}
        <button class="btn nur-desktop" onClick=${() => neuerBeleg('ANG')}><${Icon} n="file-pen-line" />Angebot</button>
        <button class="btn primary" onClick=${() => neuerBeleg('RE')}><${Icon} n="plus" />Rechnung</button>
        <${Menue} knopf=${({ umschalten }) => html`<button class="btn icon-only" aria-label="Weitere Aktionen" onClick=${umschalten}><${Icon} n="ellipsis" /></button>`}>
          <button class="nur-mobil" onClick=${() => neuerBeleg('ANG')}><${Icon} n="file-pen-line" />Neues Angebot</button>
          <button onClick=${neuerVertrag}><${Icon} n="repeat" />Neuer Vertrag</button><button onClick=${objektNeu}><${Icon} n="building-2" />Objekt hinzufügen</button>
          <hr /><button onClick=${() => setze({ aktiv: k.aktiv === false })}><${Icon} n=${k.aktiv === false ? 'rotate-ccw' : 'archive'} />${k.aktiv === false ? 'Wieder aktiv setzen' : 'Inaktiv setzen'}</button>
          <button class="danger" onClick=${loeschen}><${Icon} n="trash-2" />Kunde löschen</button>
        <//>
      </div>
    </div>

    <div class="tabs" role="tablist" style="margin-bottom:var(--s-4)">
      ${tabs.map(([t, txt, n]) => html`<button role="tab" aria-selected=${tab === t} onClick=${() => setTab(t)}>${txt}${n != null && n > 0 && html`<span class="zaehler">${n}</span>`}</button>`)}
    </div>

    ${tab === 'uebersicht' && html`<div class="stack">
      <div class="kpi-raster drei">
        <${Kennzahl} label="Offene Posten" wert=${euro(z.offen)} ton=${z.ueber ? 'fehler' : null} fuss=${z.offen > 0 ? 'zu begleichen' : 'alles bezahlt'} />
        <${Kennzahl} label=${'Umsatz ' + L.jahr(L.heute())} wert=${euro0(z.umsatzJahr)} fuss=${'gesamt ' + euro0(z.umsatzGesamt)} />
        <${Kennzahl} label="Verträge" wert=${String(vertraege.filter(v => v.aktiv !== false).length)} fuss=${euro(vertraege.filter(v => v.aktiv !== false).reduce((s, v) => s + G.vertragMonatswert(v), 0)) + ' / Monat'} />
      </div>
      <div class="detail-raster">
        <div class="stack">
          <${Karte} titel="Letzte Belege" eng><${BelegListe} typ="RE" kompakt zeilen=${rechnungen.slice(0, 6)} c=${c} leer=${html`<p class="small muted" style="padding:var(--s-4)">Noch keine Rechnungen.</p>`} /><//>
          ${vertraege.length > 0 && html`<${Karte} titel="Verträge"><ul class="zahlungen">${vertraege.map(v => html`<li key=${v.id}><a class="grow" href=${'#/vertraege/' + v.id}><div class="medium">${v.bezeichnung}</div><div class="micro muted">${v.nr} · ${G.rhythmusText(v.rhythmus)}${v.objekt ? ' · ' + v.objekt : ''}</div></a><span class="num small">${euro(G.vertragMonatswert(v))} / Mon.</span></li>`)}</ul><//>`}
        </div>
        <div class="stack">
          <${Karte} titel="Kontakt"><div class="stack eng">
            ${k.strasse || k.ort ? html`<div class="kontakt-link"><${Icon} n="map-pin" cls="klein" />${[k.zusatz, k.strasse, [k.plz, k.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</div>` : html`<p class="small muted">Keine Anschrift hinterlegt.</p>`}
            ${k.tel && html`<a class="kontakt-link" href=${'tel:' + k.tel.replace(/[^\d+]/g, '')}><${Icon} n="phone" cls="klein" />${k.tel}</a>`}
            ${k.mail && html`<a class="kontakt-link" href=${'mailto:' + k.mail}><${Icon} n="mail" cls="klein" /><span class="truncate">${k.mail}</span></a>`}
            ${(k.ansprechpartner || []).map(a => html`<div class="ap-zeile"><span class="avatar rund">${initialen(a.name)}</span><div class="grow truncate"><div class="medium truncate">${a.name}</div><div class="micro muted">${[a.funktion, a.tel].filter(Boolean).join(' · ')}</div></div>
              ${a.tel && html`<a class="btn ghost icon-only sm" href=${'tel:' + a.tel.replace(/[^\d+]/g, '')} aria-label=${'Anrufen ' + a.name}><${Icon} n="phone" cls="klein" /></a>`}${a.mail && html`<a class="btn ghost icon-only sm" href=${'mailto:' + a.mail} aria-label=${'E-Mail an ' + a.name}><${Icon} n="mail" cls="klein" /></a>`}</div>`)}
          </div><//>
          ${k.hinweis && html`<${Hinweis}>${k.hinweis}<//>`}
          <${Karte} titel="Objekte">${(k.objekte || []).length ? html`<ul class="zahlungen">${k.objekte.map(o => html`<li key=${o.id}><span class="icon-box"><${Icon} n="building-2" /></span><a class="grow" href=${'#/objekte/' + o.id}><div class="medium">${o.bezeichnung || o.strasse}</div><div class="micro muted">${[o.strasse, [o.plz, o.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</div></a></li>`)}</ul>` : html`<button class="btn sm soft" onClick=${objektNeu}><${Icon} n="plus" cls="klein" />Objekt hinzufügen</button>`}<//>
        </div>
      </div>
    </div>`}

    ${tab === 'stamm' && html`<div class="schmal-links stack">
      ${istNeu && !String(k.name || '').trim() && html`<${Hinweis}>Neuer Kunde – sobald ein Name eingetragen ist, wird automatisch gespeichert.<//>`}
      <${Karte} titel="Kunde">
        <div class="stack">
          <div class="raster-2"><${Text} label="Name / Firma" wert=${k.name} setze=${x => setze({ name: x })} /><${Text} label="Kundennummer" wert=${k.nr} setze=${x => setze({ nr: x })} /></div>
          <div class="raster-2"><${Text} label="Zusatz (z. B. z. Hd. …)" wert=${k.zusatz} setze=${x => setze({ zusatz: x })} />
            <${Auswahl} label="Anrede im Angebot" wert=${k.anrede} setze=${x => setze({ anrede: x })} optionen=${[['', 'Sehr geehrte Damen und Herren'], ['Frau', 'Frau'], ['Herr', 'Herr']]} /></div>
          <${Text} label="Straße und Hausnummer" wert=${k.strasse} setze=${x => setze({ strasse: x })} />
          <div class="raster-2"><${Text} label="PLZ" wert=${k.plz} setze=${x => setze({ plz: x })} extra=${{ inputmode: 'numeric' }} /><${Text} label="Ort" wert=${k.ort} setze=${x => setze({ ort: x })} /></div>
          <div class="raster-2"><${Text} label="Telefon" typ="tel" wert=${k.tel} setze=${x => setze({ tel: x })} /><${Text} label="E-Mail" typ="email" wert=${k.mail} setze=${x => setze({ mail: x })} hilfe="Nur zur Anzeige – die App versendet nichts." /></div>
          <div class="raster-2"><${Text} label="Kundenart" wert=${k.art} setze=${x => setze({ art: x })} extra=${{ list: 'kundenarten' }} />
            <${Zahl} label="Zahlungsziel (Tage)" stellen=${0} wert=${k.ziel} setze=${x => setze({ ziel: x })} platzhalter=${String(c.einst.zahlungsziel)} hilfe="Leer = Standard aus den Einstellungen" /></div>
          <${Bereich} label="Hinweis (wird im Beleg-Editor angezeigt)" zeilen=${2} wert=${k.hinweis} setze=${x => setze({ hinweis: x })} />
          <${Schalter} label="Aktiver Kunde" wert=${k.aktiv !== false} setze=${x => setze({ aktiv: x })} hilfe="Inaktive Kunden erscheinen nicht mehr in der Auswahl neuer Belege." />
          <datalist id="kundenarten">${ARTEN.map(a => html`<option value=${a} />`)}</datalist>
        </div>
      <//>
      <p class="micro muted">Änderungen werden automatisch gespeichert. Festgeschriebene Belege behalten die Anschrift zum Zeitpunkt des Festschreibens.</p>
    </div>`}

    ${tab === 'objekte' && html`<div class="objekt-karten">
      ${(k.objekte || []).map(o => { const n = [...rechnungen, ...angebote].filter(b => G.gehoertZuObjekt(b, { ...o, text: G.objektText(o), kunde: k })).length; return html`<div class="karte flach objekt-karte" key=${o.id}>
        <div class="row"><span class="icon-box"><${Icon} n="building-2" /></span><div class="grow truncate"><div class="semibold truncate">${o.bezeichnung || o.strasse}</div><div class="small muted truncate">${[o.strasse, [o.plz, o.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</div></div></div>
        <dl class="daten">${o.flaeche && html`<dt>Fläche</dt><dd>${L.zahl(o.flaeche, Number(o.flaeche) % 1 ? 2 : 0)} m²</dd>`}${o.zugang && html`<dt>Zugang</dt><dd>${o.zugang}</dd>`}<dt>Belege</dt><dd>${n}</dd></dl>
        ${o.hinweis && html`<p class="small muted">${o.hinweis}</p>`}
        <div class="row"><a class="btn sm" href=${'#/objekte/' + o.id}>Öffnen</a><button class="btn sm ghost" onClick=${() => objektBearbeiten(o)}><${Icon} n="pencil" cls="klein" />Bearbeiten</button><span class="spacer"></span><button class="btn sm ghost danger icon-only" aria-label="Objekt entfernen" onClick=${() => objektWeg(o)}><${Icon} n="trash-2" cls="klein" /></button></div>
      </div>`; })}
      <button class="objekt-neu" onClick=${objektNeu}><${Icon} n="plus" />Objekt hinzufügen</button>
    </div>`}

    ${tab === 'kontakte' && html`<${Karte} titel="Ansprechpartner" aktionen=${html`<button class="btn sm soft" onClick=${apNeu}><${Icon} n="plus" cls="klein" />Hinzufügen</button>`}>
      ${(k.ansprechpartner || []).length ? html`<ul class="zahlungen">${k.ansprechpartner.map(a => html`<li key=${a.id}><span class="avatar rund">${initialen(a.name)}</span>
        <div class="grow truncate"><div class="medium">${a.name}${a.funktion ? html` <span class="muted small">· ${a.funktion}</span>` : ''}</div><div class="micro muted truncate">${[a.tel, a.mail].filter(Boolean).join(' · ')}${a.notiz ? ' · ' + a.notiz : ''}</div></div>
        ${a.tel && html`<a class="btn ghost icon-only sm" href=${'tel:' + a.tel.replace(/[^\d+]/g, '')} aria-label="Anrufen"><${Icon} n="phone" cls="klein" /></a>`}
        <button class="btn ghost icon-only sm" aria-label="Bearbeiten" onClick=${() => apBearbeiten(a)}><${Icon} n="pencil" cls="klein" /></button>
        <button class="btn ghost icon-only sm danger" aria-label="Entfernen" onClick=${async () => { if (await bestaetigen('Ansprechpartner entfernen?', a.name, { ok: 'Entfernen', gefahr: true })) setze(x => ({ ansprechpartner: x.ansprechpartner.filter(y => y.id !== a.id) })); }}><${Icon} n="trash-2" cls="klein" /></button></li>`)}</ul>`
        : html`<p class="small muted">Noch keine Ansprechpartner.</p>`}
    <//>`}

    ${tab === 'preise' && html`<${Karte} titel="Kundenpreise" untertitel="Eigener Preis je Leistung – wird bei neuen Angeboten und Rechnungen vorgeschlagen. Leer = Katalogpreis.">
      ${c.leistungen.length ? html`<div class="tabelle-wrap"><table class="tabelle kompakt"><thead><tr><th>Leistung</th><th class="rechts nur-desktop">Katalogpreis</th><th class="rechts" style="width:150px">Kundenpreis</th></tr></thead>
        <tbody>${c.leistungen.filter(l => l.aktiv !== false || (k.preise || []).some(p => p.leistungId === l.id)).map(l => { const p = (k.preise || []).find(x => x.leistungId === l.id); return html`<tr key=${l.id}>
          <td><div class="primaer">${l.text}</div><div class="sekundaer">${l.nr} · ${l.einheit}${l.preis !== '' ? html`<span class="nur-mobil"> · Katalog ${euro(l.preis)}</span>` : ''}</div></td>
          <td class="rechts num muted nur-desktop">${l.preis !== '' && l.preis != null ? euro(l.preis) : '–'}</td>
          <td class="rechts"><${Zahl} kompakt einheit="€" wert=${p ? p.preis : ''} setze=${x => preisSetzen(l.id, x)} platzhalter="–" /></td></tr>`; })}</tbody></table></div>`
        : html`<p class="small muted">Der Leistungskatalog ist leer. <a href="#/leistungen">Leistungen anlegen</a></p>`}
    <//>`}

    ${tab === 'belege' && html`<div class="stack">
      <${Karte} titel="Rechnungen" eng><${BelegListe} typ="RE" kompakt zeilen=${rechnungen} c=${c} leer=${html`<p class="small muted" style="padding:var(--s-4)">Keine Rechnungen.</p>`} /><//>
      <${Karte} titel="Angebote" eng><${BelegListe} typ="ANG" kompakt zeilen=${angebote} c=${c} leer=${html`<p class="small muted" style="padding:var(--s-4)">Keine Angebote.</p>`} /><//>
    </div>`}
  </div>`;
}
