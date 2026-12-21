// Synchronisierung iPhone ↔ PC über ein privates GitHub-Repository (kostenlos), Ende-zu-Ende verschlüsselt
import { html, Icon, useState, useEffect, useStore, geheZu, datum } from '../kern.js';
import { Karte, Hinweis, SeitenKopf, Badge, Text, Feld, Segment, toast, fehlerToast, bestaetigen, hinweisDialog, dialog } from '../ui.js';
import { useDaten, laden, ctx } from '../zustand.js';
import * as Sync from '../sync.js';
import * as DB from '../speicher.js';
import * as G from '../geschaeft.js';
import { jetztSichern } from '../sicherung.js';

const zeit = iso => iso ? new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–';
const STORE_TEXT = { kunden: 'Kunde', leistungen: 'Leistung', angebote: 'Angebot', rechnungen: 'Rechnung', vertraege: 'Vertrag', meta: 'Einstellung' };
const FELD_TEXT = { name: 'Name', strasse: 'Straße', plz: 'PLZ', ort: 'Ort', tel: 'Telefon', mail: 'E-Mail', positionen: 'Positionen', zahlungen: 'Zahlungen', status: 'Status', preis: 'Preis', text: 'Text', datum: 'Datum', objekte: 'Objekte', hinweis: 'Hinweis', notizIntern: 'Notiz', wert: 'Wert' };

function Anleitung() {
  return html`<${Karte} titel="So funktioniert es" icon="info"><div class="stack eng small">
    <p>Ihre Daten werden in einem <b>privaten GitHub-Repository</b> abgelegt, das nur Ihnen gehört. GitHub ist dafür dauerhaft <b>kostenlos</b> (keine Kreditkarte, kein Abo). Alle Daten werden <b>auf dem Gerät mit Ihrem Passwort verschlüsselt</b> (AES-256) – GitHub sieht nur unlesbare Dateien.</p>
    <p>Abgeglichen wird automatisch: kurz nach jeder Änderung, beim Öffnen der App, wenn wieder Internet da ist und jede Minute, solange die App offen ist. Ohne Internet arbeiten Sie normal weiter; der Abgleich folgt später.</p>
    <p class="muted"><b>Einschränkung iPhone:</b> iOS erlaubt Web-Apps keinen Abgleich im Hintergrund. Abgeglichen wird, sobald die App geöffnet ist (das dauert wenige Sekunden). Am PC ebenso, solange Derletal im Browser geöffnet ist.</p>
    <p class="muted">Rechnungsnummern werden beim Speichern mit der zentralen Ablage abgestimmt – so kann keine Nummer doppelt vergeben werden. Ohne Internet wird der Beleg gespeichert und erhält seine Nummer beim nächsten Abgleich.</p>
  </div><//>`;
}

function GithubSchritte() {
  return html`<ol class="anleitung small">
    <li>Kostenloses Konto auf <a href="https://github.com/signup" target="_blank" rel="noopener">github.com</a> anlegen (falls noch keins).</li>
    <li>Neues Repository anlegen: <a href="https://github.com/new" target="_blank" rel="noopener">github.com/new</a> → Name z. B. <code>derletal-daten</code> → <b>Private</b> wählen → „Create repository“.</li>
    <li>Zugangsschlüssel erstellen: <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Fine-grained token</a> → Name „Derletal“ → Ablauf z. B. 1 Jahr (maximal 366 Tage) → „Only select repositories“ → <code>derletal-daten</code> → Permissions → Repository → <b>Contents: Read and write</b> → „Generate token“ → Schlüssel kopieren.</li>
    <li>Hier Benutzername, Repository-Name und Schlüssel eintragen und ein <b>Passwort</b> für die Verschlüsselung festlegen (mind. 10 Zeichen, gut aufbewahren – ohne Passwort sind die Daten nicht lesbar, auch nicht für den Support).</li>
  </ol>`;
}

