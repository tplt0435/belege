// App-Rahmen: Seitenleiste (PC), Kopfzeile, Tab-Leiste (iPhone), Router, Start.
import { html, render, Icon, useState, useEffect, useRef, useRoute, useStore, passt, geheZu, euro, initialen, tageZwischen } from './kern.js';
import { app, wendeThemeAn, setzeTheme, DialogRahmen, Toasts, Befehlspalette, Menue, toast, fehlerToast, allesSpeichern, haptik } from './ui.js';
import { daten, starten as datenStarten, laden } from './zustand.js';
import * as Sync from './sync.js';
import * as Sicherung from './sicherung.js';
import * as A from './aktionen.js';
import * as G from './geschaeft.js';
import { Uebersicht } from './seiten/uebersicht.js';
import { RechnungenListe, RechnungSeite } from './seiten/rechnungen.js';
import { AngeboteListe, AngebotSeite } from './seiten/angebote.js';
import { BelegEditor } from './seiten/beleg.js';
import { VertraegeListe, VertragSeite } from './seiten/vertraege.js';
import { KundenListe, KundeSeite } from './seiten/kunden.js';
import { ObjekteListe, ObjektSeite } from './seiten/objekte.js';
import { Leistungen } from './seiten/leistungen.js';
import { Einstellungen } from './seiten/einstellungen.js';
import { SicherungSeite } from './seiten/sicherung.js';
import { SyncSeite, KonflikteSeite } from './seiten/sync.js';
import { ImportSeite } from './seiten/import.js';
import { Hilfe, Mehr, Willkommen } from './seiten/sonstige.js';
import { PapierkorbSeite } from './seiten/papierkorb.js';
import { neu, NEU } from './neu.js';
import { SquircleFlaeche } from './squircle.js';

wendeThemeAn(app.get().theme);

export const NAV = [
  { gruppe: 'Übersicht', eintraege: [{ pfad: '', text: 'Übersicht', icon: 'house' }] },
  { gruppe: 'Verkauf', eintraege: [{ pfad: 'rechnungen', text: 'Rechnungen', icon: 'receipt-euro', zaehler: true }, { pfad: 'angebote', text: 'Angebote', icon: 'file-pen-line' }, { pfad: 'vertraege', text: 'Verträge', icon: 'repeat' }] },
  { gruppe: 'Stammdaten', eintraege: [{ pfad: 'kunden', text: 'Kunden', icon: 'users' }, { pfad: 'objekte', text: 'Objekte', icon: 'building-2' }, { pfad: 'leistungen', text: 'Leistungen & Preise', icon: 'list' }] },
  { gruppe: 'System', eintraege: [{ pfad: 'einstellungen', text: 'Einstellungen', icon: 'settings' }, { pfad: 'sicherung', text: 'Datensicherung', icon: 'database-backup' }, { pfad: 'papierkorb', text: 'Papierkorb', icon: 'trash-2' }, { pfad: 'sync', text: 'Synchronisierung', icon: 'folder-sync' }, { pfad: 'hilfe', text: 'Hilfe', icon: 'circle-help' }] },
];
const ALLE = NAV.flatMap(g => g.eintraege);

