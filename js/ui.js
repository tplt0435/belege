// Gemeinsame UI-Bausteine: Badge, Toast, Dialoge (mit Rückgabewert), Felder, Menü, Befehlspalette, Diagramm …
import { html, Icon, useState, useEffect, useLayoutEffect, useRef, useMemo, store, useStore, euro, euro0, klassen } from './kern.js';

import { kapselSetzer } from './schwapp.js';

/* ================= App-Zustand der Oberfläche ================= */
const THEME_KEY = 'derletal-design';
const MATERIAL_KEY = 'derletal-material';   // 'glas' (Standard) | 'deckend' – gilt nur für dieses Gerät
export const app = store({
  theme: (() => { try { return localStorage.getItem(THEME_KEY) || 'system'; } catch (e) { return 'system'; } })(),
  material: (() => { try { return localStorage.getItem(MATERIAL_KEY) === 'deckend' ? 'deckend' : 'glas'; } catch (e) { return 'glas'; } })(),
  toasts: [], dialog: null, palette: false,
  speichern: { text: '', art: '' },   // Anzeige „Gespeichert …“
});
export function wendeThemeAn(t) {
  const dunkel = t === 'dunkel' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dunkel ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dunkel ? '#060A10' : '#EAF0F6');
}
// Ausblenden: kurze Dauer je nach Fläche (Blatt auf dem Handy fährt etwas länger hinaus), bei „Bewegung reduzieren“ nur kurz
const ruhig = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const ausDauer = blatt => (ruhig() ? 110 : blatt && matchMedia('(max-width: 767px)').matches ? 270 : 170);
// Hell ↔ Dunkel weich überblenden (nur beim bewussten Umschalten, nicht beim Start)
function weichUmschalten(f) {
  const r = document.documentElement;
  if (ruhig()) { f(); return; }
  r.classList.add('thema-wechsel'); f();
  clearTimeout(weichUmschalten.t); weichUmschalten.t = setTimeout(() => r.classList.remove('thema-wechsel'), 260);
}
export function setzeTheme(t) { try { localStorage.setItem(THEME_KEY, t); } catch (e) { /* privat */ } app.set({ theme: t }); weichUmschalten(() => wendeThemeAn(t)); }
export function wendeMaterialAn(m) { if (m === 'deckend') document.documentElement.dataset.material = 'deckend'; else delete document.documentElement.dataset.material; }
export function setzeMaterial(m) { m = m === 'deckend' ? 'deckend' : 'glas'; try { localStorage.setItem(MATERIAL_KEY, m); } catch (e) { /* privat */ } app.set({ material: m }); wendeMaterialAn(m); }
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => wendeThemeAn(app.get().theme));

let toastId = 0;
// Haptik: kurze Rückmeldung nur bei bedeutsamen Momenten und nur, wo der Browser sie anbietet (Android/Chrome).
// iOS-Safari bietet Web-Apps keine Vibration – dort bleibt es still. Bei „Bewegung reduzieren“: aus.
const HAPTIK = { leicht: 8, auswahl: 6, erfolg: [10, 40, 14], warnung: [18, 50, 18] };
export function haptik(art = 'leicht') {
  if (typeof navigator.vibrate !== 'function' || ruhig()) return;
  try { navigator.vibrate(HAPTIK[art] || 8); } catch (e) { /* nicht verfügbar */ }
}
export function toast(text, opt = {}) {
  const id = ++toastId;
  if (opt.ton === 'erfolg') haptik('erfolg'); else if (opt.ton === 'fehler') haptik('warnung');
  app.set(z => ({ toasts: [...z.toasts.slice(-2), { id, text, ...opt }] }));
  setTimeout(() => toastWeg(id), opt.dauer || (opt.ton === 'fehler' ? 7000 : 4200));
}
// Meldung verschwindet auf ihrem Weg nach unten (gleicher Pfad wie beim Erscheinen)
function toastWeg(id) {
  app.set(z => ({ toasts: z.toasts.map(t => (t.id === id ? { ...t, zu: true } : t)) }));
  setTimeout(() => app.set(z => ({ toasts: z.toasts.filter(t => t.id !== id) })), ausDauer(false));
}
export const fehlerToast = (e, vorne) => toast((vorne ? vorne + ': ' : '') + (e && e.message ? e.message : String(e)), { ton: 'fehler', icon: 'circle-alert' });

/* ================= Dialoge mit Rückgabewert =================
   dialog({ titel, untertitel, inhalt (Funktion (werte, setze) → html), knoepfe: [{ text, wert, art, pruefe }] }) → Promise */
