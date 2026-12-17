/* kaufmännische Logik (identisch zur Excel-Anwendung).
   Läuft im Browser (global "Logik") und in Node (require) für die Tests. */
(function (root) {
  'use strict';

  const INTERVALLE = [ // Bezeichnung, Einsätze pro Jahr (wie Excel „Listen“)
    ['einmalig', 0], ['werktäglich (Mo–Fr)', 260], ['3× wöchentlich', 156], ['2× wöchentlich', 104],
    ['wöchentlich', 52], ['14-täglich', 26], ['monatlich', 12], ['quartalsweise', 4],
    ['halbjährlich', 2], ['jährlich', 1]];
  const EINHEITEN = ['Psch.', 'Monat(e)', 'Std.', 'm²', 'Einsatz', 'Stk.', 'lfm', 'Fenster', 'Tag(e)'];
  const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

  // Excel-ROUND: kaufmännisch (halb weg von 0), auf 15 signifikante Stellen wie Excel
  function round2(x) {
    x = Number(x) || 0;
    if (x === 0) return 0;
    const s = x < 0 ? -1 : 1;
    const a = Number(Math.abs(x).toPrecision(15));
    return s * Number(Math.round(Number(a + 'e2')) + 'e-2');
  }
  const num = v => (v === '' || v === null || v === undefined || isNaN(Number(v))) ? 0 : Number(v);

  // ---------- Datum (lokale Kalendertage, Format ISO "JJJJ-MM-TT")
  function iso(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function parseIso(s) { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); }
  function heute() { return iso(new Date()); }
  function plusTage(s, n) { const d = parseIso(s); d.setDate(d.getDate() + num(n)); return iso(d); }
  function monatsende(s) { const d = parseIso(s); return iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)); }
  function dt(s) { if (!s) return ''; const [y, m, d] = String(s).split('-'); return d + '.' + m + '.' + y; }
  function jahr(s) { return Number(String(s).slice(0, 4)); }

  // ---------- Zahlen deutsch
  function zahl(x, stellen) {
    x = Number(x) || 0;
    const neg = x < 0;
    let [g, n] = Math.abs(x).toFixed(stellen).split('.');
    g = g.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (neg ? '-' : '') + g + (n ? ',' + n : '');
  }
  const eur = x => zahl(round2(x), 2) + ' €';
  // Menge wie Excel-Format „Standard“: ohne überflüssige Nachkommastellen
  function menge(x) {
    x = Number(x) || 0;
    const t = String(Number(x.toPrecision(10)));
    const [g, n] = t.replace('-', '').split('.');
    return (x < 0 ? '-' : '') + g.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (n ? ',' + n : '');
  }
  // Eingabe „1.234,5“ oder „1234.5“ -> Zahl
  function parseZahl(s) {
    if (typeof s === 'number') return s;
    s = String(s || '').trim().replace(/\s|€/g, '');
    if (!s) return 0;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    const v = Number(s);
    return isNaN(v) ? 0 : v;
  }

  function einsaetze(intervall) {
    const e = INTERVALLE.find(i => i[0] === intervall);
    return e ? e[1] : null;
  }

  // ---------- Positionen
  function posBetrag(p) {
    if (!num(p.menge) || p.preis === '' || p.preis === null || p.preis === undefined) return 0;
    return round2(num(p.menge) * num(p.preis));
  }

  // Angebot: Betrag je Position; Monat/Jahr bei regelmäßigen Leistungen
  function angebotSummen(pos) {
    let einmalig = 0, monat = 0, jahrS = 0;
    const zeilen = pos.map(p => {
      const betrag = posBetrag(p);
      const e = einsaetze(p.intervall);
      const z = { betrag, monat: 0, jahr: 0 };
      if (e) { z.jahr = round2(betrag * e); z.monat = round2(betrag * e / 12); }
      if (p.intervall === 'einmalig') einmalig += betrag;
      monat += z.monat; jahrS += z.jahr;
      return z;
    });
    return { zeilen, einmalig: round2(einmalig), monat: round2(monat), jahr: round2(jahrS) };
  }
  // Summenzeilen im Angebotsdokument
  function angebotSummenZeilen(s) {
    const nurEinmalig = s.monat === 0 && s.jahr === 0;
    const z = [];
    if (s.einmalig !== 0 || nurEinmalig) z.push([nurEinmalig ? 'Gesamtbetrag' : 'Summe einmalig', s.einmalig]);
    if (s.monat !== 0) z.push(['Summe monatlich', s.monat]);
    if (s.jahr !== 0) z.push(['Summe jährlich', s.jahr]);
    return z;
  }

  // Rechnung
  function rechnungSummen(pos, ku, ustSatz) {
    const zeilen = pos.map(p => ({ betrag: posBetrag(p) }));
    const netto = round2(zeilen.reduce((a, z) => a + z.betrag, 0));
    const satz = ku ? 0 : num(ustSatz);
    const ust = round2(netto * satz);
    return { zeilen, netto, ust, satz, gesamt: round2(netto + ust) };
  }
  function rechnungSummenZeilen(s, ku) {
    if (ku) return [['Gesamtbetrag', s.gesamt]];
    return [['Nettobetrag', s.netto], ['zzgl. USt ' + Math.round(s.satz * 100) + ' %', s.ust], ['Gesamtbetrag', s.gesamt]];
  }

  // Platzhalter [Monat] / [Monatsname] (Bezugsdatum = Leistungszeitraum von, sonst Rechnungsdatum)
  function platzhalterRechnung(text, refDatum) {
    const d = parseIso(refDatum);
    const tok = String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
    const name = MONATE[d.getMonth()] + ' ' + d.getFullYear();
    return trimX(String(text || '').split('[Monatsname]').join(name).split('[Monat]').join(tok));
  }
  function platzhalterAngebot(text) {
    return trimX(String(text || '').split('([Monatsname])').join('').split('[Monatsname]').join('').split('[Monat]').join(''));
  }
  function trimX(s) { return s.replace(/ +/g, ' ').trim(); } // wie Excel TRIM

  // Rechnungsdaten ableiten
  function rechnungDaten(r, einst, kunde) {
    const datum = r.datum || heute();
    const von = r.von || '';
    const bis = r.bis || (von ? monatsende(von) : '');
    const ref = von || datum;
    let ziel;
    if (r.ziel !== '' && r.ziel !== null && r.ziel !== undefined) ziel = num(r.ziel);
    else if (kunde && kunde.ziel !== '' && kunde.ziel !== null && kunde.ziel !== undefined) ziel = num(kunde.ziel);
    else ziel = num(einst.zahlungsziel);
    return { datum, von, bis, ref, ziel, faellig: plusTage(datum, ziel),
      zeitraum: von ? dt(von) + ' – ' + dt(bis) : 'entspricht Rechnungsdatum' };
  }

  function anredeZeile(k) {
    const nm = String((k && (k.zusatz || k.name)) || '').trim();
    const nach = nm.split(/\s+/).pop();
    if (k && k.anrede === 'Herr') return 'Sehr geehrter Herr ' + nach + ',';
    if (k && k.anrede === 'Frau') return 'Sehr geehrte Frau ' + nach + ',';
    return 'Sehr geehrte Damen und Herren,';
  }

  // ---------- Nummernkreise
  // Rechnung: Präfix + Jahr + 3-stellig (RE2026020); Angebot: Präfix-Jahr-NNN (ANG-2026-001)
  function lfdAusNummer(nr, prefix, j) {
    const s = String(nr || '').replace(/-/g, '');
    const p = String(prefix).replace(/-/g, '') + j;
    if (!s.startsWith(p)) return 0;
    const n = Number(s.slice(p.length));
    return isNaN(n) ? 0 : n;
  }
  function naechsteNummer(art, datum, einst, vorhandene) {
    const j = jahr(datum);
    const k = art === 'RE' ? einst.reKreis : einst.angKreis;
    const prefix = art === 'RE' ? einst.rePrefix : einst.angPrefix;
    let max = (k && Number(k.jahr) === j) ? num(k.letzte) : 0;
    for (const nr of vorhandene) max = Math.max(max, lfdAusNummer(nr, prefix, j));
    const lfd = String(max + 1).padStart(3, '0');
    return art === 'RE' ? prefix + j + lfd : prefix + '-' + j + '-' + lfd;
  }

  // ---------- Zahlungsstatus (wie Rechnungsliste)
  function bezahlt(r) { return round2((r.zahlungen || []).reduce((a, z) => a + num(z.betrag), 0)); }
  function rechnungStatus(r, gesamt, stichtag) {
    if (!r.nr) return 'Entwurf';
    if (r.art === 'storno') return 'Storno';
    if (r.storniertDurch) return 'Storniert';
    const b = bezahlt(r);
    if (b >= gesamt) return 'Bezahlt';
    if ((stichtag || heute()) > r.faellig) return 'Überfällig';
    if (b > 0) return 'Teilweise bezahlt';
    return 'Offen';
  }
  function offen(r, gesamt) {
    if (!r.nr || r.art === 'storno' || r.storniertDurch) return 0;
    return round2(gesamt - bezahlt(r));
  }
  function angebotStatus(a, stichtag) {
    if (!a.nr) return 'Entwurf';
    if (a.status === 'Angenommen' || a.status === 'Abgelehnt') return a.status;
    if (a.gueltigBis && (stichtag || heute()) > a.gueltigBis) return 'Abgelaufen';
    return 'Offen';
  }

  const api = { INTERVALLE, EINHEITEN, MONATE, round2, num, iso, parseIso, heute, plusTage, monatsende, dt, jahr,
    zahl, eur, menge, parseZahl, einsaetze, posBetrag, angebotSummen, angebotSummenZeilen, rechnungSummen,
    rechnungSummenZeilen, platzhalterRechnung, platzhalterAngebot, rechnungDaten, anredeZeile, lfdAusNummer,
    naechsteNummer, bezahlt, rechnungStatus, offen, angebotStatus };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Logik = api;
})(typeof self !== 'undefined' ? self : this);
