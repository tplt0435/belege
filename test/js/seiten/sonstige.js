// Willkommen, Mehr (iPhone), Hilfe
import { html, Icon, geheZu } from '../kern.js';
import { Karte, SeitenKopf } from '../ui.js';
import { UebernahmeKarte, backupImportieren } from './sicherung.js';

export function Willkommen() {
  const option = (icon, titel, text, f) => html`<button class="willkommen-option" onClick=${f}><span class="icon-box gross"><${Icon} n=${icon} /></span><span class="grow"><span class="semibold" style="display:block">${titel}</span><span class="small muted">${text}</span></span><${Icon} n="chevron-right" cls="klein subtle" /></button>`;
  return html`<div class="seite schmal">
    <div class="willkommen-kopf"><img class="logo-hell" src="assets/logo-hell.png" alt="Derletal Gebäudereinigung" /><img class="logo-dunkel" src="assets/logo-dunkel.png" alt="Derletal Gebäudereinigung" /><h1>Willkommen bei Derletal</h1><p class="muted">Angebote, Rechnungen, Kunden und Verträge – auf iPhone und PC, auch offline.</p></div>
    <div class="stack">
      <${UebernahmeKarte} />
      <div class="karte liste">
        ${option('folder-sync', 'Mit meinem anderen Gerät verbinden', 'Derletal ist auf einem anderen Gerät bereits eingerichtet', () => geheZu('sync'))}
        ${option('upload', 'Backup-Datei einspielen', 'Derletal_Backup_…json – auch aus der bisherigen App', () => backupImportieren(() => geheZu('')))}
        ${option('sparkles', 'Neu beginnen', 'Unternehmensdaten eintragen und loslegen', () => geheZu('einstellungen'))}
      </div>
      <p class="micro muted" style="text-align:center">Alle Daten bleiben auf Ihren Geräten bzw. verschlüsselt in Ihrer eigenen, privaten Ablage. Keine laufenden Kosten.</p>
    </div>
  </div>`;
}

// Was die Tab-Leiste schon zeigt, steht nicht noch einmal unter „Mehr“
const IN_TABLEISTE = ['', 'rechnungen', 'angebote', 'kunden'];
export function Mehr({ nav }) {
  return html`<div class="seite">
    <div class="stack">${nav.map(g => ({ ...g, eintraege: g.eintraege.filter(e => !IN_TABLEISTE.includes(e.pfad)) })).filter(g => g.eintraege.length).map(g => html`<section key=${g.gruppe}><div class="caps" style="padding:0 var(--s-1) 8px">${g.gruppe}</div>
      <div class="karte liste">${g.eintraege.map(e => html`<a class="listzeile mehr-zeile" href=${'#/' + e.pfad} key=${e.pfad}>
        <span class="icon-box"><${Icon} n=${e.icon} /></span><span class="grow medium" style="color:var(--text)">${e.text}</span><${Icon} n="chevron-right" cls="klein subtle" /></a>`)}</div></section>`)}
    </div>
  </div>`;
}