let dialogAufloesen = null;
export function dialog(d) {
  if (dialogAufloesen) dialogAufloesen(null);
  return new Promise(res => {
    const schluessel = Math.random();
    dialogAufloesen = v => { dialogAufloesen = null; dialogZu(schluessel); res(v); };
    app.set({ dialog: { ...d, schluessel } });
  });
}
// Schließen: Ergebnis sofort zurückgeben, die Fläche fährt den Weg zurück, auf dem sie kam (Blatt nach unten), dann entfernen
function dialogZu(schluessel) {
  const d = app.get().dialog; if (!d || d.schluessel !== schluessel) return;
  app.set({ dialog: { ...d, zu: true } });
  setTimeout(() => { const j = app.get().dialog; if (j && j.schluessel === schluessel) app.set({ dialog: null }); }, ausDauer(true));
}
export const schliesseDialog = v => { if (dialogAufloesen) dialogAufloesen(v === undefined ? null : v); else { const d = app.get().dialog; if (d) dialogZu(d.schluessel); } };
export function bestaetigen(titel, text, opt = {}) {
  return dialog({
    titel, untertitel: opt.untertitel,
    inhalt: (w, setze) => html`<div class="stack eng">${typeof text === 'string' ? html`<p>${text}</p>` : text}
      ${opt.eingabe && html`<${Feld} label=${opt.eingabe.label}><input class="eingabe" autocomplete="off" autocapitalize="characters" value=${w.eingabe || ''} onInput=${e => setze({ eingabe: e.target.value })} /><//>`}</div>`,
    knoepfe: [{ text: opt.abbrechen || 'Abbrechen', wert: false }, { text: opt.ok || 'OK', wert: true, art: opt.gefahr ? 'gefahr' : 'primary',
      pruefe: opt.eingabe ? w => String(w.eingabe || '').trim().toUpperCase() === String(opt.eingabe.erwartet).toUpperCase() : null }],
  });
}
export function hinweisDialog(titel, text) {
  return dialog({ titel, inhalt: () => typeof text === 'string' ? html`<p>${text}</p>` : text, knoepfe: [{ text: 'OK', wert: true, art: 'primary' }] });
}

export function DialogRahmen() {
  const { dialog: d } = useStore(app); const ref = useRef();
  const [werte, setWerte] = useState({});
  useEffect(() => {
    if (!d) return;
    setWerte(d.start || {});
    const k = e => e.key === 'Escape' && !app.get().dialog?.zu && schliesseDialog(null);
    document.addEventListener('keydown', k);
    setTimeout(() => ref.current?.querySelector('input:not([type=checkbox]), select, textarea')?.focus(), 40);
    return () => document.removeEventListener('keydown', k);
  }, [d && d.schluessel]);
  if (!d) return null;
  const setze = t => setWerte(w => ({ ...w, ...t }));
  const knoepfe = d.knoepfe || [{ text: 'Schließen', wert: null }];
  return html`<div class=${'overlay' + (d.zu ? ' zu' : '')} aria-hidden=${d.zu ? 'true' : undefined} onPointerDown=${e => e.target === e.currentTarget && !d.modal && !d.zu && schliesseDialog(null)}>
    <div class=${'dialog' + (d.breit ? ' breit' : '')} role="dialog" aria-modal="true" aria-labelledby="dlg-titel" ref=${ref}>
      <div class="griff"></div>
      <div class="dialog-kopf"><div class="grow"><h2 id="dlg-titel">${d.titel}</h2>${d.untertitel && html`<p class="small muted" style="margin-top:4px">${d.untertitel}</p>`}</div>
        <button class="btn ghost icon-only sm" aria-label="Schließen" onClick=${() => schliesseDialog(null)}><${Icon} n="x" /></button></div>
      <div class="dialog-inhalt">${typeof d.inhalt === 'function' ? d.inhalt(werte, setze) : d.inhalt}</div>
      ${knoepfe.length > 0 && html`<div class="dialog-fuss">${knoepfe.map(k => html`<button class=${'btn ' + (k.art === 'gefahr' ? 'danger' : k.art || '')}
        disabled=${k.pruefe ? !k.pruefe(werte) : false}
        onClick=${() => schliesseDialog(k.wert === 'werte' ? werte : k.wert)}>${k.text}</button>`)}</div>`}
    </div></div>`;
}

