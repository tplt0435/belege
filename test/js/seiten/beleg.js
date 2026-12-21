// Editor für Rechnungen und Angebote: Entwürfe (automatisch gesichert) und Bearbeiten gespeicherter Belege; „Speichern“ vergibt die Nummer bzw. legt eine neue Fassung an
import { html, Icon, useState, useEffect, useRef, geheZu, euro, datum } from '../kern.js';
import { Feld, Text, Bereich, Auswahl, Zahl, Schalter, Hinweis, Badge, StatusBadge, Karte, toast, fehlerToast, bestaetigen, hinweisDialog, useAutoSpeichern } from '../ui.js';
import { entwurfLoeschenFragen } from './teile.js';
import { useDaten, ctx } from '../zustand.js';
import * as G from '../geschaeft.js';
import * as A from '../aktionen.js';
import * as Sync from '../sync.js';

const L = globalThis.Logik;
const erster = d => { const x = L.parseIso(d); return L.iso(new Date(x.getFullYear(), x.getMonth(), 1)); };
const vormonat = d => { const x = L.parseIso(d); return L.iso(new Date(x.getFullYear(), x.getMonth() - 1, 1)); };
const leer = b => !b.kundeId && !G.aktivePos(b).length && !b.vertragId && !b.angebotNr;

