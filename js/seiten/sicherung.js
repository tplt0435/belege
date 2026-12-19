// Datensicherung: Backup-Datei, PC-Sicherungsordner, Sicherungspunkte, Übernahme aus der bisherigen App
import { html, Icon, useState, useEffect, useStore, geheZu, datum } from '../kern.js';
import { Karte, Hinweis, SeitenKopf, Badge, toast, fehlerToast, bestaetigen, hinweisDialog } from '../ui.js';
import { useDaten, laden } from '../zustand.js';
import * as S from '../sicherung.js';
import * as U from '../uebernahme.js';
const ERSTE_PUNKTE = 3;
import * as A from '../aktionen.js';
import * as Sync from '../sync.js';

// PDF-Archiv: Original-PDFs (ab v2.4 beim Festschreiben) und – auf Wunsch – gesicherte Rekonstruktionen bisheriger Belege
function PdfArchivKarte({ c }) {
  const [lauf, setLauf] = useState(null);
  const belege = [...c.rechnungen, ...c.angebote, ...c.angeboteEntfernt].filter(b => b.nr && !b.historisch);
  const originale = belege.filter(b => b.original).length, gesichert = belege.filter(b => b.rekonstruktion).length;
  const offen = belege.length - originale - gesichert;
  const sichern = async () => {
    const ok = await bestaetigen('Rekonstruktionen sichern?', html`<div class="stack eng"><p>${offen} bisherige Belege haben keine Originaldatei. Die App erzeugt sie aus den gespeicherten Daten neu (bisherige Gestaltung) und legt sie zusätzlich ab.</p>
      <p class="small">Sie werden als <b>„gesicherte Rekonstruktion“</b> gekennzeichnet – nie als Original. Das Firmenlogo stammt aus den aktuellen Einstellungen und kann vom damaligen abweichen. Inhalte, Beträge und Nummern werden nicht verändert.</p></div>`, { ok: 'Sichern' });
    if (!ok) return;
    setLauf({ n: 0, von: offen });
    try { const n = await A.rekonstruktionenSichern((n, von) => setLauf({ n, von })); await laden(); toast(n + ' Rekonstruktionen gesichert'); }
    catch (e) { fehlerToast(e, 'Sichern abgebrochen'); }
    setLauf(null);
  };
  return html`<${Karte} titel="PDF-Archiv" icon="shield-check">
    <div class="stack eng">
      <p class="small">Ab sofort wird beim Festschreiben jeder Rechnung und jedes Angebots das <b>Original-PDF</b> gespeichert – mit SHA-256-Prüfwert, auf diesem Gerät, in der zentralen Ablage und in jeder Backup-Datei. Ohne gesichertes Original wird nicht festgeschrieben.</p>
      <div class="row small"><span class="muted grow">Original-PDFs</span><b>${originale}</b></div>
      <div class="row small"><span class="muted grow">Gesicherte Rekonstruktionen</span><b>${gesichert}</b></div>
      <div class="row small"><span class="muted grow">Bisherige Belege ohne gespeicherte Fassung</span><b>${offen}</b></div>
      ${offen > 0 && html`<p class="micro muted">Für diese Belege gibt es keine Originaldatei. Beim Öffnen entsteht eine Rekonstruktion aus den gespeicherten Daten (Dateiname „…_Rekonstruktion“).</p>
        <div><button class="btn" disabled=${!!lauf} onClick=${sichern}><${Icon} n="history" />${lauf ? `Wird gesichert … ${lauf.n} / ${lauf.von}` : 'Als gesicherte Rekonstruktion ablegen'}</button></div>`}
    </div>
  <//>`;
}

