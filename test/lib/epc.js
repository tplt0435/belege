/* SEPA-Zahlungs-QR-Code (EPC-QR-Code / „GiroCode“) nach EPC069-12 „Quick Response Code: Guidelines to Enable
   Data Capture for the Initiation of a SEPA Credit Transfer“ (Version 3.x):
     BCD · 002 · 1 (UTF-8) · SCT · BIC (bei Version 002 optional) · Empfänger (≤ 70) · IBAN · EUR-Betrag ·
     Zweck-Code (leer) · strukturierte Referenz (leer) · Verwendungszweck (≤ 140)
   Zeilen durch LF getrennt, höchstens 331 Byte, Fehlerkorrektur M, höchstens QR-Version 13.
   Erzeugt wird nur aus gespeicherten Daten. Bei fehlenden/ungültigen Angaben entsteht KEIN Code (Fehlerliste statt Code).
   Läuft im Browser (global "EPC") und in Node (require) für die Tests. Der QR-Encoder ist qrcode-generator 1.4.4 (MIT, lokal). */
(function (root) {
  'use strict';
  const qrcode = root.qrcode || (typeof require !== 'undefined' ? require('../vendor/qrcode-generator-1.4.4/qrcode.js') : null);

  // IBAN-Längen der SEPA-Länder (ISO 13616-Register)
  const LAENGE = { AD: 24, AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20, ES: 24, FI: 18, FR: 27, GB: 22, GI: 23,
    GR: 27, HR: 21, HU: 28, IE: 22, IS: 26, IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MT: 31, NL: 18, NO: 15, PL: 28, PT: 25,
    RO: 24, SE: 24, SI: 19, SK: 24, SM: 27, VA: 22 };
  const ibanNormal = s => String(s || '').replace(/\s+/g, '').toUpperCase();
  function ibanPruefen(s) {
    const i = ibanNormal(s);
    if (!i) return 'IBAN fehlt';
    if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(i)) return 'IBAN hat kein gültiges Format';
    const land = i.slice(0, 2);
    if (!LAENGE[land]) return 'IBAN-Land ' + land + ' gehört nicht zum SEPA-Raum';
    if (i.length !== LAENGE[land]) return 'IBAN muss für ' + land + ' genau ' + LAENGE[land] + ' Zeichen haben (hat ' + i.length + ')';
    // Prüfsumme nach ISO 7064 (Mod 97-10): Ländercode und Prüfziffer ans Ende, Buchstaben → Zahlen, Rest muss 1 sein
    const umgestellt = i.slice(4) + i.slice(0, 4);
    let rest = 0;
    for (const ch of umgestellt) {
      const z = ch >= 'A' ? String(ch.charCodeAt(0) - 55) : ch;
      for (const d of z) rest = (rest * 10 + Number(d)) % 97;
    }
    return rest === 1 ? '' : 'IBAN-Prüfsumme stimmt nicht (Tippfehler?)';
  }
  const bicNormal = s => String(s || '').replace(/\s+/g, '').toUpperCase();
  const bicPruefen = s => { const b = bicNormal(s); return !b || /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(b) ? '' : 'BIC hat kein gültiges Format'; };
  const ibanAnzeige = s => ibanNormal(s).replace(/(.{4})/g, '$1 ').trim();

  const utf8 = s => unescape(encodeURIComponent(s));           // Zeichenkette → Bytes (je Zeichen ein Byte 0–255)
  const zeichenOk = s => !/[\r\n\u0000-\u001F\u007F]/.test(s);
  const einzeilig = s => String(s || '').replace(/\s+/g, ' ').trim();

  /* Daten → { ok, text, fehler[], felder }  ·  betrag in Euro (Zahl), zweck: Verwendungszweck */
  function daten({ empfaenger, iban, bic, betrag, zweck }) {
    const fehler = [];
    const name = einzeilig(empfaenger), z = einzeilig(zweck);
    const i = ibanNormal(iban), b = bicNormal(bic);
    if (!name) fehler.push('Kontoinhaber/Zahlungsempfänger fehlt');
    else if (name.length > 70) fehler.push('Name des Zahlungsempfängers ist länger als 70 Zeichen');
    const fi = ibanPruefen(i); if (fi) fehler.push(fi);
    const fb = bicPruefen(b); if (fb) fehler.push(fb);
    const cent = Math.round(Number(betrag) * 100);
    if (!isFinite(cent) || cent < 1) fehler.push('Betrag muss mindestens 0,01 € sein');
    else if (cent > 99999999999) fehler.push('Betrag ist zu groß für einen Zahlungs-QR-Code');
    else if (Math.abs(Number(betrag) * 100 - cent) > 1e-6) fehler.push('Betrag hat mehr als zwei Nachkommastellen');
    if (!z) fehler.push('Verwendungszweck fehlt');
    else if (z.length > 140) fehler.push('Verwendungszweck ist länger als 140 Zeichen');
    if (!zeichenOk(name + z)) fehler.push('Unzulässige Steuerzeichen');
    if (fehler.length) return { ok: false, fehler };
    const euro = Math.floor(cent / 100) + '.' + String(cent % 100).padStart(2, '0');
    const text = ['BCD', '002', '1', 'SCT', b, name, i, 'EUR' + euro, '', '', z].join('\n');
    if (utf8(text).length > 331) return { ok: false, fehler: ['Zahlungsdaten sind zu lang für einen EPC-QR-Code (max. 331 Byte)'] };
    return { ok: true, text, fehler: [], felder: { empfaenger: name, iban: i, bic: b, betrag: cent / 100, zweck: z } };
  }

  // gespeicherten EPC-Text wieder lesen (für Anzeige und Prüfung)
  function lesen(text) {
    const z = String(text || '').split('\n');
    if (z[0] !== 'BCD' || z[3] !== 'SCT') return null;
    return { version: z[1], zeichensatz: z[2], bic: z[4] || '', empfaenger: z[5] || '', iban: z[6] || '', betrag: Number(String(z[7] || '').replace(/^EUR/, '')), zweck: z[10] || z[9] || '' };
  }

  /* QR-Matrix (Fehlerkorrektur M, Byte-Modus, kleinste passende Version ≤ 13) → { n, dunkel(zeile, spalte), version } */
  function matrix(text) {
    if (!qrcode) throw new Error('QR-Encoder nicht geladen');
    const q = qrcode(0, 'M');
    q.addData(utf8(text), 'Byte');
    q.make();
    const n = q.getModuleCount();
    const version = (n - 17) / 4;
    if (version > 13) throw new Error('EPC-QR-Code überschreitet Version 13');
    return { n, version, dunkel: (r, c) => q.isDark(r, c) };
  }
  // dunkle Module zeilenweise zu waagerechten Streifen zusammenfassen (kompakte PDF-/SVG-Ausgabe)
  function streifen(m) {
    const out = [];
    for (let r = 0; r < m.n; r++) {
      let c = 0;
      while (c < m.n) {
        if (!m.dunkel(r, c)) { c++; continue; }
        const s = c; while (c < m.n && m.dunkel(r, c)) c++;
        out.push([r, s, c - s]);
      }
    }
    return out;
  }
  // SVG-Pfad (Module als Einheiten, Ruhezone 4 Module) – für die Bildschirmvorschau
  function svgPfad(text) {
    const m = matrix(text);
    return { groesse: m.n + 8, d: streifen(m).map(([r, c, l]) => `M${c + 4} ${r + 4}h${l}v1h${-l}z`).join('') };
  }

  const api = { daten, lesen, matrix, streifen, svgPfad, ibanPruefen, ibanNormal, ibanAnzeige, bicPruefen };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EPC = api;
})(typeof self !== 'undefined' ? self : this);