/* ================= Kleine Bausteine ================= */
export const Badge = ({ ton = 'neutral', children, ohnePunkt }) => html`<span class=${klassen('badge', ton, ohnePunkt && 'ohne-punkt')}>${children}</span>`;
const STATUS_TON = { 'Bezahlt': 'ok', 'Angenommen': 'ok', 'Überfällig': 'fehler', 'Abgelehnt': 'fehler', 'Teilweise bezahlt': 'warn', 'Offen': 'info',
  'Entwurf': 'neutral', 'Storno': 'neutral', 'Storniert': 'neutral', 'Abgelaufen': 'warn', 'Vorgemerkt': 'warn', 'Aktiv': 'ok', 'Beendet': 'neutral', 'Pausiert': 'warn' };
export const StatusBadge = ({ s }) => html`<${Badge} ton=${STATUS_TON[s] || 'neutral'}>${s}<//>`;

export function Kennzahl({ label, icon, wert, fuss, onClick, ton }) {
  const Tag = onClick ? 'button' : 'div';
  return html`<${Tag} class="kpi" onClick=${onClick} type=${onClick ? 'button' : undefined}>
    <span class="kpi-label">${icon && html`<${Icon} n=${icon} cls="klein" />`}${label}</span>
    <span class=${'kpi-wert num' + (ton ? ' ton-' + ton : '')}>${wert}</span>
    <span class="kpi-fuss">${fuss}</span><//>`;
}
export function Leer({ icon = 'info', titel, text, aktion }) {
  return html`<div class="leer"><span class="icon-kreis"><${Icon} n=${icon} cls="gross" /></span>
    <div class="semibold" style="color:var(--text)">${titel}</div>${text && html`<div class="small">${text}</div>`}${aktion}</div>`;
}
// Segment: eine Glas-Kapsel wandert zur gewählten Option (wie der iOS-Segmentschalter). Ohne Messung (z. B. beim
// ersten Zeichnen) bleibt die Markierung am Knopf selbst – die Kapsel ist reine Verfeinerung.
export function useKapsel(ref, auswahl, wert, anzahl) {
  const kapsel = useRef(), setzer = useRef();
  useLayoutEffect(() => {
    const el = ref.current, k = kapsel.current; if (!el || !k) return;
    if (!setzer.current) setzer.current = kapselSetzer(el, k, auswahl);
    setzer.current(true);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => setzer.current(false)) : null;
    if (ro) { ro.observe(el); el.querySelectorAll('button').forEach(b => ro.observe(b)); }
    return () => ro && ro.disconnect();
  }, [wert, anzahl]);
  return kapsel;
}
export function Segment({ werte, wert, onChange, label }) {
  const ref = useRef(), kapsel = useKapsel(ref, 'button[aria-pressed="true"]', wert, werte.length);
  return html`<div class="segment" role="group" aria-label=${label} ref=${ref}>
    <span class="segment-anzeiger" aria-hidden="true" ref=${kapsel}></span>
    ${werte.map(([k, t, n]) => html`<button type="button" aria-pressed=${wert === k} onClick=${() => onChange(k)}>${t}${n != null && n !== '' && html`<span class="zaehler">${n}</span>`}</button>`)}
  </div>`;
}
// FilterLeiste: einheitliche Filter-Chips für alle Listen (Rechnungen, Angebote, Kunden, Leistungen, Verträge,
// Papierkorb). Waagerecht scrollbar, gleiche Höhe/Radius/Typografie überall; Zähler optional.
// Waagerecht scrollende Leisten: Randverlauf nur, wenn wirklich Inhalt verdeckt ist; gewählte Option sichtbar halten.
function useUeberlauf(wert) {
  const ref = useRef();
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const pruefen = () => {
      const rest = el.scrollWidth - el.clientWidth - el.scrollLeft;
      el.classList.toggle('rand-rechts', rest > 2); el.classList.toggle('rand-links', el.scrollLeft > 2);
    };
    const a = el.querySelector('[aria-pressed="true"], [aria-selected="true"]');
    if (a && (a.offsetLeft + a.offsetWidth > el.scrollLeft + el.clientWidth || a.offsetLeft < el.scrollLeft)) el.scrollLeft = a.offsetLeft - 16;
    pruefen(); el.addEventListener('scroll', pruefen, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(pruefen) : null; ro && ro.observe(el);
    return () => { el.removeEventListener('scroll', pruefen); ro && ro.disconnect(); };
  }, [wert]);
  return ref;
}
export function FilterLeiste({ werte, wert, onChange, label = 'Filter' }) {
  const ref = useUeberlauf(wert), kapsel = useKapsel(ref, 'button[aria-pressed="true"]', wert, werte.length);
  return html`<div class="filterleiste" role="group" aria-label=${label} ref=${ref}>
    <span class="segment-anzeiger" aria-hidden="true" ref=${kapsel}></span>
    ${werte.map(([k, t, n]) => html`<button type="button" class="filter-chip" aria-pressed=${wert === k} onClick=${() => onChange(k)}>${t}${n != null && n !== '' && html`<span class="zaehler">${n}</span>`}</button>`)}
  </div>`;
}
// Reiter: Abschnitte einer Seite (Kundenakte, Einstellungen) – gleiche Optik wie die FilterLeiste
export function Reiter({ werte, wert, onChange, label = 'Abschnitte' }) {
  const ref = useUeberlauf(wert), kapsel = useKapsel(ref, 'button[aria-selected="true"]', wert, werte.length);
  // Pfeiltasten / Pos1 / Ende wechseln den Reiter (WAI-ARIA Tabs); nur der gewählte Reiter ist per Tab erreichbar
  const taste = e => {
    const i = werte.findIndex(([k]) => k === wert); let j = i;
    if (e.key === 'ArrowRight') j = (i + 1) % werte.length; else if (e.key === 'ArrowLeft') j = (i - 1 + werte.length) % werte.length;
    else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = werte.length - 1; else return;
    e.preventDefault(); onChange(werte[j][0]); requestAnimationFrame(() => { const b = ref.current && ref.current.querySelectorAll('[role="tab"]')[j]; b && b.focus(); });
  };
  return html`<div class="tabs" role="tablist" aria-label=${label} ref=${ref} onKeyDown=${taste}>
    <span class="segment-anzeiger" aria-hidden="true" ref=${kapsel}></span>
    ${werte.map(([k, t, n]) => html`<button type="button" role="tab" aria-selected=${wert === k} tabindex=${wert === k ? 0 : -1} onClick=${() => onChange(k)}>${t}${n != null && n !== '' && n !== 0 && html`<span class="zaehler">${n}</span>`}</button>`)}
  </div>`;
}
export function Karte({ titel, untertitel, aktionen, children, cls = '', eng, icon }) {
  return html`<section class=${'karte ' + cls}>
    ${(titel || aktionen) && html`<div class="karte-kopf">${icon && html`<span class="icon-box"><${Icon} n=${icon} /></span>`}<div class="grow"><h3>${titel}</h3>${untertitel && html`<div class="small muted">${untertitel}</div>`}</div>${aktionen}</div>`}
    <div class=${'karte-inhalt' + (eng ? ' eng' : '')}>${children}</div></section>`;
}
export function Hinweis({ ton = 'info', icon, children }) {
  return html`<div class=${'hinweis ' + ton}><${Icon} n=${icon || (ton === 'warn' ? 'triangle-alert' : ton === 'fehler' ? 'circle-alert' : ton === 'ok' ? 'circle-check' : 'info')} cls="klein" /><div class="grow">${children}</div></div>`;
}
export function SeitenKopf({ titel, untertitel, children }) {
  return html`<div class="seiten-kopf"><div class="titel"><h1>${titel}</h1>${untertitel && html`<p class="muted">${untertitel}</p>`}</div>${children && html`<div class="aktionen">${children}</div>`}</div>`;
}

