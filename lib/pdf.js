/* PDF-Erzeugung ohne externe Bibliotheken.
   Nachbildung des DIN-5008-Brieflayouts der Excel-Dokumente (Arial ≙ Helvetica, gleiche Laufweiten). */
(function (root) {
  'use strict';
  const Logik = root.Logik || (typeof require !== 'undefined' ? require('./logic.js') : null);
  const EPC = root.EPC || (typeof require !== 'undefined' ? require('./epc.js') : null);
  // Laufweiten Helvetica / Helvetica-Bold (WinAnsi, 1/1000 em)
const W_REG=[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,761,556,761,222,556,333,1000,556,556,333,1000,667,333,1000,761,611,761,761,222,222,333,333,350,556,1000,333,1000,500,333,944,761,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500];
const W_BOLD=[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,761,556,761,278,556,500,1000,556,556,333,1000,667,333,1000,761,611,761,761,278,278,500,500,350,556,1000,333,1000,556,333,944,761,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556];

  // ---------------------------------------------------------------- Grundlagen
  const MM = 72 / 25.4;
  const PW = 595.28, PH = 841.89;
  const FARBE = { dark: '1F4E3D', gray: '5F6B66', text: '1E2A24', line: 'D5DCD8', light: 'E6EFE9', white: 'FFFFFF', red: 'B42318' };
  // Spalten wie im Excel-Dokument (mm ab linkem Blattrand)
  const X = { B: 25, C: 34.5, D: 89, E: 116, F: 130, G: 145.5, H: 169, END: 188.5 };
  const PAD = 1.3;                     // Zellinnenabstand in pt
  const UNTEN = (297 - 23.4) * MM;     // Inhaltsgrenze unten (Fußzeile darunter)
  /* Gestaltungsversionen: 1 = bisherige Gestaltung (alle vor v2.4 festgeschriebenen Belege werden unverändert so gezeichnet),
     2 = ruhiger Briefabschluss (v2.4). Festgeschriebene Belege tragen ihre Version (b.layout), Entwürfe zeigen die aktuelle. */
  const LAYOUT = 2;

  const SONDER = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88,
    0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94,
    0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F };
  function code(ch) {
    const c = ch.codePointAt(0);
    if (c < 0x80 || (c >= 0xA0 && c <= 0xFF)) return c;
    if (SONDER[c]) return SONDER[c];
    if (c === 0x2212) return 0x2D;           // Minuszeichen
    if (c === 0x00A0 || c === 0x202F) return 0x20;
    return 0x3F;                              // nicht darstellbar -> ?
  }
  function breite(text, size, bold) {
    const w = bold ? W_BOLD : W_REG;
    let s = 0;
    for (const ch of String(text)) s += w[code(ch)] || 556;
    return s * size / 1000;
  }
  function hex(text) {
    let h = '';
    for (const ch of String(text)) h += code(ch).toString(16).padStart(2, '0');
    return '<' + h + '>';
  }
  function rgb(h) { return [0, 2, 4].map(i => (parseInt(h.substr(i, 2), 16) / 255).toFixed(3)).join(' '); }
  const f2 = n => (Math.round(n * 100) / 100).toString();

  // Zeilenumbruch nach Wörtern (wie Excel „Zeilenumbruch“)
  function umbrechen(text, size, bold, maxW) {
    const out = [];
    for (const absatz of String(text || '').split(/\r?\n/)) {
      let zeile = '';
      for (const wort of absatz.split(/ +/)) {
        const probe = zeile ? zeile + ' ' + wort : wort;
        if (breite(probe, size, bold) <= maxW) { zeile = probe; continue; }
        if (zeile) out.push(zeile);
        let w = wort;
        while (breite(w, size, bold) > maxW && w.length > 1) {   // überlanges Wort trennen
          let i = w.length - 1;
          while (i > 1 && breite(w.slice(0, i), size, bold) > maxW) i--;
          out.push(w.slice(0, i)); w = w.slice(i);
        }
        zeile = w;
      }
      out.push(zeile);
    }
    return out;
  }

  // ---------------------------------------------------------------- Seiten / Zeichenbefehle
  class Seiten {
    constructor() { this.seiten = []; this.neu(); }
    neu() { this.ops = []; this.seiten.push(this.ops); }
    rect(x, yTop, w, h, fill) { this.ops.push(`${rgb(fill)} rg ${f2(x)} ${f2(PH - yTop - h)} ${f2(w)} ${f2(h)} re f`); }
    rahmen(x, yTop, w, h, farbe) { this.ops.push(`${rgb(farbe)} RG 0.8 w [3 2] 0 d ${f2(x)} ${f2(PH - yTop - h)} ${f2(w)} ${f2(h)} re S [] 0 d`); }
    linie(x1, x2, y, farbe, dicke) { this.ops.push(`${rgb(farbe)} RG ${f2(dicke)} w ${f2(x1)} ${f2(PH - y)} m ${f2(x2)} ${f2(PH - y)} l S`); }
    text(x, yBase, t, size, opt) {
      opt = opt || {};
      if (t === '' || t === null || t === undefined) return;
      const bold = !!opt.bold;
      const w = breite(t, size, bold);
      let xx = x;
      if (opt.align === 'right') xx = x - w; else if (opt.align === 'center') xx = x - w / 2;
      this.ops.push(`BT /${bold ? 'F2' : 'F1'} ${f2(size)} Tf ${rgb(opt.farbe || FARBE.text)} rg ${f2(xx)} ${f2(PH - yBase)} Td ${hex(t)} Tj ET`);
      if (opt.unterstrichen) this.linie(xx, xx + w, yBase + size * 0.12, opt.farbe || FARBE.text, size * 0.06);
    }
    bild(x, yTop, w, h) { this.ops.push(`q ${f2(w)} 0 0 ${f2(h)} ${f2(x)} ${f2(PH - yTop - h)} cm /Im1 Do Q`); }
  }

  // Grundlinie für Text in einer Zeile (Excel: vertikal zentriert / oben / unten)
  const basis = {
    mitte: (top, h, size) => top + h / 2 + size * 0.36,
    oben: (top, size) => top + 1.6 + size * 0.86,
    unten: (top, h, size) => top + h - 1.4 - size * 0.2
  };

  // ---------------------------------------------------------------- Dokument zeichnen
  function zeichnen(v) {
    const S = new Seiten();
    const firm = v.firma;
    let y = 0;
    const lh = s => s * 1.17;     // Zeilenabstand umbrochener Text

    // Briefkopf (nur Seite 1)
    let t = 10 * MM;
    S.text(X.B * MM + PAD, basis.mitte(t, 20, 14), firm.name, 14, { bold: true, farbe: FARBE.dark });
    t += 20;
    const kopf = [firm.inhaber, [firm.strasse, [firm.plz, firm.ort].filter(Boolean).join(' ')].filter(Boolean).join(' · '),
      'Tel. ' + firm.tel + '  ·  ' + firm.mail];
    for (const z of kopf) { S.text(X.B * MM + PAD, basis.mitte(t, 12.5, 9), z, 9, { farbe: FARBE.gray }); t += 12.5; }
    if (v.logo) {
      const maxW = 61.5 * MM, maxH = 18.7 * MM;
      const k = Math.min(maxW / v.logo.w, maxH / v.logo.h);
      const w = v.logo.w * k, h = v.logo.h * k;
      S.bild(X.END * MM - w, 10.8 * MM, w, h);
    }
    // Infoblock ab 50 mm, Rücksendezeile, Anschrift
    const r0 = 50 * MM, RH = 13.5;
    v.info.forEach((z, i) => {
      const top = r0 + i * RH;
      S.text(X.E * MM + PAD, basis.mitte(top, RH, 9), z[0], 9, { farbe: FARBE.gray });
      S.text(X.END * MM - PAD, basis.mitte(top, RH, z[2] || 10), z[1], z[2] || 10, { bold: true, align: 'right', farbe: z[3] || FARBE.text });
    });
    S.text(X.B * MM + PAD, basis.unten(r0 + 2 * RH, RH, 7), firm.name + ' · ' + firm.strasse + ' · ' + firm.plz + ' ' + firm.ort, 7,
      { farbe: FARBE.gray, unterstrichen: true });
    v.empf.forEach((z, i) => S.text(X.B * MM + PAD, basis.mitte(r0 + (3 + i) * RH, RH, 11), z, 11));

    // Titel ab 94,5 mm
    y = 94.5 * MM;
    S.text(X.B * MM + PAD, basis.unten(y, 24, 17), v.titel, 17, { bold: true, farbe: v.entwurf ? FARBE.red : FARBE.dark });
    y += 24;
    const volle = (X.END - X.B) * MM - 2 * PAD;
    function absatz(text, size, minH, opt) {   // Textzeile über die ganze Breite
      opt = opt || {};
      const zeilen = umbrechen(text, size, opt.bold, volle);
      const h = Math.max(minH, zeilen.length * lh(size) + 3);
      platz(h);
      zeilen.forEach((z, i) => S.text(X.B * MM + PAD,
        zeilen.length === 1 && !opt.oben ? basis.mitte(y, minH, size) : basis.oben(y, size) + i * lh(size), z, size, opt));
      y += h;
    }
    // SEPA-Zahlungs-QR-Code (EPC/GiroCode): links der Code mit 4 Modulen Ruhezone, rechts die Zahlungsdaten als Text
    function zahlungsBlock(z) {
      const QR = 31 * MM, ABST = 4 * MM;
      const tx = X.B * MM + QR + 5 * MM, tw = X.END * MM - tx;
      const werte = z.zeilen.map(([k, w]) => [k, umbrechen(w, 9, true, tw - 34 * MM)]);
      const hinweis = z.hinweis ? umbrechen(z.hinweis, 7.5, false, tw) : [];
      const textH = 6 * MM + 16 + werte.reduce((a, x) => a + 12.5 + (x[1].length - 1) * 11, 0) + 2 + hinweis.length * 9.5;
      const h = Math.max(QR, textH) + 2 * ABST;
      platz(h + 10);
      y += 4;
      S.linie(X.B * MM, X.END * MM, y, FARBE.line, 0.6);
      const top = y + ABST, x0 = X.B * MM;
      if (z.text) {
        const m = EPC.matrix(z.text), mod = QR / (m.n + 8);
        for (const [r, c, l] of EPC.streifen(m)) S.rect(x0 + (c + 4) * mod, top + (r + 4) * mod, l * mod + 0.02, mod + 0.02, '000000');
      } else {
        S.rahmen(x0 + 4, top + 4, QR - 8, QR - 8, FARBE.line);
        umbrechen(z.platzhalter, 7.5, false, QR - 16).forEach((t, i) => S.text(x0 + QR / 2, top + QR / 2 - 8 + i * 9.5, t, 7.5, { farbe: FARBE.gray, align: 'center' }));
      }
      let ty = top + 6 * MM;
      S.text(tx, ty, z.titel, 10.5, { bold: true, farbe: FARBE.dark }); ty += 16;
      for (const [k, zeilen] of werte) {
        S.text(tx, ty, k, 9, { farbe: FARBE.gray });
        zeilen.forEach((t, i) => S.text(tx + 34 * MM, ty + i * 11, t, 9, { bold: true }));
        ty += 12.5 + (zeilen.length - 1) * 11;
      }
      hinweis.forEach((t, i) => S.text(tx, ty + 2 + i * 9.5, t, 7.5, { farbe: FARBE.gray }));
      y += h;
      S.linie(X.B * MM, X.END * MM, y, FARBE.line, 0.6);
      y += 6;
    }
    // ---- Gestaltung 2: Absätze mit Weißraum, schlanker QR-Bereich, zusammengehaltener Schlussblock
    const LH2 = 1.3;
    function absatz2(text, size, opt) {      // Absatz über die ganze Breite, 1,3-facher Zeilenabstand
      opt = opt || {};
      const zeilen = umbrechen(text, size, opt.bold, volle);
      const h = zeilen.length * size * LH2;
      platz(h);
      zeilen.forEach((z, i) => S.text(X.B * MM + PAD, y + size * 0.95 + i * size * LH2, z, size, opt));
      y += h;
    }
    function qrMasse(z) {                    // Kantenlänge inkl. 4 Module Ruhezone: mind. 26 mm, Modul mind. 0,5 mm, höchstens 32 mm
      const m = z && z.text ? EPC.matrix(z.text) : null;
      const kante = m ? Math.min(32 * MM, Math.max(26 * MM, (m.n + 8) * 0.5 * MM)) : 26 * MM;
      return { m, kante };
    }
    function briefabschluss() {
      y += 20;                               // deutlicher Absatz zwischen Gesamtsumme und Zahlungshinweis
      v.nachText.forEach((n, i) => {
        if (n.ku) { y += 20; absatz2(n.text, 9, { farbe: FARBE.gray }); return; }   // § 19 UStG: eigener, zurückhaltender Absatz
        if (i) y += 6;
        absatz2(n.text, 10, { bold: n.bold });
      });
      const q = v.zahlung ? qrMasse(v.zahlung) : null;
      const GRUSS_VOR = 28, NAME_VOR = 36;
      const hoehe = (q ? 24 + q.kante : 0) + GRUSS_VOR + 13 + NAME_VOR + 13 + 11.7;
      platz(hoehe);                          // QR-Code, Grußformel, Name und Firmenname bleiben zusammen
      if (q) {
        y += 24;
        const x0 = X.B * MM, top = y, kante = q.kante;
        if (q.m) {
          const mod = kante / (q.m.n + 8);
          for (const [r, c, l] of EPC.streifen(q.m)) S.rect(x0 + (c + 4) * mod, top + (r + 4) * mod, l * mod + 0.02, mod + 0.02, '000000');
        } else {
          S.rahmen(x0 + 4, top + 4, kante - 8, kante - 8, FARBE.line);
          umbrechen(v.zahlung.platzhalter, 7.5, false, kante - 16).forEach((t, i) => S.text(x0 + kante / 2, top + kante / 2 - 4 + i * 9.5, t, 7.5, { farbe: FARBE.gray, align: 'center' }));
        }
        S.text(x0 + kante + 6 * MM, top + kante / 2 + 10 * 0.36, v.zahlung.satz, 10, { farbe: FARBE.gray });
        y += kante;
      }
      y += GRUSS_VOR;
      S.text(X.B * MM + PAD, y + 10 * 0.95, v.gruss, 10); y += 13;
      y += NAME_VOR;
      S.text(X.B * MM + PAD, y + 10 * 0.95, firm.inhaber, 10, { bold: true }); y += 13;
      S.text(X.B * MM + PAD, y + 9 * 0.95, firm.name, 9, { farbe: FARBE.gray }); y += 11.7;
    }
    let tabKopf = null;
    function platz(h) {
      if (y + h <= UNTEN) return;
      S.neu(); y = 20 * MM;
      if (tabKopf) tabKopf();
    }
    if (v.z16) absatz(v.z16, 10.5, 16, { bold: true });
    else y += 16;
    if (v.z17) absatz(v.z17, 10, 15, { farbe: FARBE.gray });
    y += 6;
    if (v.anrede) absatz(v.anrede, 10, 15);
    if (v.einleitung) absatz(v.einleitung, 10, v.typ === 'ANG' ? 28 : 15, { oben: v.typ === 'ANG' });
    y += v.typ === 'ANG' ? 6 : 10;

    // Tabelle
    const ang = v.typ === 'ANG';
    const sp = ang
      ? [['Pos.', X.B, X.C, 'center'], ['Leistung', X.C, X.D, 'left'], ['Intervall', X.D, X.E, 'left'], ['Menge', X.E, X.F, 'right'],
        ['Einheit', X.F, X.G, 'center'], ['Einzelpreis', X.G, X.H, 'right'], ['Betrag', X.H, X.END, 'right']]
      : [['Pos.', X.B, X.C, 'center'], ['Beschreibung', X.C, X.E, 'left'], ['Menge', X.E, X.F, 'right'],
        ['Einheit', X.F, X.G, 'center'], ['Einzelpreis', X.G, X.H, 'right'], ['Betrag', X.H, X.END, 'right']];
    const zx = (c) => c[3] === 'right' ? c[2] * MM - PAD : c[3] === 'center' ? (c[1] + c[2]) / 2 * MM : c[1] * MM + PAD;
    tabKopf = () => {
      S.rect(X.B * MM, y, (X.END - X.B) * MM, 20, FARBE.dark);
      for (const c of sp) S.text(zx(c), basis.mitte(y, 20, 9), c[0], 9, { bold: true, farbe: FARBE.white, align: c[3] });
      y += 20;
    };
    platz(20 + 23); tabKopf();
    const tw = (ang ? X.D - X.C : X.E - X.C) * MM - 2 * PAD;
    v.positionen.forEach((p, i) => {
      const zeilen = umbrechen(p.text, 9.5, false, tw);
      const h = Math.max(23, zeilen.length * lh(9.5) + 5);
      platz(h);
      const b = basis.oben(y, 9.5);
      S.text(zx(sp[0]), b, String(i + 1), 9.5, { align: 'center' });
      zeilen.forEach((z, k) => S.text(X.C * MM + PAD, b + k * lh(9.5), z, 9.5));
      let c = 2;
      if (ang) { S.text(X.D * MM + PAD, basis.oben(y, 9), p.intervall || '', 9, { farbe: FARBE.gray }); c = 3; }
      S.text(zx(sp[c]), b, p.menge, 9.5, { align: 'right' });
      S.text(zx(sp[c + 1]), b, p.einheit, 9.5, { align: 'center' });
      S.text(zx(sp[c + 2]), b, p.preis, 9.5, { align: 'right' });
      S.text(zx(sp[c + 3]), b, p.betrag, 9.5, { align: 'right' });
      S.linie(X.B * MM, X.END * MM, y + h, FARBE.line, 0.6);
      y += h;
    });
    tabKopf = null;
    const v2 = v.layout >= 2;
    if (v2) platz(23 * v.summen.length);   // Summenblock nie trennen
    v.summen.forEach((s, i) => {
      platz(23);
      const letzte = i === v.summen.length - 1;
      const lx = Math.min(X.H * MM - PAD, X.END * MM - PAD - breite(s[1], 9.5, letzte) - 8);   // große Beträge: Beschriftung weicht nach links aus
      if (letzte) {
        const x0 = Math.min(X.G * MM, lx - breite(s[0], 9.5, true) - 6);
        S.rect(x0, y, X.END * MM - x0, 23, FARBE.light);
        S.linie(x0, X.END * MM, y + 0.75, FARBE.dark, 1.5);
      }
      const b = basis.oben(y, 9.5);
      S.text(lx, b, s[0], 9.5, { align: 'right', bold: letzte });
      S.text(X.END * MM - PAD, b, s[1], 9.5, { align: 'right', bold: letzte });
      y += 23;
    });
    if (v2) briefabschluss();
    else {
      y += 6;
      for (const n of v.nachText) absatz(n.text, 10, n.h, { bold: n.bold, oben: true });
      if (v.zahlung) zahlungsBlock(v.zahlung);
      y += 10;
      platz(15 + 18 + 15 + 15);
      absatz(v.gruss, 10, 15);
      y += 18;
      absatz(firm.inhaber, 10, 15, { bold: true });
      absatz(firm.name, 9, 15, { farbe: FARBE.gray });
    }

    // Fußzeile auf jeder Seite (wie Excel-Seitenfußzeile, 9 pt grau)
    const fz = fusszeile(firm);
    const n = S.seiten.length;
    S.seiten.forEach((ops, i) => {
      S.ops = ops;
      [275.3, 278.85, 282.4].forEach((top, k) => {
        const b = top * MM + 9 * 0.78;
        S.text(25 * MM, b, fz.L[k] || '', 9, { farbe: FARBE.gray });
        S.text((25 + 190) / 2 * MM, b, fz.C[k] || '', 9, { farbe: FARBE.gray, align: 'center' });
        S.text(190 * MM, b, fz.R[k] || '', 9, { farbe: FARBE.gray, align: 'right' });
      });
      if (n > 1) S.text((25 + 190) / 2 * MM, 289 * MM, 'Seite ' + (i + 1) + ' von ' + n + '  ·  ' + v.info[0][1], 8, { farbe: FARBE.gray, align: 'center' });
    });
    return S.seiten;
  }

  function fusszeile(f) {
    const st = (f.widnr ? 'W-IdNr.: ' + f.widnr + '  ·  ' : '') + 'Steuernr.: ' + f.stnr;
    const kinh = f.kontoinhaber && f.kontoinhaber !== f.inhaber ? '  ·  Kontoinhaber: ' + f.kontoinhaber : '';
    return {
      L: [f.name, 'Inhaber: ' + f.inhaber, f.strasse + ', ' + f.plz + ' ' + f.ort],
      C: ['Tel. ' + f.tel, f.mail + (f.web ? '  ·  ' + f.web : ''), st],
      R: ['Bank: ' + f.bank + kinh, 'IBAN: ' + f.iban, 'BIC: ' + f.bic]
    };
  }

  // ---------------------------------------------------------------- PDF-Datei schreiben
  function pdfBytes(seiten, logo, titel, betreff) {
    const enc = s => { const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) & 255; return a; };
    const teile = []; let laenge = 0; const offs = [];
    const add = (x) => { const b = typeof x === 'string' ? enc(x) : x; teile.push(b); laenge += b.length; };
    const obj = (nr, inhalt) => { offs[nr] = laenge; add(nr + ' 0 obj\n'); for (const c of [].concat(inhalt)) add(c); add('\nendobj\n'); };
    add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    const nS = seiten.length;
    const pageNr = i => 6 + i * 2;   // 1 Katalog, 2 Seiten, 3/4 Schriften, 5 Bild, ab 6 Seiten+Inhalte
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Count ${nS} /Kids [${seiten.map((_, i) => pageNr(i) + ' 0 R').join(' ')}] >>`);
    obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    if (logo) obj(5, [`<< /Type /XObject /Subtype /Image /Width ${logo.w} /Height ${logo.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logo.bytes.length} >>\nstream\n`, logo.bytes, '\nendstream']);
    else obj(5, '<< >>');
    seiten.forEach((ops, i) => {
      const inhalt = ops.join('\n');
      obj(pageNr(i), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${logo ? ' /XObject << /Im1 5 0 R >>' : ''} >> /Contents ${pageNr(i) + 1} 0 R >>`);
      obj(pageNr(i) + 1, [`<< /Length ${enc(inhalt).length} >>\nstream\n`, inhalt, '\nendstream']);
    });
    const infoNr = pageNr(nS);
    obj(infoNr, `<< /Title ${hex(titel)}${betreff ? ' /Subject ' + hex(betreff) : ''} /Producer (Belege-App) >>`);
    const xref = laenge;
    let x = `xref\n0 ${infoNr + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= infoNr; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
    add(x + `trailer\n<< /Size ${infoNr + 1} /Root 1 0 R /Info ${infoNr} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(laenge); let p = 0;
    for (const t of teile) { out.set(t, p); p += t.length; }
    return out;
  }

  // ---------------------------------------------------------------- Ansicht aus Beleg aufbauen
  // ctx: { firma, einst, kunde (Stammdaten bei Entwurf), logo }
  function ansicht(typ, b, ctx) {
    const L = Logik;
    const firma = b.firma || ctx.firma;            // festgeschriebene Belege: gespeicherter Stand
    const k = b.kunde || {};
    const entwurf = !b.nr;
    const layout = b.nr ? (b.layout || 1) : LAYOUT;
    const empf = [k.name, k.zusatz || k.strasse, k.zusatz ? k.strasse : [k.plz, k.ort].join(' ').trim(), k.zusatz ? [k.plz, k.ort].join(' ').trim() : '']
      .filter((z, i) => i === 0 || z);
    const nrTxt = b.nr || 'Entwurf';
    const nrFarbe = entwurf ? FARBE.red : null;
    const pos = b.positionen.filter(p => p.text || L.num(p.menge));
    if (typ === 'ANG') {
      const s = L.angebotSummen(pos);
      const end = L.angebotEndsumme(s, b.abrechnung);   // vom Benutzer gewählte Abrechnungsart (ohne Angabe: wie bisher)
      const ku = b.ku !== false;
      return {
        typ, entwurf, layout, firma, logo: ctx.logo, empf,
        info: [['Angebotsnummer', nrTxt, 10, nrFarbe], ['Angebotsdatum', L.dt(b.datum)], ['Gültig bis', L.dt(b.gueltigBis)],
          ['Kundennummer', k.nr || ''], ['Ansprechpartner', firma.inhaber]],
        titel: 'ANGEBOT' + (entwurf ? '  ·  ENTWURF' : ''),
        z16: b.betreff || 'Angebot über Reinigungsleistungen',
        z17: b.objekt ? 'Objekt: ' + b.objekt : '',
        anrede: L.anredeZeile(k), einleitung: b.einleitung,
        positionen: pos.map((p, i) => ({ text: L.platzhalterAngebot(p.text), intervall: p.intervall, menge: L.menge(p.menge), einheit: p.einheit,
          preis: p.preis === '' ? '' : L.eur(p.preis), betrag: L.eur(s.zeilen[i].betrag) })),
        summen: end.zeilen.map(z => [z[0], L.eur(z[1])]),
        nachText: [
          end.erklaerung ? { text: end.erklaerung, h: 15 } : null,
          b.hinweise ? { text: 'Hinweise: ' + b.hinweise, h: 24 } : null,
          { text: 'Angebotsbedingungen: ' + b.texte.bedingungen + (ku ? '' : ' Alle Preise verstehen sich zzgl. der gesetzlichen Umsatzsteuer (' + Math.round(b.ustSatz * 100) + ' %).'), h: 52 },
          { text: 'Zahlungsbedingungen: Zahlbar innerhalb von ' + b.texte.zahlungsziel + ' Tagen nach Rechnungsstellung ohne Abzug.', h: 15 },
          ku ? { text: b.texte.kuText, h: 15 } : null,
          { text: b.texte.schluss, h: 24 }].filter(Boolean),
        gruss: b.texte.gruss
      };
    }
    const storno = b.art === 'storno';
    const ku = b.ku !== false;
    const s = L.rechnungSummen(pos, ku, b.ustSatz);
    return {
      typ, entwurf, layout, firma, logo: ctx.logo, empf,
      info: [['Rechnungsnummer', nrTxt, 10, nrFarbe], ['Rechnungsdatum', L.dt(b.datum)], ['Kundennummer', k.nr || ''],
        ['Leistungszeitraum', b.von ? L.dt(b.von) + ' – ' + L.dt(b.bis) : 'entspricht Rechnungsdatum', 9],
        ['Zahlbar bis', storno ? '–' : L.dt(b.faellig)]],
      titel: (storno ? 'STORNORECHNUNG' : 'RECHNUNG') + (entwurf ? '  ·  ENTWURF' : ''),
      z16: b.objekt ? 'Objekt: ' + b.objekt : '',
      z17: storno ? 'Storno zu Rechnung ' + b.stornoVon + (b.stornoVonDatum ? ' vom ' + L.dt(b.stornoVonDatum) : '') : (b.angebotNr ? 'Bezug: Angebot ' + b.angebotNr : ''),
      einleitung: storno ? 'Hiermit stornieren wir die oben genannte Rechnung vollständig:' : b.texte.einleitung,
      positionen: pos.map((p, i) => ({ text: b.nr ? p.text : L.platzhalterRechnung(p.text, b.von || b.datum), menge: L.menge(p.menge), einheit: p.einheit,
        preis: p.preis === '' ? '' : L.eur(p.preis), betrag: L.eur(s.zeilen[i].betrag) })),
      summen: L.rechnungSummenZeilen(s, ku).map(z => [z[0], L.eur(z[1])]),
      nachText: layout >= 2 ? [
        { text: storno ? 'Diese Stornorechnung hebt die Rechnung ' + b.stornoVon + ' vollständig auf. Bereits gezahlte Beträge werden erstattet bzw. verrechnet.'
          : 'Bitte überweisen Sie den Gesamtbetrag von ' + L.zahl(s.gesamt, 2) + ' € bis zum ' + L.dt(b.faellig) + ' (' + b.ziel + ' Tage nach Rechnungsdatum) unter Angabe der Rechnungsnummer auf das unten genannte Konto.' },
        b.hinweis ? { text: 'Hinweis: ' + b.hinweis } : null,
        b.von ? null : { text: 'Das Leistungsdatum entspricht dem Rechnungsdatum.' },
        ku ? { text: b.texte.kuText, ku: true } : null].filter(Boolean) : [
        { text: storno ? 'Diese Stornorechnung hebt die Rechnung ' + b.stornoVon + ' vollständig auf. Bereits gezahlte Beträge werden erstattet bzw. verrechnet.'
          : 'Bitte überweisen Sie den Gesamtbetrag von ' + L.zahl(s.gesamt, 2) + ' € bis zum ' + L.dt(b.faellig) + ' (' + b.ziel + ' Tage nach Rechnungsdatum) unter Angabe der Rechnungsnummer auf das unten genannte Konto.', h: 28 },
        ku ? { text: b.texte.kuText, h: 15, bold: true } : null,
        b.hinweis ? { text: 'Hinweis: ' + b.hinweis, h: 26 } : null,
        b.von ? null : { text: 'Das Leistungsdatum entspricht dem Rechnungsdatum.', h: 15 }].filter(Boolean),
      zahlung: zahlungsAnsicht(b, storno, entwurf, s.gesamt, layout),
      gruss: b.texte.gruss
    };
  }

  /* Zahlungs-QR-Code: festgeschriebene Rechnungen verwenden ausschließlich den beim Festschreiben gespeicherten EPC-Text
     (b.epc) – spätere Änderungen der Bankdaten verändern ihn nicht. Vor v2.3 festgeschriebene Rechnungen haben keinen Code
     und bleiben unverändert. Entwürfe zeigen einen Platzhalter, denn die Rechnungsnummer entsteht erst beim Festschreiben. */
  function zahlungsAnsicht(b, storno, entwurf, gesamt, layout) {
    if (storno || b.historisch || !(gesamt > 0)) return null;
    if (layout >= 2) {                       // nur QR-Code und ein kurzer Satz – Bankdaten stehen in der Fußzeile
      const satz = 'Ganz bequem online bezahlen.';
      if (b.nr) return b.epc && EPC && EPC.lesen(b.epc) ? { text: b.epc, satz } : null;
      return { text: '', platzhalter: 'QR-Code entsteht beim Festschreiben', satz };
    }
    const titel = 'Einfach mit Ihrer Banking-App scannen und bezahlen.';
    if (b.nr) {
      const f = b.epc && EPC ? EPC.lesen(b.epc) : null;
      if (!f) return null;
      return { titel, text: b.epc, zeilen: zahlungsZeilen(f), hinweis: 'Der Code (EPC-QR-Code/GiroCode) bereitet eine SEPA-Überweisung vor; bitte die Angaben in der Banking-App prüfen und bestätigen.' };
    }
    return { titel, text: '', platzhalter: 'QR-Code entsteht beim Festschreiben', zeilen: [['Betrag', Logik.eur(gesamt)], ['Verwendungszweck', 'Rechnung + Rechnungsnummer']],
      hinweis: 'Entwurf: Der persönliche Zahlungs-QR-Code wird beim Festschreiben mit Rechnungsnummer und Bankdaten erzeugt.' };
  }
  const zahlungsZeilen = f => [['Empfänger', f.empfaenger], ['IBAN', EPC.ibanAnzeige(f.iban)], ...(f.bic ? [['BIC', f.bic]] : []),
    ['Betrag', Logik.eur(f.betrag)], ['Verwendungszweck', f.zweck]];

  /* opt.art: 'original' (beim Festschreiben archiviert) | 'rekonstruktion' (aus gespeicherten Daten neu erzeugt, keine Originaldatei).
     Die Kennzeichnung steht nur in den PDF-Eigenschaften und im Dateinamen, nicht im sichtbaren Dokument. */
  function erstellen(typ, beleg, ctx, opt) {
    opt = opt || {};
    const v = ansicht(typ, beleg, ctx);
    const seiten = zeichnen(v);
    const betreff = opt.art === 'original' ? 'Original-PDF, erzeugt beim Festschreiben (Gestaltung ' + v.layout + ')'
      : opt.art === 'rekonstruktion' ? 'Rekonstruktion aus gespeicherten Daten (Gestaltung ' + v.layout + ') - keine Originaldatei' : '';
    return pdfBytes(seiten, v.logo, (typ === 'ANG' ? 'Angebot ' : 'Rechnung ') + (beleg.nr || 'Entwurf'), betreff);
  }
  function dateiname(typ, b, opt) {
    const um = { 'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'Ä': 'Ae', 'Ö': 'Oe', 'Ü': 'Ue', 'ß': 'ss' };
    const name = String((b.kunde && b.kunde.name) || '').replace(/[äöüÄÖÜß]/g, c => um[c]).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
    return (b.nr || (typ === 'ANG' ? 'Angebot' : 'Rechnung') + '_Entwurf') + (b.art === 'storno' ? '_Storno' : '') + (name ? '_' + name : '')
      + (opt && opt.art === 'rekonstruktion' ? '_Rekonstruktion' : '') + '.pdf';
  }

  const api = { erstellen, ansicht, dateiname, breite, umbrechen, LAYOUT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PDF = api;
})(typeof self !== 'undefined' ? self : this);