export function BelegEditor({ typ, id, modus }) {
  const bearbeiten = modus === 'bearbeiten';   // gespeicherter Beleg: Arbeitsstand nur auf diesem Gerät, „Speichern“ = neue Fassung
  const { c } = useDaten();
  const liste = typ === 'RE' ? c.rechnungen : c.angebote;
  const gespeichert = liste.find(x => x.id === id);
  const [b, setB] = useState(() => (bearbeiten ? null : G.klon(gespeichert)));
  const [festLaeuft, setFestLaeuft] = useState(false);
  const bRef = useRef(b); bRef.current = b;
  const re = typ === 'RE';
  const gesperrt = !bearbeiten && !!(gespeichert && gespeichert.festschreibenAngefordert);
  const zurListe = re ? 'rechnungen' : 'angebote';

  useEffect(() => { if (bearbeiten) A.bearbeitungStarten(typ, id).then(x => setB(x)).catch(e => { fehlerToast(e); geheZu(zurListe + '/' + id, true); }); }, []);
  const auto = useAutoSpeichern(b, {
    speichern: bearbeiten ? x => A.bearbeitungAblegen(typ, id, x)
      : async x => { const akt = ctx()[re ? 'rechnungen' : 'angebote'].find(y => y.id === x.id); if (!akt || akt.nr) return; await A.entwurfSpeichern(typ, x); },
    aktiv: !gesperrt && !!b,
  });
  // Änderungen von außen (anderes Gerät/Abgleich) übernehmen, solange hier nichts offen ist (nur Entwürfe)
  useEffect(() => {
    if (bearbeiten) return;
    const ohne = x => JSON.stringify({ ...x, geaendert: 0, erstellt: 0 });
    if (gespeichert && !auto.offen() && ohne(gespeichert) !== ohne(bRef.current)) { const n = G.klon(gespeichert); auto.uebernehmen(n); setB(n); }
  }, [gespeichert && gespeichert.geaendert, gespeichert && gespeichert.festschreibenAngefordert]);
  // Leere, nie ausgefüllte Entwürfe beim Verlassen still entfernen
  useEffect(() => () => { if (bearbeiten) return; setTimeout(async () => { const x = ctx()[re ? 'rechnungen' : 'angebote'].find(y => y.id === id); if (x && !x.nr && leer(x)) A.entwurfLoeschen(typ, id, { still: true }).catch(() => {}); }, 400); }, []);

  if (!b) return bearbeiten ? html`<div class="seite"><p class="muted small">Wird geöffnet …</p></div>` : null;
  if (bearbeiten && !gespeichert) return html`<div class="seite"><p class="muted">Der Beleg ist nicht mehr vorhanden.</p></div>`;
  const setze = t => setB(alt => ({ ...alt, ...(typeof t === 'function' ? t(alt) : t) }));
  const k = G.kundeVon(c, b.kundeId);
  const objekte = G.kundenObjekte(k);
  const v = re ? G.rechnungVoll(c, { ...b, nr: null }) : G.angebotVoll(c, { ...b, nr: null });
  const fehler = G.pruefen(c, typ, b);
  const summe = re ? G.reSumme(c, { ...b, nr: null }) : G.angSumme(c, { ...b, nr: null });
  const vertrag = b.vertragId && c.vertraege.find(x => x.id === b.vertragId);

  const kundeWaehlen = kid => {
    const nk = G.kundeVon(c, kid); const ob = G.kundenObjekte(nk);
    setze({ kundeId: kid, objektId: ob.length === 1 ? ob[0].id : '', objekt: ob.length === 1 ? ob[0].text : '' });
  };
  const objektWaehlen = oid => { const o = objekte.find(x => x.id === oid); setze({ objektId: oid, objekt: o ? o.text : '' }); };
  const posSetzen = (i, t) => setze(alt => ({ positionen: alt.positionen.map((p, j) => j === i ? { ...p, ...t } : p) }));
  const leistungWaehlen = (i, lid) => {
    const l = G.leistungVon(c, lid);
    if (!l) { posSetzen(i, { leistungId: '' }); return; }
    const kp = L.kundenPreis(k, l);
    posSetzen(i, { leistungId: l.id, text: l.text, einheit: l.einheit || '', preis: kp.preis, ...(re ? {} : { intervall: l.intervall || 'einmalig' }), menge: b.positionen[i].menge || 1 });
  };

  const vorschau = () => A.pdfDatei(typ, { ...b, nr: null }).then(A.oeffnen).catch(e => fehlerToast(e, 'Vorschau'));
  // Vor dem Löschen offene Eingaben speichern – sonst könnte das verzögerte Speichern den Entwurf wieder anlegen
  const loeschen = async () => { if (await entwurfLoeschenFragen(typ, gespeichert || b, () => auto.jetzt())) geheZu(zurListe, true); };
  const verwerfen = async () => {
    if (!await bestaetigen('Änderungen verwerfen?', html`<p>Der gespeicherte Stand von ${gespeichert.nr} bleibt unverändert.</p>`, { ok: 'Verwerfen', gefahr: true })) return;
    await auto.jetzt(); await A.bearbeitungVerwerfen(typ, id); geheZu(zurListe + '/' + id, true);
  };
  const speichernKlick = async () => {
    if (!await auto.jetzt()) return;
    const f = G.pruefen(ctx(), typ, bRef.current);
    if (f.length) { hinweisDialog('Noch nicht vollständig', html`<ul class="liste-punkte">${f.map(x => html`<li>${x}</li>`)}</ul>`); return; }
    setFestLaeuft(true);
    try {
      if (bearbeiten) {
        const r = await A.bearbeitungSpeichern(typ, id);
        toast((re ? 'Rechnung ' : 'Angebot ') + r.nr + ' gespeichert', { ton: 'erfolg' });
        geheZu(zurListe + '/' + id, true);
        return;
      }
      const r = await A.festschreiben(typ, id);
      if (r.vorgemerkt) toast('Ohne Verbindung gespeichert. Die Nummer wird beim nächsten Abgleich vergeben, damit sie auf allen Geräten eindeutig bleibt.', { icon: 'hourglass', dauer: 7000 });
      else toast((re ? 'Rechnung ' : 'Angebot ') + r.nr + ' gespeichert', { ton: 'erfolg' });
    } catch (e) { fehlerToast(e, 'Speichern nicht möglich'); }
    finally { setFestLaeuft(false); }
  };

  const zeitraum = art => {
    const basis = b.datum || L.heute();
    if (art === 'vor') { const von = vormonat(basis); setze({ von, bis: L.monatsende(von) }); }
    else if (art === 'dieser') { const von = erster(basis); setze({ von, bis: L.monatsende(von) }); }
    else setze({ von: '', bis: '' });
  };
  const titel = bearbeiten ? (re ? 'Rechnung ' : 'Angebot ') + gespeichert.nr : (re ? 'Neue Rechnung' : 'Neues Angebot');
  const unter = bearbeiten ? 'Änderungen werden mit „Speichern“ übernommen · Nummer bleibt ' + gespeichert.nr + ' · neues PDF'
    : 'Entwurf wird automatisch gesichert · Nummer und PDF entstehen beim Speichern';

  return html`<div class="seite">
    <div class="detail-kopf">
      <div class="grow">
        <div class="row wrap"><h1 class="detail-titel">${titel}</h1><${StatusBadge} s=${bearbeiten ? 'In Bearbeitung' : gesperrt ? 'Vorgemerkt' : 'Entwurf'} /></div>
        <div class="small muted">${unter}${vertrag ? html` · aus Vertrag <a href=${'#/vertraege/' + vertrag.id}>${vertrag.nr}</a>` : ''}</div>
      </div>
      <!-- Vorschau/Speichern: am PC oben, auf dem iPhone ausschließlich in der schwebenden Leiste (kein Doppel) -->
      <div class="aktionen row nur-desktop">
        <button class="btn" onClick=${vorschau}><${Icon} n="eye" />Vorschau</button>
        ${!gesperrt && html`<button class="btn primary" disabled=${festLaeuft} onClick=${speichernKlick}><${Icon} n="check" />Speichern</button>`}
      </div>
    </div>

    ${gesperrt && html`<div style="margin-bottom:var(--s-4)"><${Hinweis} ton="info" icon="hourglass"><b>Gespeichert – wartet auf die Nummer</b> (${new Date(gespeichert.festschreibenAngefordert).toLocaleString('de-DE')}). Sobald eine Verbindung besteht, wird die Nummer automatisch vergeben.
      <div style="margin-top:8px"><button class="btn sm" onClick=${() => A.vormerkungAufheben(typ, id).catch(fehlerToast)}>Weiter bearbeiten</button> <button class="btn sm" onClick=${() => Sync.abgleichen().catch(e => fehlerToast(e))}>Jetzt abgleichen</button></div><//></div>`}
    ${b.festschreibenFehler && html`<div style="margin-bottom:var(--s-4)"><${Hinweis} ton="fehler"><b>Speichern war nicht möglich:</b> ${b.festschreibenFehler}<//></div>`}
    <fieldset class="beleg-formular" disabled=${gesperrt}>
    <div class="editor-raster">
      <div class="stack">
        <${Karte} titel="Kunde & Objekt">
          <div class="raster-2">
            <${Auswahl} label="Kunde" wert=${b.kundeId} setze=${kundeWaehlen} leer="Kunde wählen …"
              optionen=${c.kunden.filter(x => x.aktiv !== false || x.id === b.kundeId).map(x => [x.id, x.name + (x.nr ? ' · ' + x.nr : '')])} />
            <${Auswahl} label="Objekt / Leistungsort" wert=${b.objektId || (objekte.find(o => o.text === b.objekt) || {}).id || ''} setze=${objektWaehlen}
              leer=${!k ? 'Zuerst Kunde wählen' : objekte.length ? (objekte.length > 1 ? 'Objekt wählen …' : 'ohne Objektangabe') : 'Kunde hat keine Objekte'} optionen=${objekte.map(o => [o.id, o.text])} />
          </div>
          ${k && k.hinweis && html`<div style="margin-top:var(--s-3)"><${Hinweis}>${k.hinweis}<//></div>`}
          ${b.kundeId && !k && html`<div style="margin-top:var(--s-3)"><${Hinweis} ton="warn">Der gespeicherte Kunde ist nicht mehr vorhanden. Bitte neu wählen.<//></div>`}
        <//>

        ${re ? html`<${Karte} titel="Rechnungsdaten">
          <div class="raster-3">
            <${Text} label="Rechnungsdatum" typ="date" wert=${b.datum} setze=${x => setze({ datum: x })} />
            <${Text} label="Leistung von" typ="date" wert=${b.von} setze=${x => setze({ von: x, bis: b.bis || (x ? L.monatsende(x) : '') })} />
            <${Text} label="bis" typ="date" wert=${b.bis} setze=${x => setze({ bis: x })} />
          </div>
          <div class="row wrap" style="margin-top:var(--s-3)">
            <button class="btn sm" onClick=${() => zeitraum('vor')}>Vormonat</button><button class="btn sm" onClick=${() => zeitraum('dieser')}>Dieser Monat</button><button class="btn sm ghost" onClick=${() => zeitraum('kein')}>Kein Zeitraum</button>
          </div>
          <div class="raster-2" style="margin-top:var(--s-4)">
            <${Zahl} label="Zahlungsziel (Tage)" stellen=${0} wert=${b.zielEingabe} setze=${x => setze({ zielEingabe: x })} platzhalter=${String(v.ziel)} hilfe=${'Fällig am ' + datum(v.faellig) + (b.zielEingabe === '' ? ' (Standard)' : '')} />
            <${Text} label="Bezug Angebot (optional)" wert=${b.angebotNr} setze=${x => setze({ angebotNr: x })} />
          </div>
          <div style="margin-top:var(--s-4)" class="stack eng">
            <${Bereich} label="Hinweis auf der Rechnung (optional)" zeilen=${2} wert=${b.hinweis} setze=${x => setze({ hinweis: x })} />
            ${!b.vertragId && html`<${Schalter} label="Monatlich wiederkehrend" wert=${b.monatlich} setze=${x => setze({ monatlich: x })} hilfe="Erscheint im Folgemonat unter „Zu erledigen“. Für feste Verträge besser „Verträge“ verwenden." />`}
          </div>
        <//>` : html`<${Karte} titel="Angebotsdaten">
          <div class="raster-2">
            <${Text} label="Angebotsdatum" typ="date" wert=${b.datum} setze=${x => setze({ datum: x })} />
            <${Zahl} label="Gültig (Tage)" stellen=${0} wert=${b.tage} setze=${x => setze({ tage: x })} platzhalter=${String(c.einst.gueltigkeit)} hilfe=${'Gültig bis ' + datum(v.gueltigBis)} />
          </div>
          <div class="stack" style="margin-top:var(--s-4)">
            <${Text} label="Betreff" wert=${b.betreff} setze=${x => setze({ betreff: x })} platzhalter="Angebot über Reinigungsleistungen" />
            <${Bereich} label="Einleitung" zeilen=${3} wert=${b.einleitung} setze=${x => setze({ einleitung: x })} platzhalter=${c.einst.texte.angEinleitung} />
            <${Bereich} label="Hinweise (optional)" zeilen=${2} wert=${b.hinweise} setze=${x => setze({ hinweise: x })} />
          </div>
        <//>`}

        <${Positionen} typ=${typ} b=${b} k=${k} c=${c} setze=${setze} posSetzen=${posSetzen} leistungWaehlen=${leistungWaehlen} summe=${summe} />
        ${!re && html`<${AbrechnungsKarte} b=${b} setze=${setze} summe=${summe} />`}
      </div>

      <div class="stack editor-seite">
        <${Karte} titel="Summe">
          <dl class="daten">
            ${re ? html`${!summe.ust ? '' : html`<dt>Netto</dt><dd class="num">${euro(summe.netto)}</dd><dt>USt.</dt><dd class="num">${euro(summe.ust)}</dd>`}
              <dt class="semibold" style="color:var(--text)">Gesamt</dt><dd class="semibold num" style="font-size:18px">${euro(summe.gesamt)}</dd>`
            : summe.end.zeilen.map((z, i, l) => html`<dt class=${i === l.length - 1 ? 'semibold' : ''} style=${i === l.length - 1 ? 'color:var(--text)' : ''}>${z[0]}</dt><dd class=${'num ' + (i === l.length - 1 ? 'semibold' : 'medium')}>${euro(z[1])}</dd>`)}
          </dl>
          ${!re && summe.end.erklaerung && html`<p class="micro muted" style="margin-top:var(--s-2)">${summe.end.erklaerung}</p>`}
          ${c.einst.ku && html`<p class="micro muted" style="margin-top:var(--s-3)">Kleinunternehmer – ohne Umsatzsteuer (§ 19 UStG)</p>`}
        <//>
        ${re && G.zahlungsQRHinweise(c, b).length > 0 && html`<${Hinweis} ton="warn" icon="qr-code"><b>Ohne Zahlungs-QR-Code:</b> ${G.zahlungsQRHinweise(c, b).join(' · ')}. Die Rechnung kann trotzdem gespeichert werden; Bankdaten unter Einstellungen → Unternehmen.<//>`}
        ${fehler.length > 0 ? html`<${Karte} titel="Vor dem Speichern"><ul class="pruefliste">${fehler.map(f => html`<li><${Icon} n="circle-alert" cls="klein" />${f}</li>`)}</ul><//>`
          : html`<${Hinweis} ton="ok">Vollständig – kann gespeichert werden.<//>`}
      </div>
    </div>
    </fieldset>

    <div class="entwurf-loeschen">
      ${bearbeiten ? html`<button class="btn" onClick=${verwerfen}><${Icon} n="undo-2" />Änderungen verwerfen</button>`
        : html`<button class="btn danger" onClick=${loeschen}><${Icon} n="trash-2" />Löschen</button><span class="small muted">Kommt in den Papierkorb und lässt sich dort wiederherstellen.</span>`}
    </div>

    <div class="aktionsleiste nur-mobil">
      <button class="btn" onClick=${vorschau}><${Icon} n="eye" />Vorschau</button>
      ${!gesperrt && html`<button class="btn primary" disabled=${festLaeuft} onClick=${speichernKlick}><${Icon} n="check" />Speichern</button>`}
    </div>
  </div>`;
}

/* Abrechnungsart des Angebots: bestimmt, welche Endsumme im Angebot steht (keine automatische Jahreshochrechnung,
   wenn sie nicht gewählt ist). Ohne Auswahl gilt „Automatisch (wie bisher)“ – bestehende Angebote bleiben unverändert. */
function AbrechnungsKarte({ b, setze, summe }) {
  const abr = b.abrechnung || { art: 'auto' };
  const art = abr.art || 'auto';
  const setzeAbr = t => setze(a => ({ abrechnung: { ...(a.abrechnung || { art: 'auto' }), ...t } }));
  const jahr = summe.jahr, mon = L.round2(jahr / 12);
  const vorschau = x => { const e = L.angebotEndsumme(summe, { ...abr, art: x }); return e.fehler.length ? '' : e.kurz; };
  return html`<${Karte} titel="Abrechnung" untertitel="Wie die angebotene Leistung berechnet und im Angebot dargestellt wird">
    <div class="abrechnung-wahl" role="radiogroup" aria-label="Abrechnungsart">
      ${L.ABRECHNUNG.map(([w, t]) => { const v = w === 'auto' ? summe.end && art === 'auto' ? summe.end.kurz : L.angebotEndsumme(summe, { art: 'auto' }).kurz : vorschau(w);
        return html`<button type="button" role="radio" aria-checked=${art === w} class=${'abrechnung-option' + (art === w ? ' aktiv' : '')} onClick=${() => setzeAbr({ art: w, ...(w === 'zeitraum' && !abr.von ? { von: L.iso(new Date(new Date().getFullYear() + 1, 0, 1)), bis: L.iso(new Date(new Date().getFullYear() + 1, 11, 31)) } : {}) })}>
          <span class="abrechnung-titel">${t}</span><span class="abrechnung-wert num">${v || '–'}</span></button>`; })}
    </div>
    ${art === 'zeitraum' && html`<div class="raster-2" style="margin-top:var(--s-4)">
      <${Text} label="Beginn" typ="date" wert=${abr.von || ''} setze=${x => setzeAbr({ von: x })} />
      <${Text} label="Ende" typ="date" wert=${abr.bis || ''} setze=${x => setzeAbr({ bis: x })} hilfe=${(() => { const n = L.ganzeMonate(abr.von, abr.bis); return n ? n + ' Monate' : 'Ganze Monate, z. B. 01.01. bis 31.12.'; })()} />
    </div>`}
    ${jahr !== 0 && html`<p class="micro muted" style="margin-top:var(--s-3)">Grundlage: regelmäßige Leistungen ${euro(jahr)} im Jahr (${euro(mon)} je Monat${L.round2(mon * 12) !== jahr ? ', gerundet' : ''}).</p>`}
    ${summe.end.fehler.map(f => html`<div style="margin-top:var(--s-3)"><${Hinweis} ton="warn">${f}<//></div>`)}
  <//>`;
}