/* ================= Formularfelder =================
   Werte werden beim Tippen übernommen (onInput). Zahlen in deutscher Schreibweise. */
export function Feld({ label, hilfe, fehler, children, cls = '', pruefen }) {
  return html`<label class=${'feld ' + cls + (pruefen ? ' pruefen' : '')}><span class="label">${label}</span>${children}${hilfe && html`<span class="hilfe">${hilfe}</span>`}${fehler && html`<span class="fehlertext">${fehler}</span>`}</label>`;
}
export function Text({ label, wert, setze, typ = 'text', hilfe, platzhalter, cls, extra = {}, pruefen }) {
  return html`<${Feld} label=${label} hilfe=${hilfe} cls=${cls} pruefen=${pruefen}><input class="eingabe" type=${typ} value=${wert == null ? '' : wert} placeholder=${platzhalter}
    onInput=${e => setze(e.target.value)} ...${extra} /><//>`;
}
export function Bereich({ label, wert, setze, hilfe, zeilen = 3, platzhalter, cls }) {
  return html`<${Feld} label=${label} hilfe=${hilfe} cls=${cls}><textarea class="eingabe" rows=${zeilen} placeholder=${platzhalter} value=${wert == null ? '' : wert} onInput=${e => setze(e.target.value)}></textarea><//>`;
}
export function Auswahl({ label, wert, setze, optionen, hilfe, cls, leer, pruefen }) {
  return html`<${Feld} label=${label} hilfe=${hilfe} cls=${cls} pruefen=${pruefen}><select class="eingabe" value=${wert == null ? '' : wert} onChange=${e => setze(e.target.value)}>
    ${leer !== undefined && html`<option value="">${leer}</option>`}
    ${optionen.map(o => Array.isArray(o) ? html`<option value=${o[0]} disabled=${o[2]}>${o[1]}</option>` : html`<option value=${o}>${o}</option>`)}</select><//>`;
}
export function Schalter({ label, wert, setze, hilfe }) {
  return html`<label class="schalter"><input type="checkbox" checked=${!!wert} onChange=${e => setze(e.target.checked)} /><span class="schalter-spur"></span><span class="grow"><span class="medium">${label}</span>${hilfe && html`<span class="hilfe small muted" style="display:block">${hilfe}</span>`}</span></label>`;
}
// Dezimalzahl: zeigt 1.234,50 an, liefert Zahl oder '' (leer)
export function Zahl({ label, wert, setze, stellen = 2, hilfe, einheit, platzhalter, cls, kompakt, pruefen }) {
  const L = globalThis.Logik;
  const formatieren = v => v === '' || v === null || v === undefined ? '' : stellen === 'jahr' ? String(Math.round(Number(v)) || '') : L.zahl(v, stellen === 'auto' ? (Number(v) % 1 ? 2 : 0) : stellen);   // Jahreszahl ohne Tausenderpunkt
  const [text, setText] = useState(formatieren(wert));
  const fokus = useRef(false);
  useEffect(() => { if (!fokus.current) setText(formatieren(wert)); }, [wert]);
  const feld = html`<span class=${einheit ? 'eingabe-mit-einheit' : ''}><input class="eingabe betrag" inputmode="decimal" value=${text} placeholder=${platzhalter}
    onFocus=${() => { fokus.current = true; }} onBlur=${() => { fokus.current = false; setText(formatieren(wert)); }}
    onInput=${e => { setText(e.target.value); const t = e.target.value.trim(); setze(t === '' ? '' : L.parseZahl(t)); }} />${einheit && html`<span>${einheit}</span>`}</span>`;
  return kompakt ? feld : html`<${Feld} label=${label} hilfe=${hilfe} cls=${cls} pruefen=${pruefen}>${feld}<//>`;
}

