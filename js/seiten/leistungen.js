// Leistungen & Preise (Katalog)
import { html, Icon, useState, useEffect, euro, abfrage, geheZu } from '../kern.js';
import { Leer, Karte, SeitenKopf, Segment, FilterLeiste, Badge, Text, Bereich, Auswahl, Zahl, Schalter, toast, fehlerToast, dialog, bestaetigen } from '../ui.js';
import { useDaten, ctx } from '../zustand.js';
import * as A from '../aktionen.js';

const L = globalThis.Logik;

async function bearbeiten(l0, neu) {
  const kategorien = [...new Set(ctx().leistungen.map(x => x.kategorie).filter(Boolean))];
  const w = await dialog({
    titel: neu ? 'Neue Leistung' : 'Leistung bearbeiten', start: { ...l0 },
    inhalt: (w2, s) => html`<div class="stack">
      <div class="raster-2"><${Text} label="Nummer" wert=${w2.nr} setze=${x => s({ nr: x })} /><${Text} label="Kategorie" wert=${w2.kategorie} setze=${x => s({ kategorie: x })} extra=${{ list: 'kategorien' }} platzhalter="z. B. Unterhaltsreinigung" /></div>
      <${Bereich} label="Bezeichnung (Text auf dem Beleg)" zeilen=${2} wert=${w2.text} setze=${x => s({ text: x })} />
      <div class="raster-3"><${Text} label="Einheit" wert=${w2.einheit} setze=${x => s({ einheit: x })} extra=${{ list: 'einheiten-l' }} />
        <${Zahl} label="Preis" einheit="€" wert=${w2.preis} setze=${x => s({ preis: x })} />
        <${Auswahl} label="Intervall (Angebot)" wert=${w2.intervall} setze=${x => s({ intervall: x })} optionen=${L.INTERVALLE.map(([t]) => t)} /></div>
      <${Text} label="Interne Notiz" wert=${w2.intern} setze=${x => s({ intern: x })} platzhalter="z. B. Kalkulation, Zeitbedarf" />
      <${Schalter} label="Aktiv" wert=${w2.aktiv !== false} setze=${x => s({ aktiv: x })} hilfe="Inaktive Leistungen erscheinen nicht mehr in der Auswahl." />
      <datalist id="kategorien">${kategorien.map(k => html`<option value=${k} />`)}</datalist><datalist id="einheiten-l">${L.EINHEITEN.map(e => html`<option value=${e} />`)}</datalist>
    </div>`,
    knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Speichern', wert: 'werte', art: 'primary', pruefe: x => !!String(x.text || '').trim() }],
  });
  if (!w) return;
  try { await A.leistungSpeichern(w); toast('Leistung gespeichert'); } catch (e) { fehlerToast(e); }
}

export function Leistungen() {
  const { c } = useDaten();
  const [q, setQ] = useState(''); const [filter, setFilter] = useState('aktiv');
  useEffect(() => { if (abfrage().get('neu') === '1') { history.replaceState(null, '', '#/leistungen'); bearbeiten(A.neueLeistung(), true); } }, []);
  const n = q.trim().toLowerCase();
  const zeilen = c.leistungen.filter(l => (filter === 'alle' || (filter === 'aktiv') === (l.aktiv !== false)) && (!n || [l.nr, l.text, l.kategorie, l.einheit].join(' ').toLowerCase().includes(n)));
  const gruppen = {};
  for (const l of zeilen) (gruppen[l.kategorie || 'Ohne Kategorie'] = gruppen[l.kategorie || 'Ohne Kategorie'] || []).push(l);
  const loeschen = async l => {
    if (!await bestaetigen('Leistung löschen?', `„${l.text}“ wird aus dem Katalog entfernt. Bestehende Belege bleiben unverändert. Alternativ „inaktiv“ setzen.`, { ok: 'Löschen', gefahr: true })) return;
    try { await A.leistungLoeschen(l); toast('Leistung gelöscht'); } catch (e) { fehlerToast(e); }
  };
  return html`<div class="seite">
    <${SeitenKopf} titel="Leistungen & Preise" untertitel="Katalog für Angebote und Rechnungen. Kundenpreise werden in der Kundenakte gepflegt.">
      <button class="btn primary" onClick=${() => bearbeiten(A.neueLeistung(), true)}><${Icon} n="plus" />Neue Leistung</button>
    <//>
    <${FilterLeiste} label="Leistungen filtern" wert=${filter} onChange=${setFilter} werte=${[['aktiv', 'Aktiv', c.leistungen.filter(l => l.aktiv !== false).length], ['inaktiv', 'Inaktiv', c.leistungen.filter(l => l.aktiv === false).length], ['alle', 'Alle', c.leistungen.length]]} />
    <div class="werkzeugleiste">
      <div class="suchfeld grow"><${Icon} n="search" cls="klein" /><input class="eingabe" type="search" placeholder="Leistung suchen …" value=${q} onInput=${e => setQ(e.target.value)} aria-label="Leistungen durchsuchen" /></div>
    </div>
    ${!zeilen.length ? html`<div class="karte"><${Leer} icon="list" titel=${c.leistungen.length ? 'Keine Treffer' : 'Noch keine Leistungen'} text="Leistungen mit Einheit und Preis anlegen – im Beleg werden sie per Auswahl übernommen." /></div>`
      : html`<div class="stack">${Object.entries(gruppen).sort((a, b) => a[0].localeCompare(b[0], 'de')).map(([g, l]) => html`<${Karte} titel=${g} eng key=${g}>
        <ul class="liste">${l.map(x => html`<li class="listzeile klickbar" key=${x.id} onClick=${() => bearbeiten(x)}>
          <div class="grow"><div class="titel">${x.text}${x.aktiv === false ? html` <${Badge} ton="neutral">inaktiv<//>` : ''}</div><div class="unter">${x.nr} · ${x.einheit || '–'} · ${x.intervall || 'einmalig'}${x.intern ? ' · ' + x.intern : ''}</div></div>
          <div class="wert"><span class="num medium">${x.preis !== '' && x.preis != null ? euro(x.preis) : '–'}</span><span class="micro muted">je ${x.einheit || 'Einheit'}</span></div>
          <button class="btn ghost icon-only sm danger" aria-label="Löschen" onClick=${e => { e.stopPropagation(); loeschen(x); }}><${Icon} n="trash-2" cls="klein" /></button></li>`)}</ul><//>`)}</div>`}
  </div>`;
}