export function Positionen({ typ, b, k, c, setze, posSetzen, leistungWaehlen, summe }) {
  const re = typ === 'RE';
  const leistungen = c.leistungen.filter(l => l.aktiv !== false);
  const ref = b.von || b.datum || L.heute();
  return html`<${Karte} titel="Positionen">
    <div class="posliste">
      ${b.positionen.map((p, i) => {
        const l = G.leistungVon(c, p.leistungId);
        const kp = l ? L.kundenPreis(k, l) : null;
        const betrag = L.posBetrag(p);
        const vor = re && /\[Monat(sname)?\]/.test(p.text || '') ? L.platzhalterRechnung(p.text, ref) : (!re && /\[/.test(p.text || '') ? L.platzhalterAngebot(p.text) : '');
        return html`<div class="posblock" key=${i}>
          <div class="pos-oben">
            <span class="pos-nr num">${i + 1}</span>
            <select class="eingabe" aria-label="Leistung aus Katalog" value=${p.leistungId || ''} onChange=${e => leistungWaehlen(i, e.target.value)}>
              <option value="">${leistungen.length ? 'Leistung aus Katalog wählen …' : 'Freie Position (Katalog leer)'}</option>
              ${leistungen.map(x => html`<option value=${x.id}>${x.nr ? x.nr + ' · ' : ''}${x.text}</option>`)}
            </select>
            <button class="btn ghost icon-only sm" aria-label="Nach oben" disabled=${i === 0} onClick=${() => setze(a => { const ps = a.positionen.slice(); [ps[i - 1], ps[i]] = [ps[i], ps[i - 1]]; return { positionen: ps }; })}><${Icon} n="chevron-up" cls="klein" /></button>
            <button class="btn ghost icon-only sm" aria-label="Position entfernen" onClick=${() => setze(a => ({ positionen: a.positionen.length > 1 ? a.positionen.filter((_, j) => j !== i) : [G.leerePos()] }))}><${Icon} n="trash-2" cls="klein" /></button>
          </div>
          <textarea class="eingabe pos-text" rows="2" aria-label="Beschreibung" placeholder=${re ? 'Beschreibung – Platzhalter [Monat] und [Monatsname] möglich' : 'Beschreibung der Leistung'} value=${p.text || ''} onInput=${e => posSetzen(i, { text: e.target.value })}></textarea>
          ${vor && html`<div class="micro muted pos-vorschau">Auf dem Beleg: ${vor}</div>`}
          <div class=${'pos-werte' + (re ? '' : ' mit-intervall')}>
            <label class="feld"><span class="label">Menge</span><${Zahl} kompakt stellen="auto" wert=${p.menge} setze=${x => posSetzen(i, { menge: x })} /></label>
            <label class="feld"><span class="label">Einheit</span><input class="eingabe" list="einheiten" value=${p.einheit || ''} onInput=${e => posSetzen(i, { einheit: e.target.value })} /></label>
            <label class="feld"><span class="label">Einzelpreis</span><${Zahl} kompakt einheit="€" wert=${p.preis} setze=${x => posSetzen(i, { preis: x })} /></label>
            ${!re && html`<label class="feld"><span class="label">Intervall</span><select class="eingabe" value=${p.intervall || ''} onChange=${e => posSetzen(i, { intervall: e.target.value })}>
              <option value="">wählen …</option>${L.INTERVALLE.map(([t]) => html`<option value=${t}>${t}</option>`)}</select></label>`}
            <div class="pos-betrag"><span class="label">Betrag</span><span class="num semibold">${euro(betrag)}</span></div>
          </div>
          ${kp && kp.preis !== '' && L.num(kp.preis) !== L.num(p.preis) && html`<div class="micro pos-hinweis">${kp.quelle === 'kunde' ? 'Kundenpreis' : 'Katalogpreis'}: ${euro(kp.preis)} <button class="link" onClick=${() => posSetzen(i, { preis: kp.preis })}>übernehmen</button></div>`}
          ${kp && kp.quelle === 'kunde' && L.num(kp.preis) === L.num(p.preis) && html`<div class="micro pos-hinweis ok">Kundenpreis für ${k.name}</div>`}
        </div>`;
      })}
    </div>
    <datalist id="einheiten">${L.EINHEITEN.map(e => html`<option value=${e} />`)}</datalist>
    <div class="row wrap pos-fuss" style="margin-top:var(--s-3)"><button class="btn sm ghost" onClick=${() => setze(a => ({ positionen: [...a.positionen, G.leerePos()] }))}><${Icon} n="plus" cls="klein" />Weitere Position</button>
      <span class="spacer"></span><span class="small muted">Summe</span><span class="num semibold">${re ? euro(summe.gesamt) : G.angBetragText(summe)}</span></div>
  <//>`;
}