/* ---------- Routen ---------- */
const c = () => daten.get().c;
const belegTitel = (liste, id, leer) => { const b = c()[liste].find(x => x.id === id); return b ? (b.nr || leer) : leer; };
const ROUTEN = [
  ['', () => html`<${Uebersicht} />`, () => ({ titel: 'Übersicht' })],
  ['rechnungen', () => html`<${RechnungenListe} />`, () => ({ titel: 'Rechnungen' })],
  ['rechnungen/import', () => html`<${ImportSeite} art="pdf" />`, () => ({ titel: 'Rechnungen importieren', brot: [['rechnungen', 'Rechnungen']], zurueck: 'rechnungen' })],
  ['rechnungen/scan', () => html`<${ImportSeite} art="scan" />`, () => ({ titel: 'Rechnung scannen', brot: [['rechnungen', 'Rechnungen']], zurueck: 'rechnungen' })],
  ['rechnungen/:id', p => html`<${RechnungSeite} id=${p.id} key=${p.id} />`, p => ({ titel: belegTitel('rechnungen', p.id, 'Rechnungsentwurf'), brot: [['rechnungen', 'Rechnungen']], zurueck: 'rechnungen' })],
  ['rechnungen/:id/bearbeiten', p => html`<${BelegEditor} typ="RE" id=${p.id} modus="bearbeiten" key=${'b' + p.id} />`, p => ({ titel: 'Bearbeiten', brot: [['rechnungen', 'Rechnungen']], zurueck: 'rechnungen/' + p.id })],
  ['angebote', () => html`<${AngeboteListe} />`, () => ({ titel: 'Angebote' })],
  ['angebote/:id', p => html`<${AngebotSeite} id=${p.id} key=${p.id} />`, p => ({ titel: belegTitel('angebote', p.id, 'Angebotsentwurf'), brot: [['angebote', 'Angebote']], zurueck: 'angebote' })],
  ['angebote/:id/bearbeiten', p => html`<${BelegEditor} typ="ANG" id=${p.id} modus="bearbeiten" key=${'b' + p.id} />`, p => ({ titel: 'Bearbeiten', brot: [['angebote', 'Angebote']], zurueck: 'angebote/' + p.id })],
  ['vertraege', () => html`<${VertraegeListe} />`, () => ({ titel: 'Verträge' })],
  ['vertraege/:id', p => html`<${VertragSeite} id=${p.id} key=${p.id} />`, p => ({ titel: (c().vertraege.find(v => v.id === p.id) || {}).nr || 'Vertrag', brot: [['vertraege', 'Verträge']], zurueck: 'vertraege' })],
  ['kunden', () => html`<${KundenListe} />`, () => ({ titel: 'Kunden' })],
  ['kunden/:id', p => html`<${KundeSeite} id=${p.id} key=${p.id} />`, p => ({ titel: (c().kunden.find(k => k.id === p.id) || {}).name || 'Kunde', brot: [['kunden', 'Kunden']], zurueck: 'kunden' })],
  ['objekte', () => html`<${ObjekteListe} />`, () => ({ titel: 'Objekte' })],
  ['objekte/:id', p => html`<${ObjektSeite} id=${p.id} key=${p.id} />`, p => ({ titel: (G.objektVon(c(), p.id) || {}).bezeichnung || 'Objekt', brot: [['objekte', 'Objekte']], zurueck: 'objekte' })],
  ['leistungen', () => html`<${Leistungen} />`, () => ({ titel: 'Leistungen & Preise', zurueck: 'mehr' })],
  ['einstellungen', () => html`<${Einstellungen} />`, () => ({ titel: 'Einstellungen', zurueck: 'mehr' })],
  ['sicherung', () => html`<${SicherungSeite} />`, () => ({ titel: 'Datensicherung', zurueck: 'mehr' })],
  ['papierkorb', () => html`<${PapierkorbSeite} />`, () => ({ titel: 'Papierkorb', zurueck: 'mehr' })],
  ['sync', () => html`<${SyncSeite} />`, () => ({ titel: 'Synchronisierung', zurueck: 'mehr' })],
  ['konflikte', () => html`<${KonflikteSeite} />`, () => ({ titel: 'Abweichungen prüfen', brot: [['sync', 'Synchronisierung']], zurueck: 'sync' })],
  ['hilfe', () => html`<${Hilfe} />`, () => ({ titel: 'Hilfe', zurueck: 'mehr' })],
  ['mehr', () => html`<${Mehr} nav=${NAV} />`, () => ({ titel: 'Mehr' })],
  ['willkommen', () => html`<${Willkommen} />`, () => ({ titel: 'Willkommen' })],
];
function finde(pfad) {
  for (const [m, seite, meta] of ROUTEN) {
    const p = passt(m, pfad);
    if (p) return { seite: seite(p), meta: { brot: [], ...meta(p) }, basis: m.split('/')[0], muster: m };
  }
  return { seite: html`<div class="seite">Seite nicht gefunden. <a href="#/">Zur Übersicht</a></div>`, meta: { titel: 'Nicht gefunden', brot: [] }, basis: '' };
}