/* ================= Automatisches Speichern =================
   Jede Eingabe wird kurz nach dem Tippen dauerhaft gespeichert. Beim Verlassen der Seite / Wechsel in eine andere App sofort. */
const offeneSpeicher = new Set();
export function speicherStatus(text, art) { app.set({ speichern: { text, art, zeit: Date.now() } }); }
export function allesSpeichern() { return Promise.all([...offeneSpeicher].map(f => f())); }
document.addEventListener('visibilitychange', () => { if (document.hidden) allesSpeichern(); });
addEventListener('pagehide', () => allesSpeichern());
addEventListener('hashchange', () => allesSpeichern());

export function useAutoSpeichern(wert, { speichern, pruefen, verzoegerung = 600, aktiv = true }) {
  const zustand = useRef({ offen: false, timer: 0, laeuft: null, zuletzt: JSON.stringify(wert), wert });
  zustand.current.wert = wert;
  const fn = useRef();
  fn.current = async () => {
    const z = zustand.current;
    clearTimeout(z.timer);
    if (z.laeuft) await z.laeuft.catch(() => {});
    if (!z.offen) return true;
    const grund = pruefen ? pruefen(z.wert) : null;
    if (grund) { speicherStatus(grund, 'warn'); return false; }
    z.offen = false;
    z.zuletzt = JSON.stringify(z.wert);
    speicherStatus('Speichert …', 'laeuft');
    z.laeuft = Promise.resolve(speichern(z.wert));
    try { await z.laeuft; speicherStatus('Gespeichert ' + new Date().toTimeString().slice(0, 5), 'ok'); return true; }
    catch (e) { z.offen = true; speicherStatus('Speichern fehlgeschlagen – Änderung NICHT gespeichert', 'fehler'); fehlerToast(e, 'Speichern fehlgeschlagen'); return false; }
    finally { z.laeuft = null; }
  };
  useEffect(() => {
    const z = zustand.current;
    if (JSON.stringify(wert) === z.zuletzt) return;
    if (!aktiv) return;
    z.offen = true;
    const grund = pruefen ? pruefen(wert) : null;
    if (grund) { speicherStatus(grund, 'warn'); return; }
    speicherStatus('Änderung wird gespeichert …', 'laeuft');
    clearTimeout(z.timer);
    z.timer = setTimeout(() => fn.current(), verzoegerung);
  }, [JSON.stringify(wert)]);
  useEffect(() => {
    const f = () => fn.current();
    offeneSpeicher.add(f);
    return () => { offeneSpeicher.delete(f); f(); };
  }, []);
  // uebernehmen(w): Wert kam von außen (gespeichert) – nicht erneut speichern
  return { jetzt: () => fn.current(), offen: () => zustand.current.offen, uebernehmen: w => { zustand.current.zuletzt = JSON.stringify(w); } };
}

