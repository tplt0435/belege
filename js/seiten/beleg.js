// Editor für Rechnungs- und Angebotsentwürfe (automatisches Speichern, Festschreiben mit Nummernvergabe)
import { html, Icon, useState, useEffect, useRef, geheZu, euro, datum } from '../kern.js';
import { Feld, Text, Bereich, Auswahl, Zahl, Schalter, Hinweis, Badge, StatusBadge, Menue, Karte, toast, fehlerToast, bestaetigen, hinweisDialog, useAutoSpeichern, allesSpeichern } from '../ui.js';
import { useDaten, ctx } from '../zustand.js';
import * as G from '../geschaeft.js';
import * as A from '../aktionen.js';
import * as Sync from '../sync.js';

const L = globalThis.Logik;
const erster = d => { const x = L.parseIso(d); return L.iso(new Date(x.getFullYear(), x.getMonth(), 1)); };
const vormonat = d => { const x = L.parseIso(d); return L.iso(new Date(x.getFullYear(), x.getMonth() - 1, 1)); };
const leer = b => !b.kundeId && !G.aktivePos(b).length && !b.vertragId && !b.angebotNr;

export function BelegEditor({ typ, id }) {
  const { c } = useDaten();
  const liste = typ === 'RE' ? c.rechnungen : c.angebote;
  const gespeichert = liste.find(x => x.id === id);
  const [b, setB] = useState(() => G.klon(gespeichert));
  const [festLaeuft, setFestLaeuft] = useState(false);
  const bRef = useRef(b); bRef.current = b;
  const re = typ === 'RE';
  const gesperrt = !!(gespeichert && gespeichert.festschreibenAngefordert);

  // Änderungen von außen (anderes Gerät/Abgleich) übernehmen, solange hier nichts offen ist
  const auto = useAutoSpeichern(b, {
    speichern: async x => { const akt = ctx()[re ? 'rechnungen' : 'angebote'].find(y => y.id === x.id); if (!akt || akt.nr) return; await A.entwurfSpeichern(typ, x); },
    aktiv: !gesperrt,
  });
  useEffect(() => {
    const ohne = x => JSON.stringify({ ...x, geaendert: 0, erstellt: 0 });
    if (gespeichert && !auto.offen() && ohne(gespeichert) !== ohne(bRef.current)) { const n = G.klon(gespeichert); auto.uebernehmen(n); setB(n); }
  }, [gespeichert && gespeichert.geaendert, gespeichert && gespeichert.festschreibenAngefordert]);
  // Leere, nie ausgefüllte Entwürfe beim Verlassen entfernen
  useEffect(() => () => { setTimeout(async () => { const x = ctx()[re ? 'rechnungen' : 'angebote'].find(y => y.id === id); if (x && !x.nr && leer(x)) A.entwurfLoeschen(typ, id).catch(() => {}); }, 400); }, []);

  if (!b) return null;
  const setze = t => setB(alt => ({ ...alt, ...(typeof t === 'function' ? t(alt) : t) }));
  const k = G.kundeVon(c, b.kundeId);
  const objekte = G.kundenObjekte(k);
  const v = re ? G.rechnungVoll(c, b) : G.angebotVoll(c, b);
  const fehler = G.pruefen(c, typ, b);
  const summe = re ? G.reSumme(c, b) : G.angSumme(c, b);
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

  const vorschau = () => { try { A.oeffnen(A.pdfDatei(typ, b)); } catch (e) { fehlerToast(e, 'Vorschau'); } };
  const loeschen = async () => {
    if (!await bestaetigen('Entwurf löschen?', 'Der Entwurf wird endgültig entfernt. Festgeschriebene Belege sind davon nie betroffen.', { ok: 'Löschen', gefahr: true })) return;
    try { await A.entwurfLoeschen(typ, id); toast('Entwurf gelöscht'); geheZu(re ? 'rechnungen' : 'angebote', true); } catch (e) { fehlerToast(e); }
  };
  const festschreiben = async () => {
    if (!await auto.jetzt()) return;
    const f = G.pruefen(ctx(), typ, bRef.current);
    if (f.length) { hinweisDialog('Noch nicht vollständig', html`<ul class="liste-punkte">${f.map(x => html`<li>${x}</li>`)}</ul>`); return; }
    const nr = G.naechsteNummerVorschau(ctx(), typ, v.datum);
    const sync = Sync.aktiv();
    const ok = await bestaetigen(re ? 'Rechnung festschreiben?' : 'Angebot festschreiben?', html`<div class="stack eng">
      <p><b>${sync ? 'Voraussichtliche ' : ''}Nummer ${nr}</b> · ${(k || {}).name} · ${re ? euro(summe.gesamt) : G.angBetragText(summe)}</p>
      <p>Danach ist der Beleg unveränderlich${re ? ' (Korrektur nur per Storno)' : ''}.</p>
      ${sync && html`<p class="small muted">Die Nummer wird beim Festschreiben mit der zentralen Ablage abgestimmt und ist dadurch auf allen Geräten eindeutig. Ohne Verbindung wird der Beleg vorgemerkt und beim nächsten Abgleich automatisch festgeschrieben.</p>`}</div>`, { ok: 'Festschreiben' });
    if (!ok) return;
    setFestLaeuft(true);
    try {
      const r = await A.festschreiben(typ, id);
      if (r.vorgemerkt) toast('Keine Verbindung – zum Festschreiben vorgemerkt. Die Nummer wird beim nächsten Abgleich vergeben.', { icon: 'hourglass', dauer: 7000 });
      else toast((re ? 'Rechnung ' : 'Angebot ') + r.nr + ' festgeschrieben');
    } catch (e) { fehlerToast(e, 'Festschreiben nicht möglich'); }
    finally { setFestLaeuft(false); }
  };

  const zeitraum = art => {
    const basis = b.datum || L.heute();
    if (art === 'vor') { const von = vormonat(basis); setze({ von, bis: L.monatsende(von) }); }
    else if (art === 'dieser') { const von = erster(basis); setze({ von, bis: L.monatsende(von) }); }
    else setze({ von: '', bis: '' });
  };

  return html`<div class="seite">
    <div class="detail-kopf">
      <div class="grow">
        <div class="row wrap"><h1 class="detail-titel">${re ? 'Rechnungsentwurf' : 'Angebotsentwurf'}</h1><${StatusBadge} s=${gesperrt ? 'Vorgemerkt' : 'Entwurf'} /></div>
        <div class="small muted">Wird automatisch gespeichert · Nummer wird erst beim Festschreiben vergeben${vertrag ? html` · aus Vertrag <a href=${'#/vertraege/' + vertrag.id}>${vertrag.nr}</a>` : ''}</div>
      </div>
      <div class="aktionen row">
        <button class="btn" onClick=${vorschau}><${Icon} n="eye" /><span class="nur-desktop">Vorschau</span></button>
        ${!gesperrt && html`<button class="btn primary" disabled=${festLaeuft} onClick=${festschreiben}><${Icon} n="lock" />Festschreiben</button>`}
        <${Menue} knopf=${({ umschalten }) => html`<button class="btn icon-only" aria-label="Weitere Aktionen" onClick=${umschalten}><${Icon} n="ellipsis" /></button>`}>
          <button onClick=${vorschau}><${Icon} n="file-down" />PDF-Vorschau (Entwurf)</button>
          <hr /><button class="danger" onClick=${loeschen}><${Icon} n="trash-2" />Entwurf löschen</button>
        <//>
      </div>
    </div>

    ${gesperrt && html`<div style="margin-bottom:var(--s-4)"><${Hinweis} ton="info" icon="hourglass"><b>Zum Festschreiben vorgemerkt</b> (${new Date(gespeichert.festschreibenAngefordert).toLocaleString('de-DE')}). Sobald eine Verbindung besteht, wird die Nummer automatisch vergeben. Bis dahin ist der Entwurf gesperrt.
      <div style="margin-top:8px"><button class="btn sm" onClick=${() => A.vormerkungAufheben(typ, id).catch(fehlerToast)}>Vormerkung aufheben</button> <button class="btn sm" onClick=${() => Sync.abgleichen().catch(e => fehlerToast(e))}>Jetzt abgleichen</button></div><//></div>`}
    ${b.festschreibenFehler && html`<div style="margin-bottom:var(--s-4)"><${Hinweis} ton="fehler"><b>Automatisches Festschreiben war nicht möglich:</b> ${b.festschreibenFehler}<//></div>`}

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
      </div>

      <div class="stack editor-seite">
        <${Karte} titel="Summe">
          <dl class="daten">
            ${re ? html`${!summe.ust ? '' : html`<dt>Netto</dt><dd class="num">${euro(summe.netto)}</dd><dt>USt.</dt><dd class="num">${euro(summe.ust)}</dd>`}
              <dt class="semibold" style="color:var(--text)">Gesamt</dt><dd class="semibold num" style="font-size:18px">${euro(summe.gesamt)}</dd>`
            : L.angebotSummenZeilen(summe).map(z => html`<dt>${z[0]}</dt><dd class="num medium">${euro(z[1])}</dd>`)}
          </dl>
          ${c.einst.ku && html`<p class="micro muted" style="margin-top:var(--s-3)">Kleinunternehmer – ohne Umsatzsteuer (§ 19 UStG)</p>`}
        <//>
        ${fehler.length > 0 ? html`<${Karte} titel="Vor dem Festschreiben"><ul class="pruefliste">${fehler.map(f => html`<li><${Icon} n="circle-alert" cls="klein" />${f}</li>`)}</ul><//>`
          : html`<${Hinweis} ton="ok">Vollständig – kann festgeschrieben werden.<//>`}
        <div class="nur-desktop row"><button class="btn voll" onClick=${vorschau}><${Icon} n="eye" />PDF-Vorschau</button></div>
      </div>
    </div>
    </fieldset>

    <div class="aktionsleiste nur-mobil">
      <button class="btn" onClick=${vorschau}><${Icon} n="eye" />Vorschau</button>
      ${!gesperrt && html`<button class="btn primary" disabled=${festLaeuft} onClick=${festschreiben}><${Icon} n="lock" />Festschreiben</button>`}
    </div>
  </div>`;
}

export function Positionen({ typ, b, k, c, setze, posSetzen, leistungWaehlen, summe }) {
  const re = typ === 'RE';
  const leistungen = c.leistungen.filter(l => l.aktiv !== false);
  const ref = b.von || b.datum || L.heute();
  return html`<${Karte} titel="Positionen" aktionen=${html`<button class="btn sm soft" onClick=${() => setze(a => ({ positionen: [...a.positionen, G.leerePos()] }))}><${Icon} n="plus" cls="klein" />Position</button>`}>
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
    <div class="row" style="margin-top:var(--s-3)"><button class="btn sm ghost" onClick=${() => setze(a => ({ positionen: [...a.positionen, G.leerePos()] }))}><${Icon} n="plus" cls="klein" />Weitere Position</button>
      <span class="spacer"></span><span class="small muted">Summe</span><span class="num semibold">${re ? euro(summe.gesamt) : G.angBetragText(summe)}</span></div>
  <//>`;
}