/* ---------- Abgleich-Anzeige ---------- */
function SyncAnzeige({ kompakt }) {
  const s = useStore(Sync.status);
  const { meta } = useStore(daten);
  let ton = 'ok', text = 'Auf diesem Gerät gespeichert', icon = 'check';
  if (!s.eingerichtet) { ton = 'neutral'; text = 'Nur auf diesem Gerät'; icon = 'cloud-off'; }
  else if (s.konflikte) { ton = 'warn'; text = s.konflikte + ' Abweichung' + (s.konflikte > 1 ? 'en' : '') + ' prüfen'; icon = 'triangle-alert'; }
  else if (s.zustand === 'laeuft') { ton = 'info'; text = 'Wird abgeglichen …'; icon = 'refresh-cw'; }
  else if (s.zustand === 'offline') { ton = 'warn'; text = 'Offline' + (s.ausstehend ? ' · ' + s.ausstehend + ' ausstehend' : ''); icon = 'wifi-off'; }
  else if (s.zustand === 'fehler') { ton = 'fehler'; text = 'Abgleich gestört'; icon = 'cloud-off'; }
  else if (s.ausstehend) { ton = 'info'; text = s.ausstehend + ' Änderung' + (s.ausstehend > 1 ? 'en' : '') + ' ausstehend'; icon = 'cloud-upload'; }
  else { ton = 'ok'; text = 'Abgeglichen' + (s.letzter ? ' · ' + new Date(s.letzter).toTimeString().slice(0, 5) : ''); icon = 'cloud-check'; }
  const titel = s.eingerichtet ? (s.fehler ? 'Fehler: ' + s.fehler : 'Gerät: ' + s.geraet) : 'Synchronisierung ist nicht eingerichtet';
  return html`<a class=${'sync ton-' + ton + (kompakt ? ' kompakt' : '')} href=${s.konflikte ? '#/konflikte' : '#/sync'} title=${titel}>
    <span class=${'sync-icon' + (s.zustand === 'laeuft' ? ' dreht' : '')}><${Icon} n=${icon} cls="klein" /></span><span class="text">${text}</span></a>`;
}

/* ---------- Datensicherung (kleines Symbol neben der Abgleich-Anzeige) ---------- */
const BACKUP_TAGE = 14, BACKUP_AENDERUNGEN = 30;
export function backupHinweis(k, meta, s) {
  const tage = meta.letztesBackup ? tageZwischen(meta.letztesBackup.slice(0, 10), globalThis.Logik.heute()) : null;
  const faellig = !s.eingerichtet && !!(k.kunden.length || k.rechnungen.length) && (tage === null || tage >= BACKUP_TAGE || meta.aenderungen >= BACKUP_AENDERUNGEN);
  const text = !faellig ? 'Datensicherung' : tage === null ? 'Datensicherung – noch keine externe Sicherung' : `Datensicherung – letztes Backup vor ${tage} Tagen, ${meta.aenderungen || 0} Änderungen seitdem`;
  return { faellig, text };
}
function BackupKnopf() {
  const s = useStore(Sync.status);
  const { c: k, meta } = useStore(daten);
  const b = backupHinweis(k, meta, s);
  return html`<a class=${'btn ghost icon-only backup-knopf' + (b.faellig ? ' faellig' : '')} href="#/sicherung" aria-label=${b.text} title=${b.text}>
    <${Icon} n="database-backup" />${b.faellig && html`<span class="punkt" aria-hidden="true"></span>`}</a>`;
}

function SpeicherAnzeige() {
  const { speichern } = useStore(app);
  const [sichtbar, setSichtbar] = useState(false);
  useEffect(() => {
    if (!speichern.text) return;
    setSichtbar(true);
    if (speichern.art === 'ok') { const t = setTimeout(() => setSichtbar(false), 2500); return () => clearTimeout(t); }
  }, [speichern.zeit, speichern.text]);
  if (!speichern.text || !sichtbar) return null;
  return html`<span class=${'speicher-status ' + speichern.art} role="status"><${Icon} n=${speichern.art === 'ok' ? 'check' : speichern.art === 'fehler' ? 'circle-alert' : speichern.art === 'warn' ? 'info' : 'refresh-cw'} cls="klein" />${speichern.text}</span>`;
}

