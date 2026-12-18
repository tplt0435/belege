// Übersicht: Kennzahlen, Aufgaben, Rechnungsvolumen, Kleinunternehmerregelung
import { html, Icon, useState, useStore, geheZu, euro, euro0, datum, datumKurz, monat, monatLang, tageZwischen } from '../kern.js';
import { Kennzahl, Saeulen, Segment, Badge, StatusBadge, Hinweis, toast, fehlerToast, app } from '../ui.js';
import { useDaten } from '../zustand.js';
import * as G from '../geschaeft.js';
import * as A from '../aktionen.js';
import * as Sync from '../sync.js';
import { neu } from '../neu.js';

const L = globalThis.Logik;
const WT = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const BACKUP_TAGE = 14, BACKUP_AENDERUNGEN = 30;

function Aufgabe({ ton, icon, titel, text, wert, aktion, href }) {
  return html`<li class="aufgabe">
    <span class=${'aufgabe-icon ' + ton}><${Icon} n=${icon} /></span>
    <a class="grow aufgabe-text" href=${href}><div class="medium truncate">${titel}</div><div class="small muted truncate">${text}</div></a>
    ${wert && html`<div class="num medium nowrap nur-desktop">${wert}</div>`}
    ${aktion}
  </li>`;
}

export function Uebersicht() {
  const { c, meta, konflikte } = useDaten();
  const s = useStore(Sync.status);
  const heute = L.heute();
  const kz = G.kennzahlen(c, heute);
  const [ansicht, setAnsicht] = useState('diagramm');
  const [laeuft, setLaeuft] = useState(false);
  const d = new Date();
  const gruss = d.getHours() < 11 ? 'Guten Morgen' : d.getHours() < 18 ? 'Guten Tag' : 'Guten Abend';
  const vk = G.vertragsKandidaten(c, heute);
  const mk = G.monatsKandidaten(c);
  const entwuerfe = c.rechnungen.filter(r => !r.nr);
  const vorgemerkt = [...c.rechnungen, ...c.angebote].filter(b => !b.nr && b.festschreibenAngefordert);
  const fehlerFest = [...c.rechnungen, ...c.angebote].filter(b => !b.nr && b.festschreibenFehler);
  const angBald = c.angebote.filter(a => L.angebotStatus(a) === 'Offen' && a.gueltigBis).map(a => ({ a, tage: tageZwischen(heute, a.gueltigBis) })).filter(x => x.tage <= 7).sort((x, y) => x.tage - y.tage);
  const tageSeitBackup = meta.letztesBackup ? tageZwischen(meta.letztesBackup.slice(0, 10), heute) : null;
  const backupFaellig = !s.eingerichtet && (c.kunden.length || c.rechnungen.length) && (tageSeitBackup === null || tageSeitBackup >= BACKUP_TAGE || meta.aenderungen >= BACKUP_AENDERUNGEN);
  const mu = kz.monate.map((m, i) => ({ ...m, label: monat(i), lang: `${monatLang(i)} ${kz.j}`, zusatz: `${m.anzahl} Rechnung${m.anzahl === 1 ? '' : 'en'}`, vorlaeufig: i === d.getMonth() && L.jahr(heute) === kz.j }));
  const ku = c.einst.ku ? G.kuDaten(c, kz.j) : null;

  const vertraegeAbrechnen = async () => {
    setLaeuft(true);
    try { const l = await A.vertragsEntwuerfe(vk); toast(l.length + ' Rechnungsentwürfe aus Verträgen angelegt – bitte prüfen und festschreiben.'); app.set({ rechnungFilter: 'entwurf' }); geheZu('rechnungen'); }
    catch (e) { fehlerToast(e); } finally { setLaeuft(false); }
  };
  const aufgaben = [];
  if (vk.length) aufgaben.push(html`<${Aufgabe} key="vk" ton="info" icon="repeat" href="#/vertraege" titel=${vk.length + ' Vertragsabrechnung' + (vk.length > 1 ? 'en' : '') + ' fällig'}
    text=${[...new Set(vk.map(x => (G.kundeVon(c, x.v.kundeId) || {}).name))].slice(0, 3).join(', ')} wert=${euro(vk.reduce((s2, x) => s2 + G.aktivePos(x.v).reduce((a, p) => a + L.posBetrag(p), 0), 0))}
    aktion=${html`<button class="btn sm primary" disabled=${laeuft} onClick=${vertraegeAbrechnen}>Entwürfe anlegen</button>`} />`);
  for (const { r, von } of mk) aufgaben.push(html`<${Aufgabe} key=${'m' + r.id} ton="info" icon="calendar-clock" href=${'#/rechnungen/' + r.id} titel=${'Monatsrechnung ' + monatLang(Number(von.slice(5, 7)) - 1) + ' ' + von.slice(0, 4)}
    text=${(r.kunde || {}).name + (r.objekt ? ' · ' + r.objekt : '')} aktion=${html`<button class="btn sm" onClick=${async () => { try { const e = await A.monatsEntwurf(r); geheZu('rechnungen/' + e.id); } catch (e) { fehlerToast(e); } }}>Entwurf</button>`} />`);
  for (const x of kz.ueber.slice(0, 6)) aufgaben.push(html`<${Aufgabe} key=${'u' + x.r.id} ton="fehler" icon="triangle-alert" href=${'#/rechnungen/' + x.r.id}
    titel=${x.kunde.name} text=${html`${x.r.nr} · <span style="color:var(--fehler)">${tageZwischen(x.faellig, heute)} Tage überfällig</span><span class="nur-mobil"> · ${euro(x.offen)}</span>`} wert=${euro(x.offen)} />`);
  if (entwuerfe.length) aufgaben.push(html`<${Aufgabe} key="e" ton="neutral" icon="file-pen-line" href="#/rechnungen" titel=${entwuerfe.length + ' Rechnungsentw' + (entwuerfe.length > 1 ? 'ürfe' : 'urf') + ' offen'}
    text="Prüfen und festschreiben – erst dann wird die Nummer vergeben" aktion=${html`<button class="btn sm" onClick=${() => { app.set({ rechnungFilter: 'entwurf' }); geheZu('rechnungen'); }}>Ansehen</button>`} />`);
  for (const { a, tage } of angBald.slice(0, 3)) aufgaben.push(html`<${Aufgabe} key=${'a' + a.id} ton="warn" icon="hourglass" href=${'#/angebote/' + a.id}
    titel=${`Angebot ${a.nr} ${tage < 0 ? 'abgelaufen' : tage === 0 ? 'läuft heute ab' : 'läuft in ' + tage + ' Tag' + (tage > 1 ? 'en' : '') + ' ab'}`} text=${(a.kunde || {}).name || ''} wert=${G.angInfo(c, a).hauptText} />`);

  return html`<div class="seite">
    <div class="seiten-kopf">
      <div class="titel"><span class="small muted">${WT[d.getDay()]}, ${d.getDate()}. ${monatLang(d.getMonth())} ${d.getFullYear()}</span><h1>${gruss}${c.einst.firma.inhaber ? ', ' + c.einst.firma.inhaber.split(' ')[0] : ''}</h1></div>
      <div class="aktionen nur-desktop">
        <button class="btn" onClick=${() => neu('ANG')}><${Icon} n="file-pen-line" />Neues Angebot</button>
        <button class="btn primary" onClick=${() => neu('RE')}><${Icon} n="plus" />Neue Rechnung</button>
      </div>
    </div>

    <div class="stack eng" style="margin-bottom:var(--s-5)">
      ${!c.eingerichtet && html`<${Hinweis} ton="warn"><b>Unternehmensdaten fehlen.</b> Vor dem ersten Festschreiben bitte Name, Anschrift, Steuernummer und Bankverbindung eintragen. <a href="#/einstellungen">Zu den Einstellungen</a><//>`}
      ${konflikte.length > 0 && html`<${Hinweis} ton="warn"><b>${konflikte.length} Abweichung${konflikte.length > 1 ? 'en' : ''} zwischen den Geräten.</b> Beide Fassungen sind gespeichert – bitte kurz prüfen. <a href="#/konflikte">Jetzt prüfen</a><//>`}
      ${vorgemerkt.length > 0 && html`<${Hinweis} ton="info" icon="hourglass"><b>${vorgemerkt.length} Beleg${vorgemerkt.length > 1 ? 'e' : ''} zum Festschreiben vorgemerkt.</b> Die Nummer wird beim nächsten Abgleich (sobald online) automatisch vergeben.<//>`}
      ${fehlerFest.map(b => html`<${Hinweis} ton="fehler" key=${b.id}><b>Festschreiben nicht möglich:</b> ${b.festschreibenFehler} <a href=${'#/' + (b.art ? 'rechnungen/' : 'angebote/') + b.id}>Beleg öffnen</a><//>`)}
      ${backupFaellig ? html`<${Hinweis} ton="warn" icon="database-backup"><b>${tageSeitBackup === null ? 'Noch keine externe Sicherung.' : 'Sicherung empfohlen'}</b> ${tageSeitBackup === null ? 'Ohne Synchronisierung oder Backup-Datei sind die Daten nur auf diesem Gerät.' : `Letztes Backup vor ${tageSeitBackup} Tagen · ${meta.aenderungen} Änderungen seitdem.`} <a href="#/sicherung">Jetzt sichern</a><//>` : null}
      ${s.eingerichtet && s.zustand === 'fehler' && html`<${Hinweis} ton="fehler" icon="cloud-off"><b>Abgleich gestört:</b> ${s.fehler} – alle Änderungen bleiben auf diesem Gerät gespeichert. <a href="#/sync">Details</a><//>`}
    </div>

    <div class="kpi-raster">
      <${Kennzahl} label="Offene Forderungen" icon="receipt-euro" wert=${euro0(kz.offenSumme)} fuss=${kz.offen.length + ' Rechnung' + (kz.offen.length === 1 ? '' : 'en')} onClick=${() => { app.set({ rechnungFilter: 'offen' }); geheZu('rechnungen'); }} />
      <${Kennzahl} label="Überfällig" icon="triangle-alert" wert=${euro0(kz.ueberSumme)} ton=${kz.ueber.length ? 'fehler' : null}
        fuss=${kz.ueber.length ? `${kz.ueber.length} Rechnung${kz.ueber.length > 1 ? 'en' : ''} · älteste ${Math.max(...kz.ueber.map(x => tageZwischen(x.faellig, heute)))} Tage` : 'keine'} onClick=${() => { app.set({ rechnungFilter: 'ueberfaellig' }); geheZu('rechnungen'); }} />
      <${Kennzahl} label=${'Zahlungseingang ' + monatLang(d.getMonth())} icon="hand-coins" wert=${euro0(kz.einMonat)} fuss=${'im Jahr ' + kz.j + ': ' + euro0(kz.einJahr)} />
      <${Kennzahl} label="Verträge" icon="repeat" wert=${euro0(kz.vertraegeMonat)} fuss=${kz.vertraegeAktiv + ' aktiv · Monatswert'} onClick=${() => geheZu('vertraege')} />
    </div>

    <div class="dash-raster">
      <div class="stack">
        <section class="karte">
          <div class="karte-kopf"><h2>Zu erledigen</h2><span class="small muted">${aufgaben.length ? aufgaben.length + ' offen' : ''}</span></div>
          ${aufgaben.length ? html`<ul class="aufgaben">${aufgaben}</ul>` : html`<div class="karte-inhalt"><div class="row small muted"><${Icon} n="circle-check" cls="klein" />Alles erledigt – keine fälligen Aufgaben.</div></div>`}
        </section>
        <section class="karte">
          <div class="karte-kopf"><div class="grow"><h2>Rechnungsvolumen ${kz.j}</h2><div class="small muted"><span class="num">${euro0(kz.volumen)}</span> nach Rechnungsdatum (ohne Storno)</div></div>
            <${Segment} label="Darstellung" wert=${ansicht} onChange=${setAnsicht} werte=${[['diagramm', 'Diagramm'], ['tabelle', 'Tabelle']]} /></div>
          <div class="karte-inhalt">${ansicht === 'diagramm' ? html`<${Saeulen} daten=${mu} beschriftung=${'Rechnungsvolumen je Monat ' + kz.j} />`
            : html`<div class="tabelle-wrap"><table class="tabelle kompakt"><thead><tr><th>Monat</th><th class="rechts">Rechnungen</th><th class="rechts">Volumen</th></tr></thead>
              <tbody>${mu.map(m => html`<tr><td>${m.lang}</td><td class="rechts num">${m.anzahl}</td><td class="rechts num">${euro(m.wert)}</td></tr>`)}</tbody></table></div>`}</div>
        </section>
      </div>
      <div class="stack">
        ${ku && html`<section class="karte">
          <div class="karte-kopf"><h2>Kleinunternehmerregelung</h2><${Badge} ton=${ku.warn.length ? 'warn' : 'ok'}>${ku.warn.length ? 'Bitte prüfen' : 'eingehalten'}<//></div>
          <div class="karte-inhalt stack">
            ${(() => { const grenze = ku.p.art === 'gruendungsjahr' ? ku.p.grenzeLfd : ku.p.grenzeLfd; const ant = Math.min(1, ku.p.lfd / grenze);
              return html`<div class="stack eng">
                <div class="row"><span class="small muted grow">Umsatz ${kz.j} (vereinnahmt)</span><span class="num semibold">${euro0(ku.p.lfd)}</span></div>
                <div class=${'balken' + (ant >= 0.8 ? ' warn' : '')}><span style=${`width:${Math.max(1, ant * 100)}%`}></span></div>
                <div class="row micro muted"><span class="grow">${Math.round(ant * 100)} % von ${euro0(grenze)}</span><span class="num">noch ${euro0(Math.max(0, grenze - ku.p.lfd))}</span></div></div>`; })()}
            ${ku.p.art !== 'gruendungsjahr' && html`<div class="row small"><span class="muted grow">Umsatz ${ku.p.vorjahr} (Grenze ${euro0(ku.p.grenzeVorjahr)})</span><span class="num medium">${euro0(ku.p.vj)}</span></div>`}
            <div class="row small"><span class="muted grow">Offene Rechnungen</span><span class="num">${euro0(ku.offen)}</span></div>
            ${ku.warn.map(w => html`<${Hinweis} ton="warn">${w}<//>`)}
            <p class="micro subtle">Hilfe, keine Steuerberatung – Werte bitte mit der Steuerberatung abstimmen.</p>
          </div></section>`}
        <section class="karte">
          <div class="karte-kopf"><h2>Zuletzt bearbeitet</h2></div>
          <ul class="aufgaben">${[...c.rechnungen.map(r => ({ b: r, typ: 'RE' })), ...c.angebote.map(a => ({ b: a, typ: 'ANG' }))]
            .sort((x, y) => String(y.b.geaendert || y.b.erstellt || '').localeCompare(String(x.b.geaendert || x.b.erstellt || ''))).slice(0, 6).map(({ b, typ }) => {
              const i = typ === 'RE' ? G.reInfo(c, b) : G.angInfo(c, b);
              return html`<li class="aufgabe" key=${b.id}><span class=${'aufgabe-icon ' + (typ === 'RE' ? 'info' : 'neutral')}><${Icon} n=${typ === 'RE' ? 'receipt-euro' : 'file-pen-line'} /></span>
                <a class="grow aufgabe-text" href=${'#/' + (typ === 'RE' ? 'rechnungen/' : 'angebote/') + b.id}><div class="medium truncate">${i.kunde.name || 'Ohne Kunde'}</div><div class="small muted truncate">${b.nr || 'Entwurf'} · ${datumKurz(b.datum)}</div></a>
                <${StatusBadge} s=${i.status} /></li>`;
            })}</ul>
          ${!c.rechnungen.length && !c.angebote.length && html`<div class="karte-inhalt small muted">Noch keine Belege.</div>`}
        </section>
      </div>
    </div>
  </div>`;
}
