// Kaufmännische Logik (aus v1.0 übernommen und um Verträge/Objekte ergänzt).
// Die Funktionen arbeiten auf einem „Kontext“ (Arrays + Einstellungen) bzw. direkt auf einem Gesamtstand,
// damit Nummernvergabe lokal und im Abgleich mit der zentralen Ablage identisch abläuft.
const L = globalThis.Logik;

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const klon = o => o === undefined ? undefined : JSON.parse(JSON.stringify(o));
export const jetztIso = () => new Date().toISOString();

// Standardtexte (allgemeine Vorschläge – keine Unternehmensdaten)
export const STANDARD = {
  firma: { name: '', inhaber: '', strasse: '', plz: '', ort: '', tel: '', mail: '', web: '', stnr: '', widnr: '', bank: '', kontoinhaber: '', iban: '', bic: '' },
  zahlungsziel: 7, gueltigkeit: 30, ku: true, ustSatz: 0.19,
  kuText: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet (Kleinunternehmerregelung).',
  angPrefix: 'ANG', rePrefix: 'RE', angKreis: { jahr: new Date().getFullYear(), letzte: 0 }, reKreis: { jahr: new Date().getFullYear(), letzte: 0 },
  texte: {
    angEinleitung: 'vielen Dank für Ihre Anfrage. Gerne unterbreiten wir Ihnen für die Reinigung Ihres Objekts folgendes Angebot:',
    angBedingungen: 'Alle Preise sind Endpreise. Regelmäßige Leistungen werden monatlich nachträglich abgerechnet; einmalige Leistungen nach Ausführung. Zusätzliche, nicht im Angebot enthaltene Leistungen werden nach vorheriger Absprache gesondert berechnet. An dieses Angebot halten wir uns bis zum angegebenen Gültigkeitsdatum gebunden.',
    angSchluss: 'Wir würden uns freuen, den Auftrag für Sie ausführen zu dürfen. Für Rückfragen stehen wir Ihnen jederzeit gerne zur Verfügung.',
    reEinleitung: 'Vielen Dank für Ihren Auftrag. Wir berechnen Ihnen folgende Leistungen:',
    gruss: 'Mit freundlichen Grüßen',
  },
  grenzeVorjahr: 25000, grenzeLfd: 100000, gruendungsjahr: '', zusatzUmsatz: {}, reFormatNeuAb: 2027,
};
export function einstNormalisieren(roh) {
  if (!roh) return null;
  const e = Object.assign(klon(STANDARD), roh, { firma: Object.assign(klon(STANDARD.firma), roh.firma), texte: Object.assign(klon(STANDARD.texte), roh.texte) });
  const z = Object.assign({}, roh.zusatzUmsatz || {});
  if (L.num(roh.umsatzVorjahr2025) && z[2025] === undefined) z[2025] = L.num(roh.umsatzVorjahr2025);
  if (L.num(roh.altumsatz2026) && z[2026] === undefined) z[2026] = L.num(roh.altumsatz2026);
  e.zusatzUmsatz = z;
  return e;
}

// Kontext aus einem Gesamtstand (Abgleich) bzw. aus dem App-Zustand
export function kontextAusStand(st) {
  const m = st.meta || {};
  return {
    einst: einstNormalisieren(m.einstellungen && m.einstellungen.wert),
    logo: m.logo ? m.logo.wert : null,
    nummern: (m.nummern && m.nummern.wert) || { RE: {}, ANG: {} },
    kunden: Object.values(st.kunden || {}), leistungen: Object.values(st.leistungen || {}),
    angebote: Object.values(st.angebote || {}), rechnungen: Object.values(st.rechnungen || {}), vertraege: Object.values(st.vertraege || {}),
  };
}

export const kundeVon = (c, id) => c.kunden.find(k => k.id === id);
export const leistungVon = (c, id) => c.leistungen.find(l => l.id === id);