/* ---------- Seitenleiste ---------- */
// Wandernde Glaskapsel unter dem gewählten Menüpunkt (misst den aktiven Link; ohne Messung bleibt die statische Hervorhebung)
function useNavAnzeiger(basis) {
  const nav = useRef(null), anz = useRef(null);
  useEffect(() => {
    const n = nav.current, a = anz.current; if (!n || !a) return;
    const setze = () => {
      const l = n.querySelector('.nav-link[aria-current="page"]');
      if (!l || !l.offsetHeight) { n.classList.remove('mit-anzeiger'); return; }
      a.style.height = l.offsetHeight + 'px'; a.style.transform = `translateY(${l.offsetTop}px)`;
      n.classList.add('mit-anzeiger');
      if (!n.classList.contains('anzeiger-bereit')) requestAnimationFrame(() => requestAnimationFrame(() => n.classList.add('anzeiger-bereit')));
    };
    setze();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(setze) : null; ro && ro.observe(n);
    return () => ro && ro.disconnect();
  }, [basis]);
  return { nav, anz };
}
function Seitenleiste({ basis, ueberfaellig }) {
  const { theme } = useStore(app);
  const { c: k } = useStore(daten);
  const { nav, anz } = useNavAnzeiger(basis);
  return html`<aside class="sidebar" aria-label="Hauptnavigation">
    <a class="marke" href="#/" aria-label="Derletal – Übersicht"><img class="marke-lang logo-hell" src="assets/logo-hell.png" alt="Derletal Gebäudereinigung" /><img class="marke-lang logo-dunkel" src="assets/logo-dunkel.png" alt="Derletal Gebäudereinigung" /><span class="marke-kurz"><img class="logo-hell" src="assets/marke-hell.png" alt="" /><img class="logo-dunkel" src="assets/marke-dunkel.png" alt="" /></span></a>
    <nav ref=${nav}><span class="nav-anzeiger" ref=${anz} aria-hidden="true"></span>${NAV.map(g => html`<div class="nav-gruppe caps" key=${g.gruppe}>${g.gruppe === 'Übersicht' ? '' : g.gruppe}</div>
      ${g.eintraege.map(e => html`<a class="nav-link" href=${'#/' + e.pfad} key=${e.pfad} title=${e.text}
        aria-current=${basis === e.pfad ? 'page' : undefined}><${Icon} n=${e.icon} /><span class="text">${e.text}</span>
        ${e.zaehler && ueberfaellig > 0 && html`<span class="zaehler" title=${ueberfaellig + ' überfällig'}>${ueberfaellig}</span>`}</a>`)}`)}
    </nav>
    <div class="sidebar-fuss">
      <${SyncAnzeige} />
      <${Menue} ausrichtung="oben" knopf=${({ umschalten }) => html`<button class="benutzer" onClick=${umschalten} aria-label="Menü">
        <span class="avatar rund">${initialen(k.einst.firma.inhaber || k.einst.firma.name || 'D')}</span><span class="text grow"><span class="medium truncate" style="display:block">${k.einst.firma.inhaber || k.einst.firma.name || 'Derletal'}</span><span class="micro muted truncate" style="display:block">${k.einst.firma.inhaber ? (k.einst.firma.name || '') : (k.einst.firma.name ? 'Darstellung & Einstellungen' : 'Unternehmensdaten fehlen')}</span></span><${Icon} n="chevron-down" cls="klein subtle" /></button>`}>
        <div class="caps">Erscheinungsbild</div>
        ${[['hell', 'Hell', 'sun'], ['dunkel', 'Dunkel', 'moon'], ['system', 'Wie System', 'monitor']].map(([t, txt, ic]) => html`<button onClick=${() => setzeTheme(t)}><${Icon} n=${ic} />${txt}${theme === t && html`<span style="margin-left:auto;color:var(--primary)"><${Icon} n="check" cls="klein" /></span>`}</button>`)}
        <hr /><button onClick=${() => geheZu('einstellungen')}><${Icon} n="settings" />Einstellungen</button><button onClick=${() => geheZu('sicherung')}><${Icon} n="database-backup" />Datensicherung</button>
      <//>
    </div>
  </aside>`;
}

function Kopfzeile({ meta, gescrollt }) {
  const dunkel = document.documentElement.dataset.theme === 'dark';
  return html`<header class=${'topbar' + (gescrollt ? ' gescrollt' : '')}>
    <div class="brotkrumen">${meta.brot.map(([p, t]) => html`<a href=${'#/' + p}>${t}</a><${Icon} n="chevron-right" cls="klein subtle" />`)}<span class="aktuell truncate">${meta.titel}</span></div>
    <span class="spacer"></span>
    <${SpeicherAnzeige} />
    <button class="suche-knopf" onClick=${() => app.set({ palette: true })}><${Icon} n="search" cls="klein" />Suchen …<span class="kbd">Strg K</span></button>
    <${BackupKnopf} />
    <button class="btn ghost icon-only" aria-label=${dunkel ? 'Hell darstellen' : 'Dunkel darstellen'} title="Hell/Dunkel" onClick=${() => setzeTheme(dunkel ? 'hell' : 'dunkel')}><${Icon} n=${dunkel ? 'sun' : 'moon'} /></button>
    <${Menue} knopf=${({ umschalten }) => html`<button class="btn primary" onClick=${umschalten}><${Icon} n="plus" />Neu<${Icon} n="chevron-down" cls="klein" /></button>`}>
      ${NEU.map(([a, t, ic]) => html`<button onClick=${() => neu(a)}><${Icon} n=${ic} />${t}</button>`)}
      <hr /><button onClick=${() => neu('import')}><${Icon} n="upload" />Rechnungs-PDF importieren</button>
    <//>
  </header>`;
}