const zeit = iso => iso ? new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–';
const mb = x => (x / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' MB';

// Auswirkungen eines Einspielens/Wiederherstellens im Vergleich zum aktuellen Stand (nur Anzeige – ändert nichts)
function auswirkung(c, st, erstellt) {
  const hat = (store, id) => !!(st[store] || {})[id];
  const fremd = (store, l) => l.filter(x => !hat(store, x.id));
  const alleAng = [...c.angebote, ...c.angeboteEntfernt];
  const tage = erstellt ? Math.floor((Date.now() - new Date(erstellt).getTime()) / 864e5) : null;
  const zahl = r => (r.zahlungen || []).length;
  return {
    tage,
    kunden: fremd('kunden', c.kunden).length,
    leistungen: fremd('leistungen', c.leistungen).length,
    vertraege: fremd('vertraege', c.vertraege).length,
    entwuerfe: fremd('rechnungen', c.rechnungen.filter(r => !r.nr)).length + fremd('angebote', alleAng.filter(a => !a.nr)).length,
    zahlungen: c.rechnungen.filter(r => r.nr && hat('rechnungen', r.id) && zahl(st.rechnungen[r.id]) < zahl(r)).length,
    status: alleAng.filter(a => a.nr && hat('angebote', a.id) && (st.angebote[a.id].status || '') !== (a.status || '')).length,
    papierkorb: c.angeboteEntfernt.filter(a => a.nr).length,
  };
}
function AuswirkungInfo({ w }) {
  const weg = [[w.kunden, 'Kunden'], [w.leistungen, 'Leistungen'], [w.vertraege, 'Verträge'], [w.entwuerfe, 'Entwürfe']].filter(x => x[0] > 0);
  const zurueck = [[w.zahlungen, 'Rechnungen mit erfassten Zahlungen'], [w.status, 'Angebote mit geändertem Status']].filter(x => x[0] > 0);
  return html`<div class="stack eng small">
    ${w.tage !== null && w.tage >= 1 && html`<${Hinweis} ton=${w.tage >= 7 ? 'warn' : 'info'}>Dieser Stand ist <b>${w.tage} ${w.tage === 1 ? 'Tag' : 'Tage'} alt</b>. Alles, was seitdem geändert wurde, geht verloren.<//>`}
    ${weg.length > 0 && html`<div><b>Würde entfernt:</b> ${weg.map(x => x[0] + ' ' + x[1]).join(' · ')}</div>`}
    ${zurueck.length > 0 && html`<div><b>Würde zurückgesetzt:</b> ${zurueck.map(x => x[0] + ' ' + x[1]).join(' · ')}</div>`}
    ${Sync.aktiv() && (weg.length + zurueck.length) > 0 && html`<div class="muted">Das gilt nach dem nächsten Abgleich auf allen Geräten.</div>`}
    <div class="muted">Bleibt immer erhalten: festgeschriebene Rechnungen und Angebote, ihre Nummern und Original-PDFs sowie Papierkorb-Markierungen${w.papierkorb ? ' (' + w.papierkorb + ' Angebote im Papierkorb)' : ''}.</div>
  </div>`;
}

// Einzelne Angebote aus einem Backup oder Sicherungspunkt zurückholen – der restliche Stand bleibt unverändert
async function angeboteAuswaehlen(st, dateien, quelle) {
  const c = (await import('../zustand.js')).ctx();
  const jetzt = new Map([...c.angebote, ...c.angeboteEntfernt].map(a => [a.id, a]));
  const l = Object.values(st.angebote || {}).map(a => {
    const j = jetzt.get(a.id);
    const art = !j ? 'fehlt' : A.imPapierkorb(j) ? 'papierkorb' : (!a.nr && !j.nr && JSON.stringify(a.positionen || []) !== JSON.stringify(j.positionen || [])) ? 'anders' : '';
    return { a, art };
  }).filter(x => x.art).sort((x, y) => String(y.a.datum || '').localeCompare(String(x.a.datum || '')));
  if (!l.length) { hinweisDialog('Nichts wiederherzustellen', 'Alle Angebote aus dieser Sicherung sind bereits vorhanden und nicht im Papierkorb.'); return; }
  const gewaehlt = new Set();
  const TEXT = { fehlt: 'fehlt aktuell', papierkorb: 'im Papierkorb', anders: 'Entwurf weicht ab – wird als Kopie angelegt' };
  const ok = await bestaetigen('Angebote auswählen', html`<div class="stack eng"><p class="small muted">Nur die ausgewählten Angebote werden zurückgeholt; alle anderen Daten bleiben unverändert.</p>
    <ul class="liste auswahl-liste">${l.map(x => html`<li class="listzeile"><label class="row grow" style="gap:var(--s-3)"><input type="checkbox" onChange=${e => e.target.checked ? gewaehlt.add(x.a.id) : gewaehlt.delete(x.a.id)} />
      <span class="grow"><span class="titel">${x.a.nr || 'Entwurf'} · ${(x.a.kunde || {}).name || 'Kein Kunde'}</span><span class="unter small muted"> ${x.a.datum ? datum(x.a.datum) + ' · ' : ''}${TEXT[x.art]}</span></span></label></li>`)}</ul></div>`,
    { ok: 'Wiederherstellen' });
  if (!ok) return;
  const wahl = l.filter(x => gewaehlt.has(x.a.id)).map(x => x.a);
  if (!wahl.length) { toast('Keine Angebote ausgewählt'); return; }
  try {
    const e = await A.angeboteAusStandWiederherstellen(wahl, dateien || [], quelle);
    await laden();
    toast(`${wahl.length} ${wahl.length === 1 ? 'Angebot' : 'Angebote'} wiederhergestellt`);
    return e;
  } catch (err) { fehlerToast(err, 'Wiederherstellung fehlgeschlagen – Daten unverändert'); }
}
export function angeboteAusBackup() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.json,application/json';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    try { const b = S.backupLesen(await f.text()); await angeboteAuswaehlen(b.stand, b.dateien, 'Backup vom ' + zeit(b.erstellt)); } catch (e) { fehlerToast(e); }
  };
  inp.click();
}

export async function backupExportieren() {
  try {
    const f = await S.exportDatei();
    const ok = await A.teilen(f, 'Derletal Backup');
    if (!ok) { toast('Backup abgebrochen – nichts gespeichert', { ton: 'fehler' }); return false; }
    await S.exportBestaetigt(); await laden();
    toast('Backup erstellt: ' + f.name);
    return true;
  } catch (e) { fehlerToast(e, 'Backup fehlgeschlagen'); return false; }
}

export function backupImportieren(nachher) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.json,application/json';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    let b;
    try { b = S.backupLesen(await f.text()); } catch (e) { fehlerToast(e); return; }
    const a = S.anzahl(b.stand);
    const fehlen = await S.fehlendeBelege(b.stand);
    const jetzt = (await import('../zustand.js')).ctx();
    const vorhanden = jetzt.kunden.length + jetzt.rechnungen.length + jetzt.angebote.length > 0;
    if (b.art === 'startdaten' && vorhanden) {
      hinweisDialog('Das ist die Startdaten-Datei', 'Sie enthält nur den Stand der ersten Übernahme aus Excel und ist kein aktuelles Backup. Sie kann nur in eine leere App geladen werden. Ihre Daten bleiben unverändert.');
      return;
    }
    const ok = await bestaetigen(b.art === 'startdaten' ? 'Startdaten laden?' : 'Backup einspielen?', html`<div class="stack eng">
      <p>${S.anzahlText(a)}${b.dateien.length ? ' · ' + b.dateien.length + ' Dokumente' : ''}<br /><span class="small muted">${b.art === 'altbackup' ? 'Backup der bisherigen App' : b.art === 'startdaten' ? 'Startdaten (erste Übernahme)' : 'Derletal-Backup'} vom ${zeit(b.erstellt)}</span></p>
      ${vorhanden && html`<p><b>Alle aktuellen Daten werden durch das Backup ersetzt.</b> Vorher wird automatisch ein Sicherungspunkt angelegt.</p>`}
      ${vorhanden && html`<${AuswirkungInfo} w=${auswirkung(jetzt, b.stand, b.erstellt)} />`}
      ${fehlen.length > 0 && html`<${Hinweis} ton="warn">Im Backup fehlen ${fehlen.length} festgeschriebene Belege: ${fehlen.slice(0, 8).join(', ')}${fehlen.length > 8 ? ' …' : ''}. Ihre Nummern werden trotzdem nie erneut vergeben.${Sync.aktiv() ? ' Da der Abgleich eingerichtet ist, werden sie beim nächsten Abgleich aus der zentralen Ablage zurückgeholt.' : ''}<//>`}
      ${Sync.aktiv() && vorhanden && html`<${Hinweis} ton="info">Die Synchronisierung ist aktiv: Der eingespielte Stand wird anschließend auch auf Ihre anderen Geräte übertragen.<//>`}
    </div>`, { ok: vorhanden ? 'Ersetzen' : 'Einspielen', gefahr: vorhanden, eingabe: vorhanden ? { label: 'Zur Bestätigung ERSETZEN eingeben', erwartet: 'ERSETZEN' } : null });
    if (!ok) return;
    try { await S.einspielen(b); await laden(); toast('Backup eingespielt'); if (nachher) nachher(); } catch (e) { fehlerToast(e, 'Einspielen fehlgeschlagen – Daten unverändert'); }
  };
  inp.click();
}

export function UebernahmeKarte({ kompakt }) {
  const { c, meta } = useDaten();
  const [alt, setAlt] = useState(undefined);
  const [schritt1, setSchritt1] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  useEffect(() => { U.altLesen().then(setAlt).catch(e => { console.warn(e); setAlt(null); }); }, []);
  if (alt === undefined || alt === null) return null;
  const z = U.altZusammenfassung(alt);
  const leer = !c.kunden.length && !c.rechnungen.length && !c.angebote.length;
  if (meta.uebernahme) return kompakt ? null : html`<${Karte} titel="Bisherige App" icon="history"><p class="small">Die Daten der bisherigen App wurden am ${zeit(meta.uebernahme.zeit)} übernommen (${meta.uebernahme.anzahl.kunden} Kunden, ${meta.uebernahme.anzahl.rechnungen} Rechnungen). Die alten Daten bleiben unverändert erhalten; die bisherige App ist weiterhin unter <a href="v1/">/v1/</a> erreichbar.</p><//>`;
  const sichern = async () => {
    try {
      const f = new File([JSON.stringify(alt)], 'Derletal_Bisherige_App_Backup_' + new Date().toISOString().slice(0, 10) + '.json', { type: 'application/json' });
      if (await A.teilen(f, 'Backup bisherige App')) setSchritt1(true);
    } catch (e) { fehlerToast(e); }
  };
  const uebernehmen = async () => {
    setLaeuft(true);
    try { const r = await U.uebernehmen(alt); await laden(); toast(`Übernommen: ${r.kunden} Kunden, ${r.rechnungen} Rechnungen, ${r.angebote} Angebote`); geheZu(''); }
    catch (e) { fehlerToast(e, 'Übernahme nicht möglich – nichts verändert'); } finally { setLaeuft(false); }
  };
  return html`<${Karte} titel="Bisherige Daten gefunden" icon="history" cls="hervorgehoben">
    <div class="stack">
      <p>Auf diesem Gerät liegen Daten der bisherigen App: <b>${z.kunden} Kunden, ${z.leistungen} Leistungen, ${z.rechnungen} Rechnungen, ${z.angebote} Angebote</b>${z.entwuerfe ? `, ${z.entwuerfe} Entwürfe` : ''}${z.dokumente ? `, ${z.dokumente} Dokumente` : ''}.</p>
      <p class="small muted">Die bisherigen Daten werden nur gelesen und nie verändert. Rechnungsnummern, Beträge und Zahlungen werden unverändert übernommen.</p>
      ${!leer ? html`<${Hinweis} ton="warn">In der neuen App sind bereits Daten vorhanden. Die Übernahme ist nur in eine leere App möglich (damit nichts überschrieben wird).<//>` : html`
        <ol class="schritte">
          <li class=${schritt1 ? 'fertig' : ''}><div class="grow"><b>1. Sicherung der bisherigen Daten speichern</b><div class="small muted">Vollständige Datei, z. B. in „Dateien“ / iCloud Drive bzw. im Download-Ordner.</div></div>
            <button class=${'btn sm ' + (schritt1 ? '' : 'primary')} onClick=${sichern}><${Icon} n=${schritt1 ? 'check' : 'download'} cls="klein" />${schritt1 ? 'Gespeichert' : 'Sicherung speichern'}</button></li>
          <li><div class="grow"><b>2. In die neue App übernehmen</b><div class="small muted">Danach wird alles automatisch geprüft und ein Sicherungspunkt angelegt.</div></div>
            <button class="btn sm primary" disabled=${!schritt1 || laeuft} onClick=${uebernehmen}><${Icon} n="arrow-right" cls="klein" />Übernehmen</button></li>
        </ol>`}
    </div>
  <//>`;
}

export function SicherungSeite() {
  const { c, meta } = useDaten();
  const s = useStore(Sync.status);
  const [liste, setListe] = useState([]);
  const [alle, setAlle] = useState(false);   // zunächst nur die drei neuesten Sicherungspunkte
  const [speicher, setSpeicher] = useState(null);
  const [ordner, setOrdner] = useState(null);
  const [ordnerInfo, setOrdnerInfo] = useState({});
  const neuLaden = async () => {
    setListe(await S.liste());
    if (S.ordnerMoeglich()) { const h = await S.ordner(); setOrdner(h || null); setOrdnerInfo({ letzte: await (await import('../speicher.js')).lokal('ordnerLetzte'), recht: h ? await S.ordnerRecht(h, false) : null }); }
  };
  useEffect(() => {
    neuLaden();
    (async () => {
      const o = { persist: null };
      if (navigator.storage && navigator.storage.persisted) o.persist = await navigator.storage.persisted();
      if (navigator.storage && navigator.storage.estimate) { try { const e = await navigator.storage.estimate(); o.usage = e.usage; o.quota = e.quota; } catch (e) { /* nicht verfügbar */ } }
      setSpeicher(o);
    })();
  }, [meta.aenderungen, c.rechnungen.length]);
  const wiederherstellen = async r => {
    const fehlen = await S.fehlendeBelege(S.punktStand(r));
    const ok = await bestaetigen('Sicherungspunkt wiederherstellen?', html`<div class="stack eng"><p>Stand vom <b>${zeit(r.erstellt)}</b><br /><span class="small muted">${S.anzahlText(r.anzahl)}</span></p>
      <p class="small">Der aktuelle Stand wird vorher als Sicherungspunkt gespeichert und kann ebenfalls wiederhergestellt werden.</p>
      <${AuswirkungInfo} w=${auswirkung(c, S.punktStand(r), r.erstellt)} />
      ${fehlen.length > 0 && html`<${Hinweis} ton="warn">Diese festgeschriebenen Belege sind im Sicherungspunkt nicht enthalten und würden entfernt: ${fehlen.join(', ')}. Ihre Nummern werden nie erneut vergeben.${Sync.aktiv() ? ' Da der Abgleich eingerichtet ist, werden sie beim nächsten Abgleich aus der zentralen Ablage zurückgeholt.' : ''}<//>`}
      ${Sync.aktiv() && html`<${Hinweis}>Der wiederhergestellte Stand wird auch auf Ihre anderen Geräte übertragen.<//>`}</div>`,
      { ok: 'Wiederherstellen', gefahr: true, eingabe: { label: 'Zur Bestätigung WIEDERHERSTELLEN eingeben', erwartet: 'WIEDERHERSTELLEN' } });
    if (!ok) return;
    try { await S.wiederherstellen(r.id); await laden(); toast('Stand vom ' + zeit(r.erstellt) + ' wiederhergestellt'); neuLaden(); } catch (e) { fehlerToast(e, 'Wiederherstellung fehlgeschlagen – Daten unverändert'); }
  };
  const ordnerWaehlen = async () => { try { await S.ordnerWaehlen(); const n = await S.inOrdnerSichern(true); await laden(); toast('Gesichert: ' + n); neuLaden(); } catch (e) { if (e.name !== 'AbortError') fehlerToast(e); } };
  const ordnerJetzt = async () => { try { const n = await S.inOrdnerSichern(true); await laden(); toast('Gesichert: ' + n); neuLaden(); } catch (e) { fehlerToast(e); } };
  const ant = speicher && speicher.quota ? Math.min(100, speicher.usage / speicher.quota * 100) : 0;
  return html`<div class="seite schmal">
    <${SeitenKopf} titel="Datensicherung" untertitel="Jede Änderung wird sofort dauerhaft auf diesem Gerät gespeichert. Zusätzlich schützen diese Sicherungen vor Verlust." />
    <div class="stack">
      <${UebernahmeKarte} />
      <${Karte} titel="Zentrale Ablage (Synchronisierung)" icon="folder-sync" aktionen=${html`<a class="btn sm" href="#/sync">${s.eingerichtet ? 'Details' : 'Einrichten'}</a>`}>
        ${s.eingerichtet ? html`<p class="small">Alle Daten liegen zusätzlich verschlüsselt in Ihrem privaten GitHub-Repository. Jede Änderung ist dort eine eigene Version und kann unter „Synchronisierung → Versionsverlauf“ wiederhergestellt werden.</p>
          <p class="small muted">Letzter Abgleich: ${zeit(s.letzter)}${s.ausstehend ? ' · ' + s.ausstehend + ' Änderungen ausstehend' : ''}</p>`
          : html`<p class="small">Nicht eingerichtet. Mit der Synchronisierung liegen Ihre Daten verschlüsselt auch außerhalb dieses Geräts (kostenlos) und stehen auf iPhone und PC bereit.</p>`}
      <//>
      <${Karte} titel="Backup-Datei" icon="file-down">
        <div class="stack">
          <p class="small">Vollständige Sicherung aller Daten inkl. Logo, Einstellungen, Zahlungen und Original-Dokumente als eine Datei. Auf dem iPhone über „Teilen → In Dateien sichern“, am PC als Download. Die App speichert nie selbst in iCloud.</p>
          <div class="row small"><span class="muted grow">Letztes Backup</span><b>${meta.letztesBackup ? zeit(meta.letztesBackup) : 'noch keins'}</b></div>
          <div class="row small"><span class="muted grow">Änderungen seitdem</span><b>${meta.aenderungen}</b></div>
          <div class="row wrap"><button class="btn primary" onClick=${async () => { await backupExportieren(); neuLaden(); }}><${Icon} n="download" />Backup jetzt erstellen</button>
            <button class="btn" onClick=${() => backupImportieren(neuLaden)}><${Icon} n="upload" />Backup einspielen</button>
            <button class="btn ghost" onClick=${angeboteAusBackup}><${Icon} n="archive-restore" />Einzelne Angebote aus Backup</button></div>
          <p class="micro muted">Auch Backups der bisherigen App (Derletal_Backup_…json) können eingespielt werden.</p>
        </div>
      <//>
      <${PdfArchivKarte} c=${c} />
      ${S.ordnerMoeglich() && html`<${Karte} titel="Sicherungsordner am PC" icon="folder-open">
        <div class="stack">
          <p class="small">Am PC (Chrome/Edge) legt die App automatisch einmal täglich eine Backup-Datei in einem Ordner Ihrer Wahl ab – z. B. in einem OneDrive- oder USB-Ordner.</p>
          ${ordner ? html`<div class="row small"><span class="muted grow">Ordner</span><b>${ordner.name}</b></div><div class="row small"><span class="muted grow">Letzte Sicherung</span><b>${zeit(ordnerInfo.letzte)}</b></div>
            ${ordnerInfo.recht !== 'granted' && html`<${Hinweis} ton="warn">Der Browser fragt nach dem Neustart erneut nach dem Zugriff. Bitte „Jetzt sichern“ antippen und „Bei jedem Besuch erlauben“ wählen.<//>`}
            <div class="row wrap"><button class="btn primary" onClick=${ordnerJetzt}><${Icon} n="folder-sync" />Jetzt sichern</button><button class="btn" onClick=${ordnerWaehlen}>Anderen Ordner wählen</button><button class="btn ghost" onClick=${async () => { await S.ordnerEntfernen(); neuLaden(); }}>Entfernen</button></div>`
            : html`<div><button class="btn primary" onClick=${ordnerWaehlen}><${Icon} n="folder-open" />Ordner wählen</button></div>`}
        </div>
      <//>`}
      <${Karte} titel="Automatische Sicherungspunkte" icon="history" untertitel=${`Auf diesem Gerät · die letzten ${S.MAX_NEUESTE} sowie einer je Tag für ${S.TAGE} Tage`}>
        ${liste.length ? html`<ul class="zahlungen">${(alle ? liste : liste.slice(0, ERSTE_PUNKTE)).map((r, i) => html`<li key=${r.id}><div class="grow"><div class="medium">${zeit(r.erstellt)}${i === 0 ? html` <${Badge} ton="ok" ohnePunkt>aktuell<//>` : ''}</div><div class="micro muted">${r.anlass} · ${S.anzahlText(r.anzahl)}</div></div>
          ${i > 0 && html`<button class="btn sm ghost" title="Einzelne Angebote aus diesem Stand zurückholen" onClick=${() => angeboteAuswaehlen(S.punktStand(r), [], 'Sicherungspunkt vom ' + zeit(r.erstellt))}>Angebote …</button><button class="btn sm" onClick=${() => wiederherstellen(r)}>Wiederherstellen</button>`}</li>`)}</ul>` : html`<p class="small muted">Noch kein Sicherungspunkt – er entsteht automatisch nach der ersten Änderung.</p>`}
        ${liste.length > ERSTE_PUNKTE && html`<div class="mehr-anzeigen"><button class="btn sm ghost" aria-expanded=${alle} onClick=${() => setAlle(!alle)}>
          <${Icon} n=${alle ? 'chevron-up' : 'chevron-down'} cls="klein" />${alle ? 'Weniger anzeigen' : `Weitere anzeigen (${liste.length - ERSTE_PUNKTE})`}</button></div>`}
        <p class="micro muted" style="margin-top:var(--s-3)">Schützen nicht bei Verlust des Geräts – dafür die zentrale Ablage oder eine Backup-Datei.</p>
      <//>
      <${Karte} titel="Speicher auf diesem Gerät" icon="database-backup">
        ${speicher && html`<div class="stack eng">
          ${speicher.usage != null && html`<div class="row small"><span class="muted grow">Belegt</span><b>${mb(speicher.usage)}${speicher.quota ? ' von ' + mb(speicher.quota) : ''}</b></div>
            ${speicher.quota ? html`<div class="balken"><span style=${`width:${Math.max(1, ant)}%`}></span></div>` : ''}`}
          <p class="small muted">${speicher.persist ? 'Dauerhafter Speicher ist aktiv – der Browser löscht die Daten nicht bei Speicherknappheit.' : 'Der Browser könnte die Daten bei Speicherknappheit löschen. Darum: Synchronisierung oder regelmäßig Backup.'}</p>
          <div class="row small"><span class="muted grow">Inhalt</span><span>${c.kunden.length} Kunden · ${c.leistungen.length} Leistungen · ${c.rechnungen.length} Rechnungen · ${c.angebote.length} Angebote · ${c.vertraege.length} Verträge</span></div>
        </div>`}
      <//>
    </div>
  </div>`;
}