/* ================= Menü ================= */
export function Menue({ knopf, children, ausrichtung = 'rechts unten' }) {
  const [auf, setAufRoh] = useState(false); const [zu, setZu] = useState(false); const ref = useRef(); const t = useRef();
  // Schließen schrumpft das Menü zu seinem Knopf zurück; erneutes Öffnen währenddessen fängt es ab (unterbrechbar)
  const setAuf = v => {
    clearTimeout(t.current);
    if (v) { setZu(false); setAufRoh(true); return; }
    setZu(true); t.current = setTimeout(() => { setAufRoh(false); setZu(false); }, ruhig() ? 100 : 120);
  };
  useEffect(() => () => clearTimeout(t.current), []);
  useEffect(() => {
    if (!auf || zu) return;
    const f = e => { if (!ref.current?.contains(e.target)) setAuf(false); };
    const k = e => e.key === 'Escape' && setAuf(false);
    document.addEventListener('pointerdown', f); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('pointerdown', f); document.removeEventListener('keydown', k); };
  }, [auf, zu]);
  // Lage beim Öffnen (vor dem Zeichnen) an den sichtbaren Bereich anpassen: nach links bzw. oben aufklappen, wenn der Platz fehlt
  const einpassen = el => { if (el && !el.dataset.eingepasst) { el.dataset.eingepasst = '1'; menueEinpassen(el, el.parentElement); } };
  return html`<div class="menue-anker" ref=${ref}>
    ${knopf({ auf: auf && !zu, umschalten: () => setAuf(!auf || zu) })}
    ${auf && html`<div class=${'menue ' + ausrichtung + (zu ? ' zu' : '')} role="menu" ref=${einpassen} onClick=${() => setAuf(false)}>${children}</div>`}
  </div>`;
}
// Sichtbarer Bereich: der Inhaltsbereich (ohne Kopfleiste), unten begrenzt durch die schwebende Navigation, sonst das Fenster
function sichtbereich() {
  const r = { links: 0, oben: 0, rechts: document.documentElement.clientWidth, unten: window.innerHeight };
  const inh = document.getElementById('inhalt');
  if (inh) { const b = inh.getBoundingClientRect(); r.oben = Math.max(r.oben, b.top); r.unten = Math.min(r.unten, b.bottom); }
  const tab = document.querySelector('.tabbar');   // mobil: liegt über dem unteren Ende von #inhalt
  if (tab) { const t = tab.getBoundingClientRect(); if (t.height > 0) r.unten = Math.min(r.unten, t.top); }
  return r;
}
export function menueEinpassen(m, anker) {
  const rand = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--s-2')) || 8;
  const v = sichtbereich(); const a = anker.getBoundingClientRect();
  m.style.maxWidth = (v.rechts - v.links - 2 * rand) + 'px'; m.style.maxHeight = ''; m.style.overflowY = '';
  const w = m.offsetWidth, h = m.offsetHeight;
  // waagerecht: bevorzugt bündig zur rechten (bzw. linken) Ankerkante, dann in den sichtbaren Bereich schieben
  let links = m.classList.contains('rechts') ? a.right - w : a.left;
  links = Math.min(Math.max(links, v.links + rand), v.rechts - rand - w);
  m.style.left = (links - a.left) + 'px'; m.style.right = 'auto';
  // senkrecht: unten aufklappen, wenn Platz ist – sonst oben (oder umgekehrt)
  const abstand = parseFloat(getComputedStyle(m).getPropertyValue('--menue-abstand')) || 6;
  const passtUnten = a.bottom + abstand + h <= v.unten - rand, passtOben = a.top - abstand - h >= v.oben + rand;
  const platzUnten = v.unten - rand - a.bottom - abstand, platzOben = a.top - abstand - v.oben - rand;
  let oben = m.classList.contains('oben') ? (passtOben || !passtUnten) : (!passtUnten && passtOben);
  // passt weder oben noch unten (sehr kleine Geräte, lange Menüs): größere Seite nehmen und dort scrollbar begrenzen
  if (!passtOben && !passtUnten) { oben = platzOben > platzUnten; m.style.maxHeight = Math.max(120, oben ? platzOben : platzUnten) + 'px'; m.style.overflowY = 'auto'; }
  m.classList.toggle('oben', oben); m.classList.toggle('unten', !oben);
  // Aufklapp-Ursprung = Mitte des Auslösers (Menü wächst sichtbar aus seinem Knopf)
  m.style.transformOrigin = Math.round(a.left + a.width / 2 - links) + 'px ' + (oben ? '100%' : '0');
}