function MobilKopf({ meta, gescrollt, grosserTitel, titelSichtbar }) {
  return html`<header class=${'mobilkopf' + (gescrollt ? ' gescrollt' : '') + (grosserTitel ? ' grosser-titel' : '') + (titelSichtbar ? ' titel-sichtbar' : '')}>
    ${meta.zurueck != null ? html`<a class="btn ghost icon-only zurueck" href=${'#/' + meta.zurueck} aria-label="Zurück"><${Icon} n="chevron-left" cls="gross" /></a>` : html`<span class="mobil-marke"><img class="logo-hell" src="assets/marke-hell.png" alt="" /><img class="logo-dunkel" src="assets/marke-dunkel.png" alt="" /></span>`}
    <div class="titel truncate">${meta.titel}</div>
    <${SpeicherAnzeige} />
    <${SyncAnzeige} kompakt />
    <${BackupKnopf} />
    <button class="btn ghost icon-only" aria-label="Suchen" onClick=${() => app.set({ palette: true })}><${Icon} n="search" /></button>
  </header>`;
}
const TABS = [['', 'Übersicht', 'house'], ['rechnungen', 'Rechnungen', 'receipt-euro'], ['angebote', 'Angebote', 'file-pen-line'], ['kunden', 'Kunden', 'users'], ['mehr', 'Mehr', 'ellipsis']];
// Aktiver Menüpunkt folgt immer der tatsächlich geöffneten Seite (auch bei direkt geöffneten Unterseiten);
// alles, was nicht in den ersten vier liegt, gehört zu „Mehr“.
export const tabIndex = basis => { const i = TABS.findIndex(t => t[0] === basis); return i >= 0 && i < 4 ? i : 4; };
function TabLeiste({ basis, ueberfaellig }) {
  const aktiv = tabIndex(basis);
  // dezentes haptisches Signal nur, wo der Browser es wirklich anbietet (iOS/Safari: nicht vorhanden → nichts)
  const tippen = i => { if (i !== aktiv) haptik('auswahl'); };
  // Flüssige Hervorhebung (Liquid Glass): Die Glaslinse gleitet per CSS-Übergang zum neuen Tab und dehnt sich dabei
  // kurz in Laufrichtung – wie ein Tropfen, der mitgezogen wird. Nur transform; bei reduzierter Bewegung entfällt die Dehnung.
  const linse = useRef(), vorher = useRef(aktiv);
  useEffect(() => {
    const el = linse.current, von = vorher.current; vorher.current = aktiv;
    if (!el || von === aktiv || typeof el.animate !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const weite = Math.min(Math.abs(aktiv - von), 3), sx = 1 + .1 + .04 * weite, sy = 1 - .06 - .01 * weite;
    el.animate([{ transform: 'none' }, { transform: `scale(${sx}, ${sy})`, offset: .38 }, { transform: 'none' }], { duration: 460, easing: 'cubic-bezier(.32, .72, 0, 1)' });
  }, [aktiv]);
  return html`<nav class="tabbar" aria-label="Hauptnavigation">
    <div class="tabbar-leiste" style=${'--aktiv:' + aktiv}>
      <span class="tabbar-glas" aria-hidden="true"><${SquircleFlaeche} radius=${999} cls="tabbar-glas-form" clip=${true} /></span>
      <${SquircleFlaeche} radius=${999} cls="tabbar-flaeche" />
      <span class="tabbar-anzeiger" aria-hidden="true"><span class="tabbar-linse" ref=${linse}><${SquircleFlaeche} radius=${999} cls="tabbar-anzeiger-flaeche" /></span></span>
      ${TABS.map(([pfad, text, icon], i) => html`<a key=${pfad || 'start'} href=${'#/' + pfad} aria-current=${i === aktiv ? 'page' : undefined} onClick=${() => tippen(i)}>
        <span class="tab-icon"><${Icon} n=${icon} />${pfad === 'rechnungen' && ueberfaellig > 0 && html`<span class="punkt" aria-label=${ueberfaellig + ' überfällig'}></span>`}</span>
        <span class="tab-text">${text}</span></a>`)}
    </div>
  </nav>`;
}

/* ---------- Startbild: Logo-Swoosh (nur beim Kaltstart, d. h. beim Laden der Seite – nie bei Seitenwechseln) ----------
   Das volle Logo ist kurz zu sehen; sobald die App bereit ist, folgt EINE durchgehende Bewegung: Das Logo gleitet auf
   einer leicht gebogenen Bahn in die Ecke oben links und wird dabei kleiner, die Wortmarke blendet aus, und nur das
   Symbol landet deckungsgleich auf dem Logo der Kopfzeile (Tablet: Seitenleiste). Am Desktop, wo die Seitenleiste das
   ganze Logo zeigt, landet das ganze Logo dort. Ab Beginn der Bewegung ist die App bedienbar (keine Wartezeit).
   Umsetzung ohne Bibliothek: Web Animations API, nur transform/opacity; die Bahn folgt einer kritisch gedämpften
   Feder (kein Überschwingen), X etwas schneller als Y – daraus entsteht der Bogen. Reduzierte Bewegung: nur Ausblenden. */
const START_MINDEST = 450;   // ms ab Seitenaufruf: volles Logo kurz wahrnehmbar (Einblenden dauert 320 ms) – nur bei sehr schnellem Start greift diese Untergrenze
const START_FLUG = 820;      // ms Dauer der Bewegung (seltener Moment beim Kaltstart; ab Beginn ist die App bedienbar)
// kritisch gedämpfte Feder, auf 0…1 normiert (ω = Steifigkeit in 1/s)
const feder = (w, t, T) => (1 - (1 + w * t) * Math.exp(-w * t)) / (1 - (1 + w * T) * Math.exp(-w * T));
function startZiel() {
  const kandidaten = [['.mobil-marke img', 'symbol'], ['.sidebar .marke-kurz img', 'symbol'], ['.sidebar .marke img.marke-lang', 'logo']];
  for (const [sel, art] of kandidaten) for (const el of document.querySelectorAll(sel)) {
    const r = el.getBoundingClientRect();
    if (r.width > 2 && r.height > 2 && r.bottom > 0 && r.right > 0) return { el, r, art };
  }
  return null;
}
function startFlug(el) {
  const fertig = () => el.remove();
  const logo = el.querySelector('.start-logo'), grund = el.querySelector('.start-grund');
  const ruhig = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (ruhig || !logo || typeof logo.animate !== 'function') { el.classList.add('weg'); setTimeout(fertig, 300); return; }
  try {
    logo.getAnimations().forEach(a => a.finish());   // Einblenden abschließen – die Bewegung startet vom tatsächlichen Stand
    const ziel = startZiel();
    const teilen = !ziel || ziel.art === 'symbol';
    el.classList.add('fliegt'); if (teilen) el.classList.add('teilt');
    const q = logo.getBoundingClientRect(), quelle = teilen ? el.querySelector('.start-symbol').getBoundingClientRect() : q;
    const kopf = document.querySelector('.mobilkopf'), kr = kopf && kopf.getBoundingClientRect();
    const z = ziel ? ziel.r : { left: 16, top: kr && kr.height ? kr.bottom - kr.height / 2 - 15 : 14, width: 30, height: 30 };   // ohne sichtbares Kopfzeilen-Logo: in die Ecke und ausblenden
    const s = z.width / quelle.width;
    const dx = z.left - q.left - (quelle.left - q.left) * s, dy = z.top - q.top - (quelle.top - q.top) * s;
    const T = START_FLUG / 1000, N = 30, bild = [];
    for (let i = 0; i <= N; i++) {
      const t = T * i / N, px = feder(8.5, t, T), py = feder(6.8, t, T), ps = feder(7.6, t, T);
      bild.push({ transform: `translate(${(dx * px).toFixed(2)}px, ${(dy * py).toFixed(2)}px) scale(${(1 + (s - 1) * ps).toFixed(4)})`,
        ...(ziel ? {} : { opacity: i / N < .6 ? 1 : 1 - (i / N - .6) / .4 }) });
    }
    if (ziel) ziel.el.style.visibility = 'hidden';
    const flug = logo.animate(bild, { duration: START_FLUG, easing: 'linear', fill: 'forwards' });
    if (teilen) el.querySelectorAll('.start-wort').forEach(w => w.animate([{ opacity: 1 }, { opacity: 0 }], { duration: START_FLUG * .5, easing: 'ease', fill: 'forwards' }));
    if (grund) grund.animate([{ opacity: 1 }, { opacity: 0 }], { duration: START_FLUG * .75, easing: 'ease', fill: 'forwards' });
    const ende = () => { if (ziel) ziel.el.style.visibility = ''; fertig(); };
    flug.finished.then(ende, ende);
    setTimeout(ende, START_FLUG + 800);   // Sicherheitsnetz (z. B. Tab im Hintergrund)
  } catch (e) { el.classList.add('weg'); setTimeout(fertig, 300); }
}
function startbildAus() {
  const el = document.getElementById('startbild');
  if (!el || el.dataset.aus) return; el.dataset.aus = '1';
  const rest = Math.max(0, START_MINDEST - performance.now());
  // zwei Frames warten: die App ist gezeichnet und vermessen, bevor das Ziel bestimmt wird
  setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => startFlug(el))), rest);
}

