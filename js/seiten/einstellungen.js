// Einstellungen: Unternehmen, Logo, Bank & Steuer, Nummernkreise, Texte, Darstellung
import { html, Icon, useState, useEffect, useRef, useStore, euro } from '../kern.js';
import { Karte, Hinweis, SeitenKopf, Reiter, Text, Bereich, Zahl, Schalter, Feld, app, setzeTheme, setzeMaterial, toast, fehlerToast, bestaetigen, useAutoSpeichern } from '../ui.js';
import { useDaten, ctx } from '../zustand.js';
import * as G from '../geschaeft.js';
import * as A from '../aktionen.js';

const L = globalThis.Logik;

function logoLaden(file) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const max = 1200, f = Math.min(1, max / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * f); cv.height = Math.round(img.height * f);
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(img.src);
      res({ mime: 'image/jpeg', w: cv.width, h: cv.height, base64: cv.toDataURL('image/jpeg', 0.9).split(',')[1] });
    };
    img.onerror = () => rej(new Error('Das Bild konnte nicht gelesen werden.'));
    img.src = URL.createObjectURL(file);
  });
}

export function Einstellungen() {
  const { c } = useDaten();
  const { theme, material } = useStore(app);
  const [e, setE] = useState(() => G.klon(c.einst));
  const [tab, setTab] = useState('firma');
  const eRef = useRef(e); eRef.current = e;
  const freigabe = useRef(false);
  const kleiner = (x, k) => Number(x[k].jahr) === Number(c.einst[k].jahr) && Number(x[k].letzte) < Number(c.einst[k].letzte);
  const auto = useAutoSpeichern(e, {
    speichern: x => { freigabe.current = false; return A.einstellungenSpeichern(x); },
    pruefen: x => !freigabe.current && (kleiner(x, 'reKreis') || kleiner(x, 'angKreis')) ? 'Nicht gespeichert: Nummernkreis verringert – bitte bestätigen' : null,
  });
  useEffect(() => {
    const ohne = x => JSON.stringify(x);
    if (!auto.offen() && ohne(c.einst) !== ohne(eRef.current)) { const n = G.klon(c.einst); auto.uebernehmen(n); setE(n); }
  }, [JSON.stringify(c.einst)]);
  const setze = (pfad, wert) => setE(alt => {
    const n = G.klon(alt); const t = pfad.split('.'); let o = n;
    for (const k of t.slice(0, -1)) { o[k] = o[k] || {}; o = o[k]; }
    o[t[t.length - 1]] = wert; return n;
  });
  const F = (pfad, label, opt = {}) => html`<${Text} label=${label} typ=${opt.typ} hilfe=${opt.hilfe} platzhalter=${opt.platzhalter} extra=${opt.extra}
    wert=${pfad.split('.').reduce((o, k) => (o ? o[k] : ''), e)} setze=${x => setze(pfad, x)} />`;
  const N = (pfad, label, opt = {}) => html`<${Zahl} label=${label} stellen=${/jahr|FormatNeuAb/i.test(pfad) ? 'jahr' : 0} hilfe=${opt.hilfe} platzhalter=${opt.platzhalter}
    wert=${pfad.split('.').reduce((o, k) => (o ? o[k] : ''), e)} setze=${x => setze(pfad, x === '' ? (opt.leer ?? 0) : x)} />`;
  const T = (pfad, label) => html`<${Bereich} label=${label} zeilen=${3} wert=${pfad.split('.').reduce((o, k) => o[k], e)} setze=${x => setze(pfad, x)} />`;
  const verringernBestaetigen = async () => {
    if (!await bestaetigen('Nummernkreis verringern?', 'Der Wert „Außerhalb der App vergeben bis“ wird verringert. Nummern darüber, die außerhalb der App (z. B. in Excel) vergeben wurden, könnten dann ein zweites Mal vergeben werden. Doppelte Nummern innerhalb der App verhindert sie weiterhin. Nur ändern, wenn Sie sicher sind.', { ok: 'Trotzdem speichern', gefahr: true })) return;
    freigabe.current = true; if (await auto.jetzt()) toast('Einstellungen gespeichert');
  };
  const logoWaehlen = async ev => {
    const f = ev.target.files[0]; ev.target.value = '';
    if (!f) return;
    try { await A.logoSpeichern(await logoLaden(f)); toast('Logo gespeichert'); } catch (er) { fehlerToast(er); }
  };
  const j = new Date().getFullYear();
  const kc = { ...c, einst: e };
  const jahre = {};
  for (const r of c.rechnungen.filter(x => x.nr)) {
    const tl = L.nummerTeile(r.nr), y = tl ? tl.jahr : L.jahr(r.datum);
    const o = jahre[y] = jahre[y] || { n: 0, imp: 0, max: null, maxT: -1 };
    o.n++; if (r.historisch) o.imp++;
    if (tl && tl.lfd > o.maxT) { o.max = r.nr; o.maxT = tl.lfd; } else if (!o.max) o.max = r.nr;
  }
  const verringert = kleiner(e, 'reKreis') || kleiner(e, 'angKreis');
  const TABS = [['firma', 'Unternehmen'], ['steuer', 'Bank & Steuer'], ['nummern', 'Nummern & Fristen'], ['texte', 'Texte'], ['darstellung', 'Darstellung']];

  return html`<div class="seite schmal">
    <${SeitenKopf} titel="Einstellungen" untertitel="Änderungen werden automatisch gespeichert und mit Ihren Geräten abgeglichen." />
    <${Reiter} label="Bereiche der Einstellungen" wert=${tab} onChange=${setTab} werte=${TABS} />
    ${verringert && html`<div style="margin-bottom:var(--s-4)"><${Hinweis} ton="warn">Ein Nummernkreis wurde verringert – noch nicht gespeichert. <button class="link" onClick=${verringernBestaetigen}>Bestätigen und speichern</button><//></div>`}
    <div class="stack">
      ${tab === 'firma' && html`
        <${Karte} titel="Unternehmen" untertitel="Erscheint im Briefkopf und in der Fußzeile jedes Belegs."><div class="stack">
          ${F('firma.name', 'Firmenname')}${F('firma.inhaber', 'Inhaber')}${F('firma.strasse', 'Straße und Hausnummer')}
          <div class="raster-2">${F('firma.plz', 'PLZ', { extra: { inputmode: 'numeric' } })}${F('firma.ort', 'Ort')}</div>
          <div class="raster-2">${F('firma.tel', 'Telefon', { typ: 'tel' })}${F('firma.mail', 'E-Mail', { typ: 'email' })}</div>
          ${F('firma.web', 'Website (optional)')}
        </div><//>
        <${Karte} titel="Logo">
          <div class="logo-feld">${c.logo ? html`<img src=${`data:${c.logo.mime};base64,${c.logo.base64}`} alt="Logo" />` : html`<p class="small muted">Kein Logo hinterlegt.</p>`}</div>
          <div class="row wrap" style="margin-top:var(--s-3)"><label class="btn datei"><${Icon} n="image" />Logo auswählen<input type="file" accept="image/*" onChange=${logoWaehlen} /></label>
            ${c.logo && html`<button class="btn ghost danger" onClick=${async () => { if (await bestaetigen('Logo entfernen?', 'Neue Belege werden ohne Logo erstellt.', { ok: 'Entfernen', gefahr: true })) A.logoSpeichern(null).catch(fehlerToast); }}>Entfernen</button>`}</div>
          <p class="micro muted" style="margin-top:var(--s-2)">Wird verkleinert (max. 1200 px) und als JPEG gespeichert.</p>
        <//>`}
      ${tab === 'steuer' && html`
        <${Karte} titel="Bankverbindung" untertitel="Erscheint in der Fußzeile und im Zahlungs-QR-Code jeder neu gespeicherten Rechnung."><div class="stack">${F('firma.bank', 'Bank')}${F('firma.kontoinhaber', 'Kontoinhaber', { hilfe: 'Zahlungsempfänger im QR-Code (leer: Inhaber)' })}<div class="raster-2">${F('firma.iban', 'IBAN')}${F('firma.bic', 'BIC')}</div>
          ${(() => { const E = globalThis.EPC; const f = [E.ibanPruefen(e.firma.iban), E.bicPruefen(e.firma.bic)].filter(Boolean);
            return f.length ? html`<${Hinweis} ton="warn"><b>Zahlungs-QR-Code nicht möglich:</b> ${f.join(' · ')}. Rechnungen erhalten erst nach der Korrektur einen QR-Code.<//>`
              : html`<${Hinweis} ton="ok" icon="qr-code">IBAN geprüft (Format und Prüfsumme). Neue Rechnungen erhalten einen Zahlungs-QR-Code (GiroCode).<//>`; })()}</div><//>
        <${Karte} titel="Steuer"><div class="stack">
          <div class="raster-2">${F('firma.stnr', 'Steuernummer')}${F('firma.widnr', 'Wirtschafts-Identifikationsnummer (optional)')}</div>
          <${Schalter} label="Kleinunternehmerregelung nach § 19 UStG" wert=${e.ku} setze=${x => setze('ku', x)} />
          ${e.ku ? F('kuText', 'Hinweistext auf Belegen') : html`<${Zahl} label="Umsatzsteuersatz" einheit="%" stellen=${0} wert=${L.round2(e.ustSatz * 100)} setze=${x => setze('ustSatz', (L.num(x) || 0) / 100)} />`}
          ${N('gruendungsjahr', 'Gründungsjahr des Unternehmens', { leer: '', platzhalter: 'z. B. ' + j })}
          <p class="small muted">Im Gründungsjahr gilt die Grenze von ${euro(e.grenzeVorjahr)}. Danach: Vorjahr höchstens ${euro(e.grenzeVorjahr)}, laufendes Jahr höchstens ${euro(e.grenzeLfd)} (vereinnahmte Entgelte).</p>
          <div class="raster-2">
            <${Zahl} label=${'Weitere Umsätze ' + (j - 1)} einheit="€" wert=${(e.zusatzUmsatz || {})[j - 1] ?? ''} setze=${x => setze('zusatzUmsatz.' + (j - 1), x)} platzhalter="0" />
            <${Zahl} label=${'Weitere Umsätze ' + j} einheit="€" wert=${(e.zusatzUmsatz || {})[j] ?? ''} setze=${x => setze('zusatzUmsatz.' + j, x)} platzhalter="0" />
          </div>
          <p class="micro muted">Nur Einnahmen, die nicht als Rechnung in der App erfasst oder importiert sind – sonst doppelt gezählt.</p>
        </div><//>`}
      ${tab === 'nummern' && html`
        <${Karte} titel="Rechnungen"><div class="stack">
          <div class="raster-2">${F('rePrefix', 'Präfix')}${N('zahlungsziel', 'Zahlungsziel (Tage)')}</div>
          <div class="raster-2">${N('reKreis.jahr', 'Nummernkreis Jahr')}${N('reKreis.letzte', 'Außerhalb der App vergeben bis')}</div>
          ${N('reFormatNeuAb', 'Neues Nummernformat ab Jahr')}
          <p class="small muted">Vor diesem Jahr: Präfix + Jahr + 3 Stellen (z. B. RE2026020). Ab diesem Jahr: Präfix + Jahr + Bindestrich + 3 Stellen (z. B. RE2027-001). Neue Rechnungen erhalten die kleinste freie Nummer des Jahres. Belegt sind alle vorhandenen Rechnungen, auch importierte und solche im Papierkorb; erst endgültig gelöschte Nummern werden wieder frei. Vorhandene Rechnungen werden nie umnummeriert. „Außerhalb der App vergeben bis“ nur ausfüllen, wenn Nummern dieses Jahres anderswo (z. B. in Excel) vergeben wurden – diese werden nie verwendet.</p>
          <dl class="daten"><dt>Nächste Rechnungsnummer</dt><dd class="semibold num">${G.naechsteNummerVorschau(kc, 'RE', L.heute())}</dd>
            ${Object.keys(jahre).sort().map(y => html`<dt>${y}: ${jahre[y].n} Rechnung${jahre[y].n > 1 ? 'en' : ''}${jahre[y].imp ? ` (${jahre[y].imp} importiert)` : ''}</dt><dd class="num">höchste ${jahre[y].max}</dd>`)}
            <dt>Erste Nummer ${j + 1}</dt><dd class="num">${G.naechsteNummerVorschau(kc, 'RE', (j + 1) + '-01-01')}</dd></dl>
        </div><//>
        <${Karte} titel="Angebote"><div class="stack">
          <div class="raster-2">${F('angPrefix', 'Präfix')}${N('gueltigkeit', 'Gültigkeit (Tage)')}</div>
          <div class="raster-2">${N('angKreis.jahr', 'Nummernkreis Jahr')}${N('angKreis.letzte', 'Außerhalb der App vergeben bis')}</div>
          <dl class="daten"><dt>Nächste Angebotsnummer</dt><dd class="semibold num">${G.naechsteNummerVorschau(kc, 'ANG', L.heute())}</dd></dl>
        </div><//>`}
      ${tab === 'texte' && html`
        <${Karte} titel="Rechnung"><div class="stack">${T('texte.reEinleitung', 'Einleitungstext')}</div><//>
        <${Karte} titel="Angebot"><div class="stack">${T('texte.angEinleitung', 'Einleitungstext')}${T('texte.angBedingungen', 'Angebotsbedingungen')}${T('texte.angSchluss', 'Schlusssatz')}</div><//>
        <${Karte} titel="Allgemein">${F('texte.gruss', 'Grußformel')}<//>`}
      ${tab === 'darstellung' && html`
        <${Karte} titel="Erscheinungsbild" untertitel="Gilt nur für dieses Gerät. „System“ folgt der Einstellung von iPhone bzw. Windows.">
          <div class="theme-wahl">${[['hell', 'Hell', 'sun'], ['dunkel', 'Dunkel', 'moon'], ['system', 'System', 'monitor']].map(([k, t, ic]) => html`
            <button class=${'theme-karte ' + k} aria-pressed=${theme === k} onClick=${() => setzeTheme(k)}><span class="vorschau"><span></span><span></span><span></span></span><span class="row"><${Icon} n=${ic} cls="klein" />${t}</span></button>`)}</div>
        <//>
        <${Karte} titel="Material" untertitel="Glas: Navigation, Menüs und Dialoge durchscheinend mit Unschärfe und Lichtkanten. Deckend: alle Glaseffekte aus, volle Flächen. Gilt nur für dieses Gerät.">
          <div class="material-wahl" role="group" aria-label="Material">${[['glas', 'Glas', 'sparkles'], ['deckend', 'Deckend', 'circle-dot']].map(([k, t, ic]) => html`
            <button class=${'material-karte ' + k} aria-pressed=${material === k} onClick=${() => setzeMaterial(k)}><span class="vorschau"><span></span></span><span class="row"><${Icon} n=${ic} cls="klein" />${t}</span></button>`)}</div>
          ${material === 'glas' && html`<p class="micro muted" style="margin-top:var(--s-3)">Ist auf dem Gerät „Transparenz reduzieren“ oder „Kontrast erhöhen“ eingeschaltet, zeigt die App automatisch deckende Flächen.</p>`}
        <//>
        <${Karte} titel="Über Derletal"><div class="stack eng small">
          <p>Derletal – Angebote, Rechnungen, Kunden und Verträge. Läuft vollständig im Browser bzw. als App auf dem Home-Bildschirm, auch offline.</p>
          <p class="muted">Keine laufenden Kosten: keine Server, keine Abonnements. Bibliotheken lokal eingebunden: Preact 11.3.0, htm 3.1.1, Inter, Lucide-Icons, Tesseract.js (Texterkennung).</p>
        </div><//>`}
    </div>
  </div>`;
}