function Einrichten() {
  const { c } = useDaten();
  const [modus, setModus] = useState('neu');
  const [z, setZ] = useState({ owner: '', repo: 'derletal-daten', token: '', geraet: Sync.geraetVorschlag(), pw: '', pw2: '', code: '' });
  const [laeuft, setLaeuft] = useState(false);
  const setze = t => setZ(a => ({ ...a, ...t }));
  const lokalVorhanden = c.kunden.length + c.rechnungen.length + c.angebote.length > 0;
  const fertig = async r => { await laden(); toast('Synchronisierung eingerichtet'); geheZu('sync', true); };
  const einrichten = async () => {
    if (z.pw !== z.pw2) { fehlerToast('Die Passwörter stimmen nicht überein.'); return; }
    setLaeuft(true);
    try {
      const st = await Sync.ablageStatus(z);
      if (st.eingerichtet) { hinweisDialog('Ablage bereits eingerichtet', 'In diesem Repository liegen bereits Derletal-Daten. Bitte „Weiteres Gerät verbinden“ wählen und das bestehende Passwort verwenden.'); setModus('verbinden'); return; }
      await jetztSichern('Vor Einrichtung der Synchronisierung');
      await Sync.einrichtenNeu(z, z.pw);
      await fertig();
    } catch (e) { fehlerToast(e, 'Einrichtung nicht möglich'); } finally { setLaeuft(false); }
  };
  const verbinden = async () => {
    setLaeuft(true);
    try {
      let zugang = { owner: z.owner, repo: z.repo, token: z.token, api: '' };
      if (z.code.trim()) zugang = await Sync.codeLesen(z.code, z.pw).catch(() => { throw new Error('Einrichtungscode oder Passwort falsch.'); });
      let art = 'zusammenfuehren';
      if (lokalVorhanden) {
        const w = await dialog({ titel: 'Daten auf diesem Gerät', start: { art: 'ersetzen' },
          inhalt: (w2, s) => html`<div class="stack"><p>Auf diesem Gerät sind bereits Daten vorhanden (${c.kunden.length} Kunden, ${c.rechnungen.length} Rechnungen).</p>
            <${Segment} label="Vorgehen" wert=${w2.art} onChange=${x => s({ art: x })} werte=${[['ersetzen', 'Durch zentrale Daten ersetzen'], ['zusammenfuehren', 'Zusammenführen']]} />
            <p class="small muted">${w2.art === 'ersetzen' ? 'Empfohlen, wenn dieses Gerät nur Testdaten oder einen älteren Stand enthält. Vorher wird ein Sicherungspunkt angelegt.' : 'Beide Datenbestände werden vereinigt. Nur sinnvoll, wenn auf beiden Geräten unterschiedliche, echte Daten erfasst wurden.'}</p></div>`,
          knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Weiter', wert: 'werte', art: 'primary' }] });
        if (!w) return;
        art = w.art;
      } else art = 'ersetzen';
      await jetztSichern('Vor Verbindung mit der zentralen Ablage');
      await Sync.verbinden({ ...zugang, geraet: z.geraet }, z.pw, art);
      await fertig();
    } catch (e) { fehlerToast(e, 'Verbindung nicht möglich'); } finally { setLaeuft(false); }
  };
  return html`<div class="stack">
    <${Anleitung} />
    <${Karte} titel="Einrichten">
      <${Segment} label="Art der Einrichtung" wert=${modus} onChange=${setModus} werte=${[['neu', 'Erstes Gerät einrichten'], ['verbinden', 'Weiteres Gerät verbinden']]} />
      <div class="stack" style="margin-top:var(--s-4)">
        ${modus === 'neu' ? html`
          <${GithubSchritte} />
          <div class="raster-2"><${Text} label="GitHub-Benutzername" wert=${z.owner} setze=${x => setze({ owner: x })} extra=${{ autocapitalize: 'off', autocomplete: 'off', spellcheck: false }} />
            <${Text} label="Repository" wert=${z.repo} setze=${x => setze({ repo: x })} extra=${{ autocapitalize: 'off', spellcheck: false }} /></div>
          <${Text} label="Zugangsschlüssel (Fine-grained token)" typ="password" wert=${z.token} setze=${x => setze({ token: x })} extra=${{ autocomplete: 'off' }} hilfe="Wird nur auf diesem Gerät gespeichert." />
          <div class="raster-2"><${Text} label="Passwort für die Verschlüsselung" typ="password" wert=${z.pw} setze=${x => setze({ pw: x })} extra=${{ autocomplete: 'new-password' }} hilfe="Mindestens 10 Zeichen" />
            <${Text} label="Passwort wiederholen" typ="password" wert=${z.pw2} setze=${x => setze({ pw2: x })} extra=${{ autocomplete: 'new-password' }} /></div>
          <${Text} label="Name dieses Geräts" wert=${z.geraet} setze=${x => setze({ geraet: x })} />
          <div><button class="btn primary" disabled=${laeuft || !z.owner || !z.repo || !z.token || z.pw.length < 10} onClick=${einrichten}><${Icon} n="shield-check" />${laeuft ? 'Wird eingerichtet …' : 'Prüfen und einrichten'}</button></div>`
        : html`
          <p class="small">Auf dem bereits eingerichteten Gerät unter „Synchronisierung → Einrichtungscode“ den Code erzeugen und hier einfügen (z. B. per AirDrop, E-Mail an sich selbst oder abtippen). Alternativ die Zugangsdaten manuell eintragen.</p>
          <${Feld} label="Einrichtungscode"><textarea class="eingabe mono" rows="3" value=${z.code} onInput=${e => setze({ code: e.target.value })} placeholder="DLT-…" autocapitalize="off" spellcheck="false"></textarea><//>
          <details class="small"><summary>Stattdessen Zugangsdaten manuell eintragen</summary><div class="stack" style="margin-top:var(--s-3)">
            <div class="raster-2"><${Text} label="GitHub-Benutzername" wert=${z.owner} setze=${x => setze({ owner: x })} extra=${{ autocapitalize: 'off' }} /><${Text} label="Repository" wert=${z.repo} setze=${x => setze({ repo: x })} extra=${{ autocapitalize: 'off' }} /></div>
            <${Text} label="Zugangsschlüssel" typ="password" wert=${z.token} setze=${x => setze({ token: x })} /></div></details>
          <${Text} label="Passwort der Ablage" typ="password" wert=${z.pw} setze=${x => setze({ pw: x })} extra=${{ autocomplete: 'current-password' }} />
          <${Text} label="Name dieses Geräts" wert=${z.geraet} setze=${x => setze({ geraet: x })} />
          <div><button class="btn primary" disabled=${laeuft || !z.pw || !(z.code.trim() || (z.owner && z.repo && z.token))} onClick=${verbinden}><${Icon} n="folder-sync" />${laeuft ? 'Wird verbunden …' : 'Verbinden'}</button></div>`}
      </div>
    <//>
  </div>`;
}

function Verlauf() {
  const [l, setL] = useState(null);
  const [fehler, setFehler] = useState(null);
  const laden2 = () => Sync.verlauf().then(setL).catch(e => setFehler(e.message));
  useEffect(() => { laden2(); }, []);
  const wiederherstellen = async v => {
    let alt;
    try { alt = await Sync.versionLesen(v.sha); } catch (e) { fehlerToast(e); return; }
    const n = s => Object.keys(alt.stand[s] || {}).length;
    const ok = await bestaetigen('Version wiederherstellen?', html`<div class="stack eng"><p>Stand vom <b>${zeit(alt.zeit || v.zeit)}</b>${alt.geraet ? ' (' + alt.geraet + ')' : ''}: ${n('kunden')} Kunden, ${Object.values(alt.stand.rechnungen || {}).filter(r => r.nr).length} Rechnungen, ${n('angebote')} Angebote.</p>
      <p class="small">Dieser Stand wird als neue Version gespeichert und auf alle Geräte übertragen. Der heutige Stand bleibt im Verlauf erhalten und kann ebenfalls wiederhergestellt werden. Vorhandene Rechnungen behalten ihre Nummer.</p>
      <p class="small"><b>Gespeicherte Rechnungen und Angebote, die nach diesem Stand entstanden sind, bleiben erhalten.</b></p></div>`,
      { ok: 'Wiederherstellen', gefahr: true, eingabe: { label: 'Zur Bestätigung WIEDERHERSTELLEN eingeben', erwartet: 'WIEDERHERSTELLEN' } });
    if (!ok) return;
    try { await jetztSichern('Vor Wiederherstellung einer Version'); await Sync.versionWiederherstellen(v.sha); await laden(); toast('Version wiederhergestellt'); laden2(); } catch (e) { fehlerToast(e); }
  };
  return html`<${Karte} titel="Versionsverlauf" icon="history" untertitel="Jeder Abgleich ist eine Version in Ihrer zentralen Ablage.">
    ${fehler ? html`<p class="small muted">Verlauf nicht verfügbar: ${fehler}</p>` : !l ? html`<p class="small muted">Wird geladen …</p>` : !l.length ? html`<p class="small muted">Noch keine Versionen.</p>` :
      html`<ul class="zahlungen">${l.map((v, i) => html`<li key=${v.sha}><div class="grow"><div class="medium">${zeit(v.zeit)}${i === 0 ? html` <${Badge} ton="ok" ohnePunkt>aktuell<//>` : ''}</div><div class="micro muted">${v.text}</div></div>
        ${i > 0 && html`<button class="btn sm" onClick=${() => wiederherstellen(v)}>Wiederherstellen</button>`}</li>`)}</ul>`}
  <//>`;
}

export function SyncSeite() {
  const s = useStore(Sync.status);
  const { konflikte } = useDaten();
  const [code, setCode] = useState('');
  const k = Sync.konfiguration();
  if (!s.eingerichtet) return html`<div class="seite schmal"><${SeitenKopf} titel="Synchronisierung" untertitel="iPhone und PC mit denselben Daten – kostenlos und verschlüsselt." /><${Einrichten} /></div>`;
  const jetzt = () => Sync.abgleichen().then(r => toast(r && r.unveraendert ? 'Alles aktuell' : 'Abgeglichen')).catch(e => fehlerToast(e, 'Abgleich'));
  const codeZeigen = async () => {
    const w = await dialog({ titel: 'Einrichtungscode erzeugen', start: { pw: '' },
      inhalt: (w2, st) => html`<div class="stack"><p class="small">Der Code enthält die Zugangsdaten, verschlüsselt mit dem Passwort der Ablage. Auf dem neuen Gerät werden Code und Passwort eingegeben.</p>
        <${Text} label="Passwort der Ablage" typ="password" wert=${w2.pw} setze=${x => st({ pw: x })} /></div>`,
      knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Code erzeugen', wert: 'werte', art: 'primary', pruefe: x => !!x.pw }] });
    if (!w) return;
    try { setCode(await Sync.codeErzeugen(w.pw)); } catch (e) { fehlerToast(e.name === 'FalschesPasswort' ? 'Das Passwort ist falsch.' : e); }
  };
  const tokenNeu = async () => {
    const w = await dialog({ titel: 'Zugangsschlüssel erneuern', start: { t: '' },
      inhalt: (w2, st) => html`<div class="stack"><p class="small">Wenn der Schlüssel abgelaufen ist: auf GitHub unter Settings → Developer settings → Fine-grained tokens „Regenerate token“ wählen (oder einen neuen wie bei der Einrichtung erstellen) und hier einfügen. Auf jedem Gerät nötig – oder neuen Einrichtungscode verwenden.</p>
        <${Text} label="Neuer Zugangsschlüssel" typ="password" wert=${w2.t} setze=${x => st({ t: x })} /></div>`,
      knoepfe: [{ text: 'Abbrechen', wert: null }, { text: 'Prüfen und speichern', wert: 'werte', art: 'primary', pruefe: x => !!x.t }] });
    if (!w) return;
    try { await Sync.zugangAendern(w.t); toast('Zugangsschlüssel gespeichert'); jetzt(); } catch (e) { fehlerToast(e); }
  };
  const trennen = async () => {
    if (!await bestaetigen('Synchronisierung auf diesem Gerät beenden?', 'Die Daten bleiben auf diesem Gerät und in der zentralen Ablage erhalten. Dieses Gerät gleicht danach nicht mehr ab.', { ok: 'Beenden', gefahr: true })) return;
    try { await Sync.trennen(); toast('Synchronisierung beendet'); } catch (e) { fehlerToast(e); }
  };
  const ton = s.zustand === 'fehler' ? 'fehler' : s.zustand === 'offline' ? 'warn' : 'ok';
  return html`<div class="seite schmal">
    <${SeitenKopf} titel="Synchronisierung" untertitel="iPhone und PC mit denselben Daten – kostenlos und verschlüsselt.">
      <button class="btn primary" disabled=${s.laeuft} onClick=${jetzt}><${Icon} n="refresh-cw" />Jetzt abgleichen</button>
    <//>
    <div class="stack">
      ${konflikte.length > 0 && html`<${Hinweis} ton="warn"><b>${konflikte.length} Abweichung${konflikte.length > 1 ? 'en' : ''}</b> – auf zwei Geräten wurde dasselbe Feld unterschiedlich geändert. <a href="#/konflikte">Prüfen</a><//>`}
      <${Karte} titel="Status" icon="folder-sync">
        <dl class="daten">
          <dt>Zustand</dt><dd><${Badge} ton=${ton}>${s.text}<//></dd>
          <dt>Letzter Abgleich</dt><dd>${zeit(s.letzter)}</dd>
          <dt>Ausstehende Änderungen</dt><dd>${s.ausstehend}</dd>
          <dt>Dieses Gerät</dt><dd>${s.geraet}</dd>
          <dt>Ablage</dt><dd class="truncate">github.com/${k.owner}/${k.repo} (privat)</dd>
        </dl>
        ${s.fehler && html`<div style="margin-top:var(--s-3)"><${Hinweis} ton="fehler">${s.fehler}${/Zugang|401|abgelaufen/i.test(s.fehler) ? html` – <button class="link" onClick=${tokenNeu}>Zugangsschlüssel erneuern</button>` : ''}<//></div>`}
      <//>
      <${Karte} titel="Weiteres Gerät verbinden" icon="key-round">
        <p class="small">Einrichtungscode erzeugen und auf dem anderen Gerät unter „Synchronisierung → Weiteres Gerät verbinden“ einfügen.</p>
        ${code ? html`<div class="stack eng" style="margin-top:var(--s-3)"><textarea class="eingabe mono" rows="4" readonly value=${code} onFocus=${e => e.target.select()}></textarea>
          <div class="row wrap"><button class="btn sm" onClick=${() => navigator.clipboard.writeText(code).then(() => toast('Kopiert'), () => toast('Bitte manuell kopieren', { ton: 'fehler' }))}><${Icon} n="copy" cls="klein" />Kopieren</button>
            ${navigator.share && html`<button class="btn sm" onClick=${() => navigator.share({ text: code }).catch(() => {})}><${Icon} n="share-2" cls="klein" />Teilen</button>`}
            <button class="btn sm ghost" onClick=${() => setCode('')}>Ausblenden</button></div>
          <p class="micro muted">Der Code ist ohne Passwort nutzlos. Trotzdem nicht öffentlich teilen.</p></div>`
          : html`<div style="margin-top:var(--s-3)"><button class="btn" onClick=${codeZeigen}><${Icon} n="key-round" />Einrichtungscode erzeugen</button></div>`}
      <//>
      <${Verlauf} />
      <${Anleitung} />
      <${Karte} titel="Verwaltung" icon="settings"><div class="row wrap">
        <button class="btn" onClick=${tokenNeu}><${Icon} n="key-round" />Zugangsschlüssel erneuern</button>
        <button class="btn ghost danger" onClick=${trennen}><${Icon} n="log-out" />Auf diesem Gerät beenden</button>
      </div><p class="micro muted" style="margin-top:var(--s-3)">Fine-grained tokens laufen spätestens nach einem Jahr ab. Die App zeigt dann „Abgleich gestört“; alle Daten bleiben auf dem Gerät erhalten.</p><//>
    </div>
  </div>`;
}

/* ---------- Abweichungen (Konflikte) ---------- */
function satzName(k) {
  const r = k.fern || k.lokal || {};
  if (k.store === 'kunden') return r.name;
  if (k.store === 'rechnungen' || k.store === 'angebote') return (r.nr || 'Entwurf') + (r.kunde && r.kunde.name ? ' · ' + r.kunde.name : '');
  if (k.store === 'leistungen') return r.text;
  if (k.store === 'vertraege') return r.nr + ' · ' + (r.bezeichnung || '');
  return k.satzId;
}
const wertText = v => v === undefined || v === null || v === '' ? '(leer)' : typeof v === 'object' ? (Array.isArray(v) ? v.length + ' Einträge' : JSON.stringify(v).slice(0, 80)) : String(v);
const pfadText = p => (p || []).map(x => FELD_TEXT[x] || x).join(' › ') || 'Datensatz';

export function KonflikteSeite() {
  const { konflikte, c } = useDaten();
  const erledigt = id => DB.konfliktLoeschen(id).catch(fehlerToast);
  const meineUebernehmen = async k => {
    try {
      const jetzt = await DB.hole(k.store, k.satzId);
      if (!jetzt) throw new Error('Der Datensatz ist nicht mehr vorhanden.');
      const neu = G.klon(jetzt);
      for (const f of k.felder) {
        if (!f.pfad.length) continue;
        let o = neu; for (const p of f.pfad.slice(0, -1)) { if (o[p] === undefined || typeof o[p] !== 'object') { o = null; break; } o = o[p]; }
        if (!o) continue;
        const last = f.pfad[f.pfad.length - 1];
        if (Array.isArray(o)) { const i = o.findIndex(x => x && x.id === last); if (i >= 0) { if (f.lokal === undefined) o.splice(i, 1); else o[i] = f.lokal; } else if (f.lokal !== undefined) o.push(f.lokal); }
        else if (f.lokal === undefined) delete o[last]; else o[last] = G.klon(f.lokal);
      }
      neu.geaendert = new Date().toISOString();
      await DB.speichere(k.store, neu);
      await erledigt(k.id); toast('Ihre Fassung wurde übernommen');
    } catch (e) { fehlerToast(e); }
  };
  const alsEntwurf = async k => {
    try { const e = G.klon(k.lokal); Object.assign(e, { id: G.uid(), nr: null, festschreibenAngefordert: null, festschreibenFehler: null, festgeschrieben: null, erstellt: new Date().toISOString(), geaendert: new Date().toISOString() });
      await DB.speichere(k.store, e); await erledigt(k.id); toast('Als neuer Entwurf angelegt'); geheZu((k.store === 'rechnungen' ? 'rechnungen/' : 'angebote/') + e.id); } catch (e) { fehlerToast(e); }
  };
  const trotzdemLoeschen = async k => {
    try { const r = await DB.hole(k.store, k.satzId); if (r && r.nr && !r.historisch) throw new Error('Gespeicherte Belege bitte über „Löschen“ in den Papierkorb verschieben.'); await DB.loesche(k.store, k.satzId); await erledigt(k.id); toast('Gelöscht'); } catch (e) { fehlerToast(e); }
  };
  return html`<div class="seite schmal">
    <${SeitenKopf} titel="Abweichungen prüfen" untertitel="Auf zwei Geräten wurde dasselbe unterschiedlich geändert. Nichts ist verloren: Die Daten zeigen die zentrale Fassung, Ihre Fassung ist hier gespeichert." />
    ${!konflikte.length ? html`<${Hinweis} ton="ok">Keine offenen Abweichungen.<//>` : html`<div class="stack">${konflikte.slice().sort((a, b) => b.zeit.localeCompare(a.zeit)).map(k => html`<${Karte} key=${k.id}
      titel=${`${STORE_TEXT[k.store] || k.store}: ${satzName(k) || ''}`} untertitel=${`${zeit(k.zeit)} · dieses Gerät (${k.geraet}) vs. ${k.fernGeraet || 'anderes Gerät'}`}>
      <div class="stack">
        ${k.art === 'festgeschrieben' ? html`<p class="small">Der Beleg wurde auf dem anderen Gerät <b>gespeichert</b>, während er hier noch als Entwurf geändert wurde. Der gespeicherte Stand gilt. Ihre Änderungen können als neuer Entwurf übernommen werden.</p>`
          : k.art === 'fassung' ? html`<p class="small">Der Beleg wurde auf beiden Geräten fast gleichzeitig <b>bearbeitet und gespeichert</b>. Es gilt eine Fassung; Ihre ist hier aufbewahrt und kann als neuer Entwurf übernommen werden.</p>`
          : k.art === 'erhalten' ? html`<p class="small">Dieser <b>gespeicherte</b> Beleg fehlte auf einem Gerät (z. B. nach dem Einspielen eines älteren Stands). Ausgestellte Belege werden nie durch den Abgleich gelöscht – er wurde <b>erhalten</b>. Bitte kurz prüfen.</p>`
          : k.art === 'loeschen' ? html`<p class="small">Der Datensatz wurde auf einem Gerät gelöscht und auf dem anderen geändert. Er wurde zur Sicherheit <b>behalten</b>.</p>`
          : k.art === 'nummerVergeben' ? html`<p class="small">Der Beleg wurde auf einem Gerät <b>endgültig gelöscht</b> und auf dem anderen weiter genutzt. Seine Nummer ist inzwischen an einen neuen Beleg vergeben, deshalb gilt die Löschung. Ihre Fassung ist hier aufbewahrt und kann als neuer Entwurf (mit neuer Nummer beim Speichern) übernommen werden.</p>`
          : k.art === 'papierkorb' ? html`<p class="small">Das Angebot wurde fast gleichzeitig auf einem Gerät <b>in den Papierkorb verschoben</b> und auf dem anderen <b>wiederhergestellt</b>. Es gilt die spätere Aktion. Bei Bedarf unter „Angebote“ erneut verschieben oder im Papierkorb wiederherstellen.</p>`
          : html`<div class="tabelle-wrap"><table class="tabelle kompakt"><thead><tr><th>Feld</th><th>Jetzt gültig</th><th>Ihre Fassung</th></tr></thead>
            <tbody>${k.felder.map(f => html`<tr><td class="muted">${pfadText(f.pfad)}</td><td>${wertText(f.fern)}</td><td>${wertText(f.lokal)}</td></tr>`)}</tbody></table></div>`}
        <div class="row wrap">
          <button class="btn primary" onClick=${() => erledigt(k.id)}><${Icon} n="check" />Gültige Fassung behalten</button>
          ${k.art === 'feld' && html`<button class="btn" onClick=${() => meineUebernehmen(k)}>Meine Fassung übernehmen</button>`}
          ${(k.art === 'festgeschrieben' || k.art === 'fassung' || k.art === 'nummerVergeben') && k.lokal && html`<button class="btn" onClick=${() => alsEntwurf(k)}>Meine Änderungen als neuen Entwurf</button>`}
          ${k.art === 'loeschen' && html`<button class="btn ghost danger" onClick=${() => trotzdemLoeschen(k)}>Doch löschen</button>`}
        </div>
      </div><//>`)}</div>`}
  </div>`;
}