/* ---------- App ---------- */
function App() {
  const { pfad, hash } = useRoute();
  const d = useStore(daten);
  const [scroll, setScroll] = useState(0);
  const { seite, meta, basis, muster } = finde(pfad);
  // Hierarchietiefe → Richtung des Seitenwechsels (mobil: vor = von rechts, zurück = von links)
  const tiefe = meta.zurueck == null ? 0 : meta.zurueck === 'mehr' ? 1 : 1 + (meta.brot || []).length;
  const verlauf = useRef({ pfad, tiefe, richtung: '' });
  if (verlauf.current.pfad !== pfad) { const v = verlauf.current; verlauf.current = { pfad, tiefe, richtung: tiefe > v.tiefe ? 'vor' : tiefe < v.tiefe ? 'zurueck' : '' }; }
  // Große Titel (mobil) auf Bereichsseiten; Detailseiten behalten den kompakten Titel in der Kopfleiste
  const grosserTitel = meta.zurueck == null || meta.zurueck === 'mehr' || !/:id(\/bearbeiten)?$/.test(muster || '');   // jede Nicht-Detailseite: großer Titel im Inhalt statt gekürztem Kopfzeilentitel
  // Detailseiten (Beleg, Kunde, Objekt, Vertrag) tragen ihren Titel groß im Inhalt – die Kopfleiste zeigt ihn erst beim Scrollen
  const titelImInhalt = grosserTitel || /:id(\/bearbeiten)?$/.test(muster || '');
  const gescrollt = scroll > 4, titelSichtbar = !titelImInhalt || scroll > (basis === '' || basis === 'willkommen' ? 70 : 34);
  const ueberfaellig = d.geladen ? G.kennzahlen(d.c).ueber.length : 0;
  useEffect(() => { const el = document.getElementById('inhalt'); if (el) el.scrollTop = 0; setScroll(0); }, [pfad]);
  useEffect(() => { document.title = `${meta.titel} · Derletal`; }, [meta.titel]);
  useEffect(() => { if (d.geladen) startbildAus(); }, [d.geladen]);
  const paletteEintraege = () => {
    const k = daten.get().c;
    return [
      ...ALLE.map(e => ({ gruppe: 'Seiten', icon: e.icon, text: e.text, f: () => geheZu(e.pfad) })),
      ...NEU.map(([a, t, ic]) => ({ gruppe: 'Neu', icon: ic, text: 'Neu: ' + t, f: () => neu(a) })),
      ...k.kunden.map(x => ({ gruppe: 'Kunden', icon: 'users', text: x.name || '(ohne Namen)', zusatz: x.nr, such: x.ort, f: () => geheZu('kunden/' + x.id) })),
      ...G.alleObjekte(k).map(o => ({ gruppe: 'Objekte', icon: 'building-2', text: o.text, zusatz: o.kunde.name, f: () => geheZu('objekte/' + o.id) })),
      ...k.rechnungenAktiv.slice().sort((a, b) => String(b.datum).localeCompare(String(a.datum))).slice(0, 200).map(r => { const i = G.reInfo(k, r); return { gruppe: 'Rechnungen', icon: 'receipt-euro', text: `${r.nr || 'Entwurf'} · ${i.kunde.name || ''}`, zusatz: euro(i.gesamt), f: () => geheZu('rechnungen/' + r.id) }; }),
      ...k.angebote.slice().sort((a, b) => String(b.datum).localeCompare(String(a.datum))).slice(0, 100).map(a => { const i = G.angInfo(k, a); return { gruppe: 'Angebote', icon: 'file-pen-line', text: `${a.nr || 'Entwurf'} · ${i.kunde.name || ''}`, zusatz: i.hauptText, f: () => geheZu('angebote/' + a.id) }; }),
      ...k.vertraege.map(v => ({ gruppe: 'Verträge', icon: 'repeat', text: `${v.nr} · ${(G.kundeVon(k, v.kundeId) || {}).name || ''}`, zusatz: v.bezeichnung, f: () => geheZu('vertraege/' + v.id) })),
      { gruppe: 'Aktionen', icon: 'refresh-cw', text: 'Jetzt abgleichen', f: () => Sync.abgleichen().then(() => toast('Abgeglichen')).catch(e => fehlerToast(e)) },
      { gruppe: 'Aktionen', icon: 'moon', text: 'Hell/Dunkel umschalten', f: () => setzeTheme(document.documentElement.dataset.theme === 'dark' ? 'hell' : 'dunkel') },
    ];
  };
  if (!d.geladen) return html`<div class="laden-voll"><img class="logo-hell" src="assets/logo-hell.png" alt="Derletal" /><img class="logo-dunkel" src="assets/logo-dunkel.png" alt="" /></div>`;
  if (d.fehler && !d.c.kunden.length) return html`<div class="seite schmal"><div class="hinweis fehler"><b>Die Daten konnten nicht geladen werden.</b> ${d.fehler}<br />Bitte die App neu öffnen. Ihre Daten werden dadurch nicht verändert.</div></div>`;
  return html`<div class="shell">
    <${Seitenleiste} basis=${basis} ueberfaellig=${ueberfaellig} />
    <div class="haupt">
      <${Kopfzeile} meta=${meta} gescrollt=${gescrollt} />
      <${MobilKopf} meta=${meta} gescrollt=${gescrollt} grosserTitel=${titelImInhalt} titelSichtbar=${titelSichtbar} />
      <main id="inhalt" data-richtung=${verlauf.current.richtung || undefined} onScroll=${e => { const t = e.currentTarget.scrollTop; const neu = t > 70 ? 71 : t > 34 ? 35 : t > 4 ? 5 : 0; if (neu !== scroll) setScroll(neu); }}>
        ${grosserTitel && basis !== '' && basis !== 'willkommen' && html`<h1 class="grosser-seitentitel nur-mobil" key=${'t' + pfad}>${meta.titel}</h1>`}${seite}</main>
      <${TabLeiste} basis=${basis} ueberfaellig=${ueberfaellig} />
    </div>
    <${DialogRahmen} /><${Befehlspalette} eintraege=${paletteEintraege} /><${Toasts} />
  </div>`;
}