/* ================= Toasts ================= */
export function Toasts() {
  const { toasts } = useStore(app);
  return html`<div class="toasts" role="status" aria-live="polite">${toasts.map(t => html`
    <div class=${'toast' + (t.ton ? ' ' + t.ton : '') + (t.zu ? ' zu' : '')} key=${t.id}><${Icon} n=${t.icon || (t.ton === 'fehler' ? 'circle-alert' : 'circle-check')} /><span class="grow">${t.text}</span>
      ${t.aktion && !t.zu && html`<button class="btn sm" onClick=${() => { t.aktion.f(); toastWeg(t.id); }}>${t.aktion.text}</button>`}</div>`)}</div>`;
}

/* ================= Befehlspalette (Strg+K) ================= */
export function Befehlspalette({ eintraege }) {
  const { palette } = useStore(app);
  const [q, setQ] = useState(''); const [i, setI] = useState(0); const inp = useRef();
  useEffect(() => {
    const k = e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); app.set({ palette: !app.get().palette }); } };
    document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k);
  }, []);
  useEffect(() => { if (palette) { setQ(''); setI(0); inp.current?.focus(); requestAnimationFrame(() => inp.current?.focus()); } }, [palette]);
  const treffer = useMemo(() => {
    const n = q.trim().toLowerCase();
    if (!palette) return [];
    return eintraege().filter(e => !n || (e.text + ' ' + (e.zusatz || '') + ' ' + (e.such || '')).toLowerCase().includes(n)).slice(0, 14);
  }, [q, palette]);
  if (!palette) return null;
  const zu = () => app.set({ palette: false });
  const los = e => { zu(); e.f(); };
  let gruppe = null;
  return html`<div class="overlay" onPointerDown=${e => e.target === e.currentTarget && zu()}>
    <div class="dialog palette" role="dialog" aria-label="Suchen">
      <div class="suchzeile"><${Icon} n="search" /><input ref=${inp} value=${q} placeholder="Kunden, Objekte, Rechnungen, Seiten suchen …"
        onInput=${e => { setQ(e.target.value); setI(0); }}
        onKeyDown=${e => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setI(Math.min(i + 1, treffer.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setI(Math.max(i - 1, 0)); }
          if (e.key === 'Enter' && treffer[i]) los(treffer[i]);
          if (e.key === 'Escape') zu();
        }} /><button class="btn ghost sm nur-mobil" onClick=${zu}>Abbrechen</button><span class="kbd nur-desktop">Esc</span></div>
      <div class="ergebnisse" role="listbox">
        ${treffer.length === 0 && html`<div class="leer small">Keine Treffer für „${q}“</div>`}
        ${treffer.map((e, j) => {
          const kopf = e.gruppe !== gruppe ? (gruppe = e.gruppe, html`<div class="caps gruppe">${e.gruppe}</div>`) : null;
          return html`${kopf}<button class="eintrag" role="option" aria-selected=${j === i} onMouseMove=${() => setI(j)} onClick=${() => los(e)}>
            <${Icon} n=${e.icon} /><span class="truncate">${e.text}</span>${e.zusatz && html`<span class="rechts small muted nowrap">${e.zusatz}</span>`}</button>`;
        })}
      </div></div></div>`;
}