const H = (titel, ...absaetze) => html`<section class="hilfe-abschnitt"><h3>${titel}</h3>${absaetze.map(a => html`<p>${a}</p>`)}</section>`;
export function Hilfe() {
  return html`<div class="seite schmal">
    <${SeitenKopf} titel="Hilfe" untertitel="Kurz erklärt – alles Wichtige für den Alltag" />
    <div class="karte"><div class="karte-inhalt text-inhalt">
      ${H('Rechnung schreiben', '„Neue Rechnung“ auf der Übersicht (am PC auch „Neu → Rechnung“) → Kunde und Objekt wählen → Positionen aus dem Leistungskatalog übernehmen (Text, Einheit und Preis – bei hinterlegtem Kundenpreis dieser – werden eingetragen und bleiben änderbar) → „Speichern“. Dabei wird die Rechnungsnummer vergeben und das Original-PDF abgelegt. Danach „PDF“ → Teilen (WhatsApp, Mail, Dateien …) bzw. am PC herunterladen oder drucken.', 'Solange die Rechnung noch keine Nummer hat, wird jede Eingabe automatisch als Entwurf gesichert.', 'Löschen: in der Liste nach links wischen und den Papierkorb antippen (am PC: Papierkorb in der Zeile) – oder im Beleg ganz unten „Löschen“. Der Beleg kommt in den Papierkorb und lässt sich dort wiederherstellen.')}
      ${H('Zahlungs-QR-Code auf Rechnungen', 'Beim Speichern erhält jede Rechnung einen eigenen SEPA-Zahlungs-QR-Code (EPC-QR-Code, bekannt als „GiroCode“) mit Empfänger, IBAN, ggf. BIC, Betrag in Euro und Verwendungszweck „Rechnung + Nummer“. Er steht unten im PDF neben den Zahlungsdaten, die zusätzlich als Text abgedruckt sind. Die Daten kommen aus der Rechnung und aus Einstellungen → Bankverbindung.', 'Der Code wird beim Speichern festgehalten: Ändert sich später die Bankverbindung, bleiben ältere Rechnungen und ihre PDFs unverändert, bis sie bearbeitet und erneut gespeichert werden. Bei fehlender oder ungültiger IBAN (Prüfziffer) entsteht kein Code – die Einstellungen zeigen das direkt an. Nachträglich erfasste (importierte) Rechnungen erhalten keinen Code.', 'Der Code bereitet eine normale SEPA-Überweisung vor; Ihr Kunde prüft und bestätigt sie in seiner Banking-App. Ob eine Echtzeitüberweisung erfolgt, entscheidet die Bank des Kunden. Nicht jede Banking-App liest diese Codes.')}
      ${H('Angebote: Abrechnungsart', 'Im Angebotsentwurf unter „Abrechnung“ wählen, wie der Endbetrag ausgewiesen wird: automatisch (wie bisher: Summe monatlich und jährlich), einmaliger Gesamtbetrag, monatlich, vierteljährlich, halbjährlich, jährlich oder Gesamtbetrag für einen Zeitraum (Beginn und Ende, ganze Monate). Beispiel: 450 € monatlich → vierteljährlich 1.350 €, jährlich 5.400 €, 01.01.–31.12. 5.400 €.', 'Es wird nur die gewählte Abrechnung ausgewiesen – keine zusätzliche Hochrechnung. Grundlage ist der Jahreswert der regelmäßigen Positionen; einmalige Positionen werden getrennt und nur einmal berechnet. Unter der Summe steht, wie der Betrag entsteht. Das PDF zeigt genau die gespeicherte Fassung.')}
      ${H('Papierkorb', 'Jede Rechnung und jedes Angebot lässt sich löschen – egal ob Entwurf, gespeichert, offen oder bezahlt (in der Liste nach links wischen, am PC über die Zeile, im Beleg über „…“ oder ganz unten „Löschen“). Gelöschte Belege kommen in den Papierkorb unter „Mehr → Papierkorb“. Direkt danach hilft auch „Rückgängig“.', 'Im Papierkorb: „Wiederherstellen“ holt den Beleg unverändert zurück, „Endgültig löschen“ entfernt ihn samt Original-PDF, „Papierkorb leeren“ entfernt alles. Vor dem endgültigen Löschen fragt die App einmal nach. Belege im Papierkorb behalten ihre Nummer. Erst endgültig gelöschte Nummern werden wieder frei und bei der nächsten neuen Rechnung erneut vergeben (immer die kleinste freie Nummer).', 'Alle Aktionen gelten auf allen Geräten. Ein endgültig gelöschter Beleg kehrt weder durch ein anderes Gerät noch durch ein älteres Backup zurück. Wurde derselbe Beleg auf dem anderen Gerät zwischenzeitlich bearbeitet oder wiederhergestellt, bleibt er zur Sicherheit erhalten.', 'Hinweis: Rechnungen sind in der Regel 8 Jahre aufzubewahren (§ 147 AO, § 14b UStG). Die App erinnert daran beim endgültigen Löschen, verhindert es aber nicht.')}
      ${H('Speichern und Rechnungsnummern', 'Nummern werden beim ersten Speichern vergeben (ab 2027 im Format RE2027-001): immer die kleinste freie Nummer des Jahres. Belegt sind alle vorhandenen Rechnungen – auch importierte und solche im Papierkorb. Erst nach dem endgültigen Löschen wird eine Nummer wieder frei. Vorhandene Rechnungen werden nie umnummeriert; jedes Jahr beginnt bei 001. Mit eingerichteter Synchronisierung wird die Nummer mit der zentralen Ablage abgestimmt – iPhone und PC können also nie dieselbe Nummer vergeben. Ohne Internet wird der Beleg gespeichert und erhält seine Nummer beim nächsten Abgleich automatisch.')}
      ${H('Belege bearbeiten', 'Gespeicherte Rechnungen und Angebote bleiben änderbar: Beleg öffnen → „Bearbeiten“ → ändern → „Speichern“. Die Nummer bleibt gleich, es entsteht eine neue Fassung mit neuem Original-PDF. Frühere Fassungen und ihre PDFs bleiben im Verlauf des Belegs erhalten.', '„Änderungen verwerfen“ beendet die Bearbeitung ohne Änderung. Eine angefangene Bearbeitung bleibt nur auf diesem Gerät, bis sie gespeichert wird.', 'Wichtig: Bereits versendete Rechnungen sollten steuerlich nicht nachträglich geändert werden. Im Zweifel die Rechnung löschen und eine neue erstellen oder mit der Steuerberatung abstimmen.')}
      ${H('Verträge (wiederkehrende Reinigung)', 'Unter „Verträge“ einen Vertrag mit Kunde, Objekt, Rhythmus (monatlich, vierteljährlich …), Abrechnungsart (nachträglich oder im Voraus) und Positionen anlegen. Ist ein Zeitraum fällig, erscheint er unter „Zu erledigen“ – ein Tipp legt die Rechnungsentwürfe an. Der Platzhalter [Monatsname] wird zum Leistungsmonat („November 2026“), [Monat] zu „11/2026“. Aus einem angenommenen Angebot mit regelmäßigen Leistungen kann direkt ein Vertrag angelegt werden.')}
      ${H('Zahlungen und offene Posten', 'Rechnung öffnen → „Zahlung“. Teilzahlungen sind möglich. Offene und überfällige Rechnungen zeigt die Übersicht. Die App versendet nie selbst Rechnungen, Erinnerungen oder E-Mails.')}
      ${H('Synchronisierung iPhone ↔ PC', 'Einmal unter „Synchronisierung“ einrichten (privates GitHub-Repository, kostenlos, Anleitung dort). Danach gleicht die App automatisch ab: kurz nach jeder Änderung, beim Öffnen, wenn wieder Internet da ist und jede Minute bei geöffneter App. Auf dem iPhone ist kein Abgleich im Hintergrund möglich (Einschränkung von iOS) – abgeglichen wird beim Öffnen der App.', 'Wird auf zwei Geräten gleichzeitig dasselbe Feld geändert, gilt eine Fassung und die andere wird unter „Abweichungen prüfen“ aufbewahrt. Nichts geht still verloren.')}
      ${H('Offline arbeiten', 'Alle Funktionen außer Abgleich funktionieren ohne Internet. Änderungen werden später automatisch übertragen. Stornieren und Zurücknehmen brauchen eine Verbindung, weil dabei Nummern vergeben bzw. freigegeben werden.')}
      ${H('Datensicherung', 'Jede Änderung wird sofort auf dem Gerät gespeichert. Zusätzlich: automatische Sicherungspunkte auf dem Gerät, der Versionsverlauf der zentralen Ablage (bei Synchronisierung), Backup-Dateien („Datensicherung → Backup jetzt erstellen“) und am PC ein automatischer Sicherungsordner.')}
      ${H('Bestehende Rechnungen importieren', 'Rechnungen → „Importieren“ → PDF-Rechnungen wählen oder Papierrechnung scannen. Die App liest Nummer, Datum, Kunde, Positionen und Betrag aus (gelb markierte Felder bitte prüfen). Gespeichert werden Originalnummer, Originalbetrag und die unveränderte Original-Datei. Es wird keine neue Nummer vergeben.')}
      ${H('Kleinunternehmerregelung', 'Die Anzeige in der Übersicht ist eine Hilfe, keine Steuerberatung: gerechnet wird mit vereinnahmten Entgelten (Zahlungseingängen) plus den in den Einstellungen eingetragenen weiteren Umsätzen. Grenzen und Gründungsjahr in den Einstellungen. Bitte mit der Steuerberatung abstimmen.')}
      ${H('Installation', 'iPhone: in Safari öffnen → Teilen → „Zum Home-Bildschirm“ und Derletal immer vom Home-Bildschirm starten (Safari und Home-Bildschirm haben getrennte Speicher). PC: in Chrome oder Edge öffnen → Symbol „App installieren“ in der Adressleiste.')}
      ${H('Kosten', 'Derletal verursacht keine laufenden Kosten: Die App liegt kostenlos auf GitHub Pages, die Daten auf Ihren Geräten und – bei Synchronisierung – verschlüsselt in Ihrem kostenlosen privaten GitHub-Repository.')}
    </div></div>
  </div>`;
}