/* ---------- Start ---------- */
async function start() {
  render(html`<${App} />`, document.getElementById('app'));
  setTimeout(startbildAus, 10000);   // Sicherheitsnetz: das Startbild verdeckt die App nie dauerhaft
  document.addEventListener('touchstart', () => {}, { passive: true });   // iOS: :active-Zustände (Drück-Rückmeldung) aktivieren
  try {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    await datenStarten();
    await Sync.laden();
    Sync.starten();
    Sicherung.starten();
    setTimeout(() => Sicherung.ordnerAutomatik(), 5000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) Sicherung.ordnerAutomatik(); });
    const k = daten.get().c;
    const leer = !k.kunden.length && !k.rechnungen.length && !k.angebote.length && !k.eingerichtet;
    if (leer && !Sync.aktiv() && !location.hash.includes('willkommen') && !location.hash.includes('sync') && !location.hash.includes('sicherung')) geheZu('willkommen', true);
  } catch (e) { console.error(e); fehlerToast(e, 'Start'); }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').then(reg => {
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w && w.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller)
            toast('Eine neue Version ist bereit.', { dauer: 20000, icon: 'sparkles', aktion: { text: 'Neu laden', f: async () => { await allesSpeichern(); location.reload(); } } });
        });
      });
    }).catch(e => console.warn('SW', e));
  }
}
start();