/* ---------- Objekte ---------- */
export function objektText(o) {
  return [o.bezeichnung, o.strasse, [o.plz, o.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}
export function kundenObjekte(k) {
  if (!k) return [];
  const l = (k.objekte || []).map(o => ({ ...o, text: objektText(o) }));
  return l;
}
export function alleObjekte(c) {
  const out = [];
  for (const k of c.kunden) for (const o of (k.objekte || [])) out.push({ ...o, text: objektText(o), kunde: k });
  return out.sort((a, b) => (a.kunde.name || '').localeCompare(b.kunde.name || '', 'de') || a.text.localeCompare(b.text, 'de'));
}
export function objektVon(c, objektId) {
  for (const k of c.kunden) { const o = (k.objekte || []).find(x => x.id === objektId); if (o) return { ...o, text: objektText(o), kunde: k }; }
  return null;
}
// Gehört ein Beleg/Vertrag zu diesem Objekt? (über objektId, sonst über die Objektangabe)
export const gehoertZuObjekt = (b, o) => (b.objektId && b.objektId === o.id) || (!b.objektId && b.objekt && b.objekt === o.text && (b.kundeId === o.kunde.id || (b.kunde && b.kunde.nr === o.kunde.nr)));

/* ---------- Belege ---------- */
export function kundeSnap(k) { return k ? { nr: k.nr, name: k.name, zusatz: k.zusatz, anrede: k.anrede, strasse: k.strasse, plz: k.plz, ort: k.ort } : {}; }
function texteSnap(einst) {
  const t = einst.texte;
  return { einleitung: t.reEinleitung, kuText: einst.kuText, gruss: t.gruss, bedingungen: t.angBedingungen, schluss: t.angSchluss, zahlungsziel: einst.zahlungsziel };
}
export function rechnungVoll(c, r) {
  if (r.nr) return r;
  const k = kundeVon(c, r.kundeId);
  const d = L.rechnungDaten({ datum: r.datum, von: r.von, bis: r.bis, ziel: r.zielEingabe }, c.einst, k);
  return Object.assign({}, r, d, { kunde: kundeSnap(k), ku: c.einst.ku, ustSatz: c.einst.ustSatz, texte: texteSnap(c.einst), firma: c.einst.firma });
}
export function angebotVoll(c, a) {
  if (a.nr) return a;
  const k = kundeVon(c, a.kundeId);
  const datum = a.datum || L.heute();
  const tage = a.tage !== '' && a.tage !== undefined && a.tage !== null ? L.num(a.tage) : c.einst.gueltigkeit;
  return Object.assign({}, a, { datum, gueltigBis: L.plusTage(datum, tage), kunde: kundeSnap(k), ku: c.einst.ku, ustSatz: c.einst.ustSatz,
    betreff: a.betreff || 'Angebot über Reinigungsleistungen', einleitung: a.einleitung || c.einst.texte.angEinleitung, texte: texteSnap(c.einst), firma: c.einst.firma });
}
export const aktivePos = b => (b.positionen || []).filter(p => String(p.text || '').trim() || L.num(p.menge) || p.leistungId);
export function histSumme(r) {
  const gesamt = L.round2(L.num(r.betrag));
  const satz = r.ku ? 0 : L.num(r.ustSatz);
  const netto = r.netto !== '' && r.netto !== null && r.netto !== undefined ? L.round2(L.num(r.netto)) : (satz ? L.round2(gesamt / (1 + satz)) : gesamt);
  return { zeilen: (r.positionen || []).map(p => ({ betrag: L.posBetrag(p) })), netto, ust: L.round2(gesamt - netto), satz, gesamt };
}
export function reSumme(c, r) {
  if (r.historisch) return histSumme(r);
  const v = rechnungVoll(c, r); return L.rechnungSummen(aktivePos(v), v.ku !== false, v.ustSatz);
}
export function reInfo(c, r) {
  const s = reSumme(c, r);
  const v = rechnungVoll(c, r);
  const status = r.festschreibenAngefordert && !r.nr ? 'Vorgemerkt' : L.rechnungStatus(v, s.gesamt);
  return { s, gesamt: s.gesamt, status, offen: L.offen(v, s.gesamt), bezahlt: L.bezahlt(r), faellig: v.faellig, kunde: r.nr ? r.kunde : kundeSnap(kundeVon(c, r.kundeId)) };
}
// Summen eines Angebots inkl. gewählter Abrechnungsart (s.end: Endsumme, wie sie im Angebot/PDF steht)
export function angSumme(c, a) {
  const s = L.angebotSummen(aktivePos(angebotVoll(c, a)));
  s.end = L.angebotEndsumme(s, a.abrechnung);
  return s;
}
export function angBetragText(s) {
  if (s.end && s.end.art !== 'auto') return s.end.kurz;
  return L.angebotSummenZeilen(s).map(x => (x[0] === 'Summe monatlich' ? L.eur(x[1]) + ' / Monat' : x[0] === 'Summe jährlich' ? L.eur(x[1]) + ' / Jahr' : L.eur(x[1]))).join(' · ');
}
export function angInfo(c, a) {
  const s = angSumme(c, a);
  return { s, status: a.festschreibenAngefordert && !a.nr ? 'Vorgemerkt' : L.angebotStatus(a), kunde: a.nr ? a.kunde : kundeSnap(kundeVon(c, a.kundeId)), text: angBetragText(s),
    haupt: s.end.haupt, hauptText: s.end.kurz };
}

// Vollständigkeitsprüfung vor dem Festschreiben (wie Excel-Spalte „Prüfung“)
export function pruefen(c, typ, b) {
  const f = [];
  const k = kundeVon(c, b.kundeId);
  if (!k) f.push('Bitte einen Kunden auswählen.');
  else if ((k.objekte || []).length > 1 && !b.objekt) f.push('Der Kunde hat mehrere Objekte – bitte eines auswählen.');
  const pos = aktivePos(b);
  if (!pos.length) f.push('Bitte mindestens eine Position erfassen.');
  pos.forEach((p, i) => {
    const n = 'Position ' + (i + 1) + ': ';
    if (!String(p.text || '').trim()) f.push(n + 'Beschreibung fehlt.');
    else if (!L.num(p.menge)) f.push(n + 'Menge fehlt.');
    else if (!p.einheit) f.push(n + 'Einheit fehlt.');
    else if (p.preis === '' || p.preis === null || p.preis === undefined) f.push(n + 'Preis fehlt.');
    else if (typ === 'ANG' && !p.intervall) f.push(n + 'Intervall fehlt.');
  });
  if (typ === 'ANG' && pos.length && pos.every(p => p.intervall)) f.push(...L.angebotEndsumme(L.angebotSummen(pos), b.abrechnung).fehler);
  if (typ === 'RE') {
    if (b.bis && !b.von) f.push('Leistungszeitraum: bitte auch „von“ angeben.');
    if (b.von && b.bis && b.bis < b.von) f.push('Leistungszeitraum: „bis“ liegt vor „von“.');
  }
  if (!c.einst || !c.einst.firma || !c.einst.firma.name) f.push('Bitte zuerst die Unternehmensdaten in den Einstellungen eintragen.');
  return f;
}

export function neuerBeleg(typ) {
  const b = { id: uid(), nr: null, kundeId: '', objekt: '', objektId: '', datum: L.heute(), positionen: [leerePos()], erstellt: jetztIso() };
  if (typ === 'RE') Object.assign(b, { art: 'rechnung', von: '', bis: '', zielEingabe: '', angebotNr: '', hinweis: '', monatlich: false, zahlungen: [] });
  else Object.assign(b, { tage: '', betreff: '', einleitung: '', hinweise: '', status: '' });
  return b;
}
export function leerePos() { return { leistungId: '', text: '', menge: '', einheit: '', preis: '', intervall: '' }; }

/* ---------- Nummern (v3.4: kleinste freie Nummer nach tatsächlichem Bestand) ----------
   Belegt ist eine Nummer genau dann, wenn ein Beleg mit ihr im Datenbestand liegt – auch im Papierkorb (er behält seine
   Nummer). Erst das endgültige Löschen gibt sie frei; die nächste Vergabe nimmt dann die kleinste freie Nummer des Jahres.
   Vorhandene Belege werden nie umnummeriert. Doppelte Vergabe zwischen Geräten ist ausgeschlossen, weil Nummern bei
   eingerichtetem Abgleich nur auf dem zentralen Stand vergeben werden (sha-geprüft, bei Konkurrenz neu zusammengeführt).
   Das Nummernregister (meta „nummern“) ist nur noch ein Protokoll der von der App je vergebenen Nummern; es belegt nichts.
   Nummernkreis in den Einstellungen („bereits vergeben bis“): Nummern bis einschließlich dieses Werts gelten als außerhalb
   der App vergeben (z. B. in Excel) und werden nie verwendet. Frühere Versionen haben den Wert bei jeder Vergabe
   hochgezählt; Werte, die nur aus dieser Zählung stammen (im Protokoll stehen), werden deshalb übergangen. */
export function belegteNummern(c, typ) {
  const l = typ === 'RE' ? c.rechnungen : (c.angebote || []).concat(c.angeboteEntfernt || []);
  return l.filter(x => x && x.nr).map(x => x.nr);
}
function lfdVon(typ, nr, einst, j) {
  if (typ === 'RE') { const t = L.nummerTeile(nr); return t && t.jahr === j ? t.lfd : 0; }
  return L.lfdAusNummer(nr, einst.angPrefix, j);
}
// Untergrenze des Jahres j: manuell gesetzter Kreis-Wert, ohne die nur hochgezählten (protokollierten) App-Nummern
export function nummernUntergrenze(c, typ, j) {
  const k = typ === 'RE' ? c.einst.reKreis : c.einst.angKreis;
  if (!k || Number(k.jahr) !== Number(j)) return 0;
  const prot = new Set(Object.values((c.nummern && c.nummern[typ]) || {}).map(nr => lfdVon(typ, nr, c.einst, j)).filter(Boolean));
  let g = Math.max(0, Math.floor(L.num(k.letzte)));
  while (g > 0 && prot.has(g)) g--;
  return g;
}
const nummerBilden = (typ, j, lfd, einst) => typ === 'RE' ? L.reNummer(j, lfd, einst) : einst.angPrefix + '-' + j + '-' + String(lfd).padStart(3, '0');
export function freieNummer(c, typ, datum) {
  const j = L.jahr(datum || L.heute());
  const belegt = belegteNummern(c, typ);
  const lfds = new Set(belegt.map(nr => lfdVon(typ, nr, c.einst, j)).filter(Boolean));
  const schl = new Set(belegt.map(L.nrSchluessel));
  let lfd = nummernUntergrenze(c, typ, j) + 1;
  while (lfds.has(lfd) || schl.has(L.nrSchluessel(nummerBilden(typ, j, lfd, c.einst)))) lfd++;
  return nummerBilden(typ, j, lfd, c.einst);
}
function registrieren(st, art, nr, frei) {
  st.meta = st.meta || {};
  const reg = klon((st.meta.nummern && st.meta.nummern.wert) || { RE: {}, ANG: {} });
  reg[art] = reg[art] || {};
  if (nr) reg[art][L.nrSchluessel(nr)] = nr;
  if (frei) delete reg[art][L.nrSchluessel(frei)];
  st.meta.nummern = { id: 'nummern', wert: reg };
}
export function naechsteNummerVorschau(c, typ, datum) {
  return freieNummer(c, typ, datum || L.heute());
}

/* Speichern im Gesamtstand (intern weiterhin „festschreiben“): Nummer vergeben, Beleg mit allen Angaben (Kunde, Firma, Texte)
   als Fassung 1 ablegen; das Original-PDF entsteht im selben Vorgang (original.js). Wirft bei unvollständigem Beleg.
   Gestaltungsversion für neu gespeicherte Belege (lib/pdf.js); bisherige Belege ohne Angabe bleiben Gestaltung 1 */
const LAYOUT_AKTUELL = () => (globalThis.PDF && globalThis.PDF.LAYOUT) || 2;
function fassungBilden(c, typ, v, nr, jetzt) {
  const fest = Object.assign(klon(v), { nr, festgeschrieben: jetzt, geaendert: jetzt, layout: LAYOUT_AKTUELL() });
  for (const x of ['festschreibenAngefordert', 'festschreibenFehler', 'original', 'rekonstruktion', 'epc', 'epcFehler']) delete fest[x];
  fest.positionen = aktivePos(fest).map(p => typ === 'RE' ? Object.assign({}, p, { vorlage: p.text, text: L.platzhalterRechnung(p.text, fest.von || fest.datum) })
    : Object.assign({}, p, { text: L.platzhalterAngebot(p.text) }));
  if (typ === 'RE') {
    fest.ziel = v.ziel;
    // Zahlungs-QR-Code aus den gespeicherten Daten erzeugen und mit dieser Fassung ablegen
    const q = zahlungsQR(fest, reSumme(c, fest).gesamt);
    if (q) { fest.epc = q.ok ? q.text : ''; if (!q.ok) fest.epcFehler = q.fehler.join(' · '); }
  }
  return fest;
}
export function festschreibenImStand(st, typ, id, jetzt) {
  jetzt = jetzt || jetztIso();
  const store = typ === 'RE' ? 'rechnungen' : 'angebote';
  const b = st[store] && st[store][id];
  if (!b) throw new Error('Beleg nicht gefunden');
  if (b.nr) return { nr: b.nr, schon: true };
  const c = kontextAusStand(st);
  const f = pruefen(c, typ, b);
  if (f.length) throw new Error(f.join(' '));
  const v = typ === 'RE' ? rechnungVoll(c, b) : angebotVoll(c, b);
  const nr = freieNummer(c, typ, v.datum);
  const fest = fassungBilden(c, typ, v, nr, jetzt);
  st[store][id] = fest;
  registrieren(st, typ, nr);
  return { nr };
}
/* ---------- Gespeicherte Belege bearbeiten (v3.3) ----------
   „Bearbeiten“ erzeugt aus dem gespeicherten Beleg einen Arbeitsstand (nur auf diesem Gerät, siehe aktionen.js); „Speichern“
   legt daraus eine neue Fassung mit derselben Nummer an: aktuelle Kunden- und Firmendaten, neues Original-PDF mit neuem
   SHA-256-Prüfwert. Die bisherige Fassung bleibt mit ihrem Original-PDF in b.vorFassungen nachvollziehbar. Zahlungen, Status,
   Notiz und Papierkorb-Vermerke bleiben erhalten. Die Nummer und das Nummernregister bleiben unverändert. */
export const FASSUNG_BEHALTEN = ['zahlungen', 'storniertDurch', 'status', 'dateiId', 'dateiName', 'erinnerung', 'notizIntern', 'versendet',
  'entfernt', 'wiederhergestellt', 'entferntGeraet', 'entferntStatus', 'art', 'stornoVon', 'stornoVonDatum', 'erstellt', 'vertragId'];
const SNAPSHOT = ['kunde', 'firma', 'texte', 'ku', 'ustSatz', 'faellig', 'ziel', 'ref', 'zeitraum', 'layout', 'original', 'rekonstruktion', 'epc', 'epcFehler',
  'gueltigBis', 'vorFassungen', 'fassung', 'festgeschrieben', 'nr', 'geaendert', 'festschreibenAngefordert', 'festschreibenFehler'];
export const bearbeitbar = b => !!(b && b.nr && !b.historisch);
export function bearbeitungsEntwurf(c, b) {
  const k = c.kunden.find(x => x.id === b.kundeId) || c.kunden.find(x => b.kunde && x.nr === b.kunde.nr);
  const e = klon(b);
  for (const x of SNAPSHOT.concat(FASSUNG_BEHALTEN)) delete e[x];
  e.kundeId = k ? k.id : (b.kundeId || '');
  e.positionen = (b.positionen || []).map(p => { const q = Object.assign({}, p, { text: p.vorlage || p.text }); delete q.vorlage; return q; });
  if (!e.positionen.length) e.positionen = [leerePos()];
  return e;
}
export function neueFassungImStand(st, typ, id, entwurf, jetzt) {
  jetzt = jetzt || jetztIso();
  const store = typ === 'RE' ? 'rechnungen' : 'angebote';
  const alt = st[store] && st[store][id];
  if (!alt || !alt.nr) throw new Error('Beleg nicht gefunden');
  if (alt.historisch) throw new Error('Importierte Rechnungen werden über „Erfasste Angaben korrigieren“ geändert.');
  const c = kontextAusStand(st);
  const b = klon(entwurf);
  for (const x of SNAPSHOT.concat(FASSUNG_BEHALTEN)) delete b[x];
  b.id = id; b.nr = null;
  const f = pruefen(c, typ, b);
  if (f.length) throw new Error(f.join(' '));
  const v = typ === 'RE' ? rechnungVoll(c, b) : angebotVoll(c, b);
  const fest = fassungBilden(c, typ, v, alt.nr, jetzt);
  for (const x of FASSUNG_BEHALTEN) { if (alt[x] !== undefined) fest[x] = klon(alt[x]); else delete fest[x]; }
  fest.fassung = (alt.fassung || 1) + 1;
  fest.vorFassungen = (alt.vorFassungen || []).concat({ fassung: alt.fassung || 1, gespeichert: alt.festgeschrieben || '', datum: alt.datum || '',
    original: alt.original || null, rekonstruktion: alt.rekonstruktion || null });
  st[store][id] = fest;
  return { nr: alt.nr, fassung: fest.fassung };
}
// Storno: Stornorechnung mit eigener Nummer und negativen Beträgen; Original erhält den Vermerk
export function stornoImStand(st, id, jetzt, heute) {
  jetzt = jetzt || jetztIso(); heute = heute || L.heute();
  const r = st.rechnungen[id];
  if (!r || !r.nr) throw new Error('Rechnung nicht gefunden');
  if (r.art === 'storno' || r.storniertDurch) return { schon: true, nr: r.storniertDurch };
  const c = kontextAusStand(st);
  const nr = freieNummer(c, 'RE', heute);
  const s = klon(r);
  const sid = uid();
  Object.assign(s, { id: sid, nr, art: 'storno', datum: heute, faellig: heute, stornoVon: r.nr, stornoVonDatum: r.datum, zahlungen: [], monatlich: false,
    hinweis: '', festgeschrieben: jetzt, geaendert: jetzt, erstellt: jetzt, vertragId: r.vertragId || '',
    positionen: (r.positionen || []).map(p => Object.assign({}, p, { preis: -L.num(p.preis) })), layout: LAYOUT_AKTUELL() });
  delete s.original; delete s.rekonstruktion;
  if (r.historisch) { s.betrag = -L.num(r.betrag); if (r.netto !== '' && r.netto !== undefined) s.netto = -L.num(r.netto); delete s.dateiId; delete s.dateiName; }
  st.rechnungen[sid] = s;
  st.rechnungen[id] = Object.assign(klon(r), { storniertDurch: nr, geaendert: jetzt });
  registrieren(st, 'RE', nr);
  return { nr, id: sid };
}
// Letzte Rechnung zurücknehmen (nur versehentlich festgeschrieben, nicht versendet): wird wieder Entwurf, Nummer frei
export function darfZuruecknehmen(c, r) {
  if (!r || !r.nr || r.historisch || r.art === 'storno' || r.storniertDurch || (r.zahlungen || []).length) return false;
  const letzte = c.rechnungen.filter(x => x.nr && !x.historisch && L.jahr(x.datum) === L.jahr(r.datum)).sort((a, b) => L.nrSchluessel(b.nr).localeCompare(L.nrSchluessel(a.nr)))[0];
  if (!letzte || letzte.id !== r.id) return false;
  // Keine spätere Nummer im Register (z. B. auf dem anderen Gerät vergeben)
  const t = L.nummerTeile(r.nr);
  return !Object.values((c.nummern || {}).RE || {}).some(nr => { const x = L.nummerTeile(nr); return x && t && x.jahr === t.jahr && x.lfd > t.lfd; });
}
export function zuruecknehmenImStand(st, id, jetzt) {
  jetzt = jetzt || jetztIso();
  const r = st.rechnungen[id];
  const c = kontextAusStand(st);
  if (!darfZuruecknehmen(c, r)) throw new Error('Diese Rechnung kann nicht mehr zurückgenommen werden (nur die zuletzt vergebene Nummer ohne Zahlungen).');
  const k = c.kunden.find(x => x.id === r.kundeId) || c.kunden.find(x => r.kunde && x.nr === r.kunde.nr);
  const e = klon(r);
  Object.assign(e, { nr: null, kundeId: k ? k.id : e.kundeId, festgeschrieben: null, geaendert: jetzt, positionen: (r.positionen || []).map(p => Object.assign({}, p, { text: p.vorlage || p.text })) });
  for (const x of ['kunde', 'firma', 'texte', 'ku', 'ustSatz', 'faellig', 'ziel', 'ref', 'zeitraum', 'layout', 'original', 'rekonstruktion']) delete e[x];
  st.rechnungen[id] = e;
  registrieren(st, 'RE', null, r.nr);
  const ein = st.meta.einstellungen && st.meta.einstellungen.wert;
  if (ein) {
    const j = L.jahr(r.datum), lfd = L.lfdAusNummer(r.nr, ein.rePrefix, j);
    if (ein.reKreis && Number(ein.reKreis.jahr) === j && Number(ein.reKreis.letzte) === lfd) ein.reKreis.letzte = lfd - 1;
  }
  return { nr: r.nr };
}
// Alle vorgemerkten Festschreibungen (offline angefordert) in Reihenfolge der Anforderung ausführen
export function vorgemerkteFestschreiben(st, jetzt) {
  const out = [];
  const liste = [];
  for (const [store, typ] of [['rechnungen', 'RE'], ['angebote', 'ANG']]) for (const b of Object.values(st[store] || {})) if (!b.nr && b.festschreibenAngefordert) liste.push({ typ, b, store });
  liste.sort((x, y) => String(x.b.festschreibenAngefordert).localeCompare(String(y.b.festschreibenAngefordert)));
  for (const { typ, b, store } of liste) {
    try { out.push({ typ, id: b.id, ...festschreibenImStand(st, typ, b.id, jetzt) }); }
    catch (e) { st[store][b.id] = Object.assign(klon(b), { festschreibenAngefordert: null, festschreibenFehler: e.message }); out.push({ typ, id: b.id, fehler: e.message }); }
  }
  return out;
}

/* ---------- SEPA-Zahlungs-QR-Code (EPC) ----------
   Empfänger und IBAN aus den Unternehmensdaten des Belegs (bei festgeschriebenen: der gespeicherte Stand), Betrag = Rechnungsbetrag,
   Verwendungszweck = Rechnungsnummer. null = für diesen Beleg nicht vorgesehen (Storno, importiert, Betrag ≤ 0). */
export function zahlungsQR(r, gesamt) {
  const E = globalThis.EPC;
  if (!E || r.art === 'storno' || r.historisch || !(gesamt > 0)) return null;
  const f = r.firma || {};
  return E.daten({ empfaenger: f.kontoinhaber || f.inhaber || f.name, iban: f.iban, bic: f.bic, betrag: gesamt, zweck: 'Rechnung ' + (r.nr || '') });
}
// Für Entwürfe: Hinweise, warum beim Festschreiben kein QR-Code entstehen würde (blockiert das Festschreiben nicht)
export function zahlungsQRHinweise(c, r) {
  const v = rechnungVoll(c, r); const g = reSumme(c, r).gesamt;
  const q = zahlungsQR({ ...v, nr: 'X' }, g);
  return q && !q.ok ? q.fehler : [];
}

/* ---------- Ableitungen aus bestehenden Belegen ---------- */
export function folgeEntwurf(c, r) {
  const ref = L.parseIso(r.von || r.datum);
  const von = L.iso(new Date(ref.getFullYear(), ref.getMonth() + 1, 1));
  const k = c.kunden.find(x => x.id === r.kundeId) || c.kunden.find(x => r.kunde && x.nr === r.kunde.nr);
  const e = neuerBeleg('RE');
  return Object.assign(e, { kundeId: k ? k.id : '', objekt: r.objekt || '', objektId: r.objektId || '', von: r.von ? von : '', bis: r.von ? L.monatsende(von) : '', zielEingabe: r.zielEingabe || '',
    angebotNr: r.angebotNr || '', monatlich: !!r.monatlich, vertragId: r.vertragId || '', geaendert: jetztIso(),
    positionen: (r.positionen || []).map(p => ({ leistungId: p.leistungId || '', text: p.vorlage || p.text, menge: p.menge, einheit: p.einheit, preis: Math.abs(L.num(p.preis)), intervall: '' })) });
}
export function rechnungAusAngebot(c, a) {
  const k = c.kunden.find(x => x.id === a.kundeId) || c.kunden.find(x => a.kunde && x.nr === a.kunde.nr);
  const e = neuerBeleg('RE');
  return Object.assign(e, { kundeId: k ? k.id : '', objekt: a.objekt || '', objektId: a.objektId || '', angebotNr: a.nr || '', geaendert: jetztIso(),
    positionen: a.positionen.map(p => ({ leistungId: p.leistungId || '', text: p.text, menge: p.menge, einheit: p.einheit, preis: p.preis, intervall: '' })) });
}
export function angebotKopie(c, a) {
  const k = c.kunden.find(x => x.id === a.kundeId) || c.kunden.find(x => a.kunde && x.nr === a.kunde.nr);
  const e = neuerBeleg('ANG');
  return Object.assign(e, { kundeId: k ? k.id : '', objekt: a.objekt || '', objektId: a.objektId || '', betreff: a.betreff === 'Angebot über Reinigungsleistungen' ? '' : (a.betreff || ''), hinweise: a.hinweise || '', geaendert: jetztIso(),
    ...(a.abrechnung ? { abrechnung: klon(a.abrechnung) } : {}),
    positionen: a.positionen.map(p => ({ leistungId: p.leistungId || '', text: p.text, menge: p.menge, einheit: p.einheit, preis: p.preis, intervall: p.intervall })) });
}
// Vertrag aus angenommenem Angebot: regelmäßige Positionen übernehmen
export function vertragAusAngebot(c, a) {
  const k = c.kunden.find(x => x.id === a.kundeId) || c.kunden.find(x => a.kunde && x.nr === a.kunde.nr);
  const v = neuerVertrag(c);
  const pos = a.positionen.filter(p => p.intervall && p.intervall !== 'einmalig');
  return Object.assign(v, { kundeId: k ? k.id : '', objekt: a.objekt || '', objektId: a.objektId || '', angebotNr: a.nr || '',
    bezeichnung: a.betreff && a.betreff !== 'Angebot über Reinigungsleistungen' ? a.betreff : 'Unterhaltsreinigung',
    leistungsplan: [...new Set(pos.map(p => p.intervall))].join(', '),
    positionen: pos.map(p => {
      const e = L.einsaetze(p.intervall) || 12;
      const monat = L.round2(L.posBetrag(p) * e / 12);
      return { leistungId: p.leistungId || '', text: p.text + ' ([Monatsname])', menge: 1, einheit: 'Monat(e)', preis: monat };
    }) });
}

/* ---------- Verträge (wiederkehrende Reinigungsaufträge) ---------- */
export const RHYTHMEN = [['monatlich', 'Monatlich', 1], ['quartal', 'Vierteljährlich', 3], ['halbjahr', 'Halbjährlich', 6], ['jahr', 'Jährlich', 12]];
export const rhythmusText = r => (RHYTHMEN.find(x => x[0] === r) || RHYTHMEN[0])[1];
export function neuerVertrag(c) {
  const max = c.vertraege.reduce((m, v) => Math.max(m, Number(String(v.nr || '').replace(/\D/g, '')) || 0), 0);
  const heute = L.heute();
  const ersterNaechster = L.iso(new Date(L.parseIso(heute).getFullYear(), L.parseIso(heute).getMonth(), 1));
  return { id: uid(), nr: 'V-' + String(max + 1).padStart(3, '0'), kundeId: '', objektId: '', objekt: '', bezeichnung: 'Unterhaltsreinigung',
    rhythmus: 'monatlich', abrechnung: 'nachtraeglich', beginn: ersterNaechster, ende: '', abgerechnetBis: L.plusTage(ersterNaechster, -1),
    leistungsplan: '', zielEingabe: '', hinweis: '', notiz: '', positionen: [leerePos()], aktiv: true, erstellt: jetztIso() };
}
// Abrechnungszeiträume eines Vertrags (Kalendermonate/-quartale …, der erste beginnt am Vertragsbeginn)
export function perioden(v, bisDatum, max = 240) {
  const m = (RHYTHMEN.find(x => x[0] === v.rhythmus) || RHYTHMEN[0])[2];
  if (!v.beginn) return [];
  const b = L.parseIso(v.beginn);
  // Periodenraster am Kalender ausrichten (Quartal: Jan/Apr/Jul/Okt …)
  let start = new Date(b.getFullYear(), Math.floor(b.getMonth() / m) * m, 1);
  const out = [];
  for (let i = 0; i < max; i++) {
    const ende = new Date(start.getFullYear(), start.getMonth() + m, 0);
    let von = L.iso(start); const bis = L.iso(ende);
    if (bis >= v.beginn) {
      if (von < v.beginn) von = v.beginn;
      if (v.ende && von > v.ende) break;
      out.push({ von, bis: v.ende && v.ende < bis ? v.ende : bis });
    }
    if (bisDatum && von > bisDatum) break;
    start = new Date(start.getFullYear(), start.getMonth() + m, 1);
  }
  return out;
}
// Belege im Papierkorb zählen nirgends mit (Kennzahlen, fällige Abrechnungen) – für die Nummernvergabe aber weiterhin: sie behalten ihre Nummer (belegteNummern)
export const geloescht = b => !!(b && b.entfernt && (!b.wiederhergestellt || b.entfernt > b.wiederhergestellt));
const belegZaehlt = r => r.art !== 'storno' && !r.storniertDurch && !geloescht(r);
export function vertragAbgerechnet(c, v, p) {
  return c.rechnungen.some(r => r.vertragId === v.id && r.von === p.von && belegZaehlt(r));
}
export function vertragsKandidaten(c, heute) {
  heute = heute || L.heute();
  const out = [];
  for (const v of c.vertraege) {
    if (v.aktiv === false || !v.kundeId) continue;
    for (const p of perioden(v, heute)) {
      if (v.abgerechnetBis && p.bis <= v.abgerechnetBis) continue;
      const faellig = v.abrechnung === 'voraus' ? p.von <= heute : p.bis < heute;
      if (!faellig) break;
      if (vertragAbgerechnet(c, v, p)) continue;
      out.push({ v, p });
    }
  }
  return out;
}
export function naechsteAbrechnung(c, v, heute) {
  heute = heute || L.heute();
  const ps = perioden(v, L.plusTage(heute, 800));
  for (const p of ps) {
    if (v.abgerechnetBis && p.bis <= v.abgerechnetBis) continue;
    if (vertragAbgerechnet(c, v, p)) continue;
    return { p, datum: v.abrechnung === 'voraus' ? p.von : L.plusTage(p.bis, 1) };
  }
  return null;
}
export function vertragEntwurf(c, v, p) {
  const e = neuerBeleg('RE');
  return Object.assign(e, { kundeId: v.kundeId, objekt: v.objekt || '', objektId: v.objektId || '', von: p.von, bis: p.bis, zielEingabe: v.zielEingabe || '',
    angebotNr: v.angebotNr || '', hinweis: v.hinweis || '', vertragId: v.id, geaendert: jetztIso(),
    positionen: aktivePos(v).map(x => ({ leistungId: x.leistungId || '', text: x.text, menge: x.menge, einheit: x.einheit, preis: x.preis, intervall: '' })) });
}
export function vertragMonatswert(v) {
  const m = (RHYTHMEN.find(x => x[0] === v.rhythmus) || RHYTHMEN[0])[2];
  const summe = aktivePos(v).reduce((s, p) => s + L.posBetrag(p), 0);
  return L.round2(summe / m);
}

// Bisherige Serien „monatlich wiederkehrend“ (ohne Vertrag): je Kunde+Objekt die letzte Rechnung, fällig nach Monatsende
export function monatsKandidaten(c) {
  const serien = {};
  for (const r of c.rechnungen) {
    if (!r.nr || !r.monatlich || r.vertragId || !belegZaehlt(r)) continue;
    const key = r.kundeId + '|' + (r.objekt || '');
    const ref = r.von || r.datum;
    if (!serien[key] || ref > (serien[key].von || serien[key].datum)) serien[key] = r;
  }
  const out = [];
  for (const r of Object.values(serien)) {
    const ref = L.parseIso(r.von || r.datum);
    const naechster = new Date(ref.getFullYear(), ref.getMonth() + 1, 1);
    const ende = new Date(naechster.getFullYear(), naechster.getMonth() + 1, 1);
    if (ende > new Date()) continue;
    const von = L.iso(naechster);
    if (c.rechnungen.some(x => x.kundeId === r.kundeId && (x.objekt || '') === (r.objekt || '') && x.von === von && (!x.nr || belegZaehlt(x)))) continue;
    out.push({ r, von });
  }
  return out;
}

/* ---------- Kennzahlen ---------- */
export function kennzahlen(c, heute) {
  heute = heute || L.heute();
  const j = L.jahr(heute), mon = heute.slice(0, 7);
  const aktiv = c.rechnungen.filter(r => !geloescht(r));
  const res = aktiv.filter(r => r.nr).map(r => Object.assign({ r }, reInfo(c, r)));
  const offen = res.filter(x => x.offen > 0);
  const ueber = res.filter(x => x.status === 'Überfällig');
  let einJahr = 0, einMonat = 0, einVorjahr = 0;
  for (const r of aktiv) for (const z of (r.zahlungen || [])) {
    if (L.jahr(z.datum) === j) einJahr += L.num(z.betrag);
    if (L.jahr(z.datum) === j - 1) einVorjahr += L.num(z.betrag);
    if (String(z.datum).slice(0, 7) === mon) einMonat += L.num(z.betrag);
  }
  const monate = Array.from({ length: 12 }, (_, i) => ({ wert: 0, anzahl: 0, i }));
  for (const x of res) if (L.jahr(x.r.datum) === j && x.r.art !== 'storno' && !x.r.storniertDurch) { const i = Number(x.r.datum.slice(5, 7)) - 1; monate[i].wert += x.gesamt; monate[i].anzahl++; }
  const volumen = L.round2(res.filter(x => L.jahr(x.r.datum) === j && x.r.art !== 'storno' && !x.r.storniertDurch).reduce((a, x) => a + x.gesamt, 0));
  return {
    j, res, offen, ueber,
    offenSumme: L.round2(offen.reduce((a, x) => a + x.offen, 0)), ueberSumme: L.round2(ueber.reduce((a, x) => a + x.offen, 0)),
    einJahr: L.round2(einJahr), einMonat: L.round2(einMonat), einVorjahr: L.round2(einVorjahr), volumen,
    monate: monate.map(m => ({ ...m, wert: L.round2(m.wert) })),
    angOffen: c.angebote.filter(a => L.angebotStatus(a) === 'Offen').length,
    angAngenommen: c.angebote.filter(a => a.status === 'Angenommen' && L.jahr(a.datum) === j).length,
    entwuerfeRe: aktiv.filter(r => !r.nr).length, entwuerfeAng: c.angebote.filter(a => !a.nr).length,
    vertraegeAktiv: c.vertraege.filter(v => v.aktiv !== false).length,
    vertraegeMonat: L.round2(c.vertraege.filter(v => v.aktiv !== false && (!v.ende || v.ende >= heute)).reduce((s, v) => s + vertragMonatswert(v), 0)),
  };
}

// Kleinunternehmerregelung (§ 19 UStG): Prüfung nach vereinnahmten Entgelten
export function kuDaten(c, j) {
  const res = c.rechnungen.filter(r => r.nr && !geloescht(r)).map(r => Object.assign({ r }, reInfo(c, r)));
  const zusatz = y => L.num((c.einst.zusatzUmsatz || {})[y]);
  const entgelte = y => L.round2(res.reduce((a, x) => a + L.vereinnahmt(x.r, x.gesamt, x.s.netto, y), 0) + zusatz(y));
  const p = L.kuPruefung(j, c.einst.gruendungsjahr, entgelte, c.einst.grenzeVorjahr, c.einst.grenzeLfd);
  if (p.art === 'vorGruendung') return null;
  let zahlungenJ = 0;
  for (const r of c.rechnungen) if (!geloescht(r)) for (const z of (r.zahlungen || [])) if (L.jahr(z.datum) === j) zahlungenJ += L.num(z.betrag);
  const volumen = L.round2(res.filter(x => L.jahr(x.r.datum) === j).reduce((a, x) => a + x.gesamt, 0));
  const offen = L.round2(res.reduce((a, x) => a + x.offen, 0));
  const warn = [];
  if (p.art === 'gruendungsjahr') {
    if (!p.ok) warn.push(`Die Grenze von ${L.eur(p.grenzeLfd)} im Gründungsjahr ist überschritten. Ab dem Umsatz, mit dem sie überschritten wurde, gilt die Kleinunternehmerregelung nicht mehr – bitte steuerlich prüfen lassen.`);
    else if (p.lfd + offen > p.grenzeLfd) warn.push(`Werden die offenen Rechnungen (${L.eur(offen)}) bezahlt, wird die Grenze von ${L.eur(p.grenzeLfd)} überschritten.`);
  } else {
    if (!p.vjOk) warn.push(`Der Umsatz ${p.vorjahr} liegt über ${L.eur(p.grenzeVorjahr)}: Für ${j} ist die Kleinunternehmerregelung nicht mehr anwendbar – bitte steuerlich prüfen lassen.`);
    if (!p.lfdOk) warn.push(`Die Grenze von ${L.eur(p.grenzeLfd)} ist ${j} überschritten – ab diesem Umsatz gilt die Regelung nicht mehr.`);
    else if (p.lfd + offen > p.grenzeLfd) warn.push(`Werden die offenen Rechnungen (${L.eur(offen)}) bezahlt, wird die Grenze von ${L.eur(p.grenzeLfd)} überschritten.`);
  }
  for (const y of [j - 1, j]) if (zusatz(y) && c.rechnungen.some(r => r.historisch && L.jahr(r.datum) === y))
    warn.push(`Für ${y} sind zusätzlich manuell eingetragene Umsätze (${L.eur(zusatz(y))}) hinterlegt und es gibt importierte Rechnungen. Bitte in den Einstellungen prüfen, dass nichts doppelt gezählt wird.`);
  return { p, volumen, offen, zahlungenJ: L.round2(zahlungenJ), warn, zusatz: zusatz(j) || zusatz(j - 1) };
}

export function naechsteKundenNr(c) {
  const max = c.kunden.reduce((m, k) => Math.max(m, Number(String(k.nr).replace(/\D/g, '')) || 0), 0);
  return 'K-' + String(max + 1).padStart(4, '0');
}
export function naechsteLeistungNr(c) {
  return 'L-' + String(c.leistungen.reduce((m, x) => Math.max(m, Number(String(x.nr).replace(/\D/g, '')) || 0), 0) + 1).padStart(3, '0');
}
// Belege eines Kunden (auch festgeschriebene, deren Kundennummer übereinstimmt)
export const belegeVonKunde = (liste, k) => liste.filter(b => b.kundeId === k.id || (b.nr && b.kunde && b.kunde.nr && b.kunde.nr === k.nr));