/* ================= Diagramm (eine Serie) ================= */
export function useBreite() {
  const ref = useRef(); const [b, setB] = useState(0);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setB(Math.round(e.contentRect.width)));
    ro.observe(ref.current); return () => ro.disconnect();
  }, []);
  return [ref, b];
}
export function Saeulen({ daten, hoehe = 220, formatY = euro0, formatWert = euro, beschriftung }) {
  const [ref, breite] = useBreite(); const [aktiv, setAktiv] = useState(null);
  const links = 48, unten = 26, oben = 18;
  const max = Math.max(...daten.map(d => d.wert), 1);
  const schritt = [100, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 50000].find(s => max / s <= 4) || 100000;
  const yMax = Math.ceil(max / schritt) * schritt;
  const w = Math.max(breite - links, 10), band = w / daten.length;
  const bw = Math.max(6, Math.min(28, band * 0.56));  // bei schmalen Säulen (iPhone SE, 320 pt) nur der Anfangsbuchstabe – der angetippte Monat zeigt den vollen Namen
  const y = v => oben + (hoehe - oben - unten) * (1 - Math.max(0, v) / yMax);
  const ticks = []; for (let v = 0; v <= yMax; v += schritt) ticks.push(v);
  return html`<div class="diagramm" ref=${ref} style="position:relative" onPointerLeave=${() => setAktiv(null)}>
    ${breite > 0 && html`<svg width=${breite} height=${hoehe} role="img" aria-label=${beschriftung}>
      <defs><linearGradient id="saeule-glas" x1="0" y1=${oben} x2="0" y2=${y(0)} gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="var(--saeule-1)" /><stop offset="1" stop-color="var(--saeule-2)" /></linearGradient></defs>
      ${ticks.map(t => html`<g key=${t}><line x1=${links} x2=${breite} y1=${y(t)} y2=${y(t)} stroke="var(--chart-grid)" stroke-width="1" />
        <text x=${links - 8} y=${y(t) + 4} text-anchor="end" font-size="11" fill="var(--text-subtle)" class="num">${t === 0 ? '0' : formatY(t)}</text></g>`)}
      ${daten.map((d, i) => {
        const x = links + band * i + (band - bw) / 2, yy = y(d.wert), hh = Math.max(0, y(0) - yy), r = Math.min(bw / 2, 9, hh);
        const pfad = hh <= 0 ? '' : `M${x},${y(0)} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + bw - r} Q${x + bw},${yy} ${x + bw},${yy + r} V${y(0)} Z`;
        return html`<g key=${i}>
          <rect class="saeule-spur" x=${x} y=${oben} width=${bw} height=${y(0) - oben} rx=${Math.min(bw / 2, 9)} />
          <path class="saeule" d=${pfad} fill=${d.vorlaeufig ? 'var(--chart-1-soft)' : 'url(#saeule-glas)'} opacity=${aktiv != null && aktiv !== i ? 0.45 : 1} style="transition:opacity var(--dur-fast)" />
          <text x=${links + band * i + band / 2} y=${hoehe - 8} text-anchor="middle" font-size="11" fill=${aktiv === i ? 'var(--text)' : 'var(--text-subtle)'}>${band < 24 && aktiv !== i ? d.label.slice(0, 1) : d.label}</text>
          <rect x=${links + band * i} y=${oben} width=${band} height=${hoehe - oben} fill="transparent" onPointerEnter=${() => setAktiv(i)} onPointerDown=${() => setAktiv(i)} />
        </g>`;
      })}
      <line x1=${links} x2=${breite} y1=${y(0)} y2=${y(0)} stroke="var(--border-strong)" stroke-width="1" />
    </svg>`}
    ${aktiv != null && breite > 0 && (() => {
      const d = daten[aktiv]; const cx = links + band * aktiv + band / 2;
      const lx = Math.min(Math.max(cx, 80), breite - 80);
      return html`<div class="tooltip" style=${`left:${lx}px; top:${Math.max(0, y(d.wert) - 64)}px`}>
        <div class="small muted">${d.lang || d.label}</div><div class="semibold num">${formatWert(d.wert)}</div>${d.zusatz && html`<div class="micro muted">${d.zusatz}</div>`}</div>`;
    })()}
  </div>`;
}

// Liste/Tabelle: auf dem Desktop Tabelle, auf dem iPhone Listenzeilen
export function Tabelle({ spalten, zeilen, onZeile, leer }) {
  if (!zeilen.length) return leer || null;
  return html`<div class="tabelle-wrap nur-desktop"><table class="tabelle"><thead><tr>${spalten.map(s => html`<th class=${s.rechts ? 'rechts' : ''} style=${s.breite ? 'width:' + s.breite : ''}>${s.titel}</th>`)}</tr></thead>
    <tbody>${zeilen.map(z => html`<tr class=${onZeile ? 'klickbar' : ''} key=${z.id} onClick=${onZeile ? () => onZeile(z) : undefined}>${spalten.map(s => html`<td class=${s.rechts ? 'rechts num' : ''}>${s.zelle(z)}</td>`)}</tr>`)}</tbody></table></div>`;
}
