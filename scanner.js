/* Dokumentenscan: Ränder erkennen, entzerren, aufbereiten, Texterkennung (Tesseract.js, lokal), Bild-PDF.
   Alles läuft auf dem Gerät. Es werden keine Bilder oder Texte an Server gesendet.
   Die Bildfunktionen arbeiten auf Graustufen-Arrays und sind ohne Browser testbar. */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- Graustufen
  function grau(rgba, n) {
    const g = new Uint8Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
    return g;
  }
  function otsu(g) {
    const h = new Float64Array(256);
    for (let i = 0; i < g.length; i++) h[g[i]]++;
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * h[i];
    let sB = 0, wB = 0, best = 0, t = 127;
    for (let i = 0; i < 256; i++) {
      wB += h[i]; if (!wB) continue;
      const wF = g.length - wB; if (!wF) break;
      sB += i * h[i];
      const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
      if (v > best) { best = v; t = i; }
    }
    return t;
  }

  // ---------------------------------------------------------------- Dokumentränder erkennen
  // g: Graustufen (verkleinert), w/h: Größe. Ergebnis: 4 Ecken [oben-links, oben-rechts, unten-rechts, unten-links] in diesen Koordinaten
  // und ob ein Dokument sicher erkannt wurde. Ohne sichere Erkennung: ganzes Bild.
  function ecken(g, w, h) {
    const ganz = { punkte: [[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]], erkannt: false };
    // leicht glätten (3×3), damit Schrift und Rauschen keine Löcher reißen
    const s = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let a = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < w && yy < h) { a += g[yy * w + xx]; n++; }
      }
      s[y * w + x] = a / n;
    }
    // Schwelle je Bildbereich (3×3 Felder, weich übergeblendet): gleicht Schatten und Helligkeitsverlauf aus
    const tg = otsu(s), N = 3, tw = w / N, th = h / N, ts = [];
    for (let ty = 0; ty < N; ty++) for (let tx = 0; tx < N; tx++) {
      const x0 = Math.max(0, Math.floor((tx - 0.25) * tw)), x1 = Math.min(w, Math.ceil((tx + 1.25) * tw));
      const y0 = Math.max(0, Math.floor((ty - 0.25) * th)), y1 = Math.min(h, Math.ceil((ty + 1.25) * th));
      const f = new Uint8Array((x1 - x0) * (y1 - y0)); let k = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) f[k++] = s[y * w + x];
      const t = otsu(f);
      // nur verwenden, wenn der Bereich klar zweigeteilt ist (Papier und Unterlage)
      let n0 = 0, n1 = 0, m0 = 0, m1 = 0;
      for (let i = 0; i < f.length; i++) if (f[i] > t) { n1++; m1 += f[i]; } else { n0++; m0 += f[i]; }
      const ok = n0 > f.length * 0.05 && n1 > f.length * 0.05 && (m1 / n1) - (m0 / n0) > 25;
      ts.push(ok ? t : null);
    }
    const gueltig = ts.filter(x => x !== null);
    const mittel = gueltig.length ? gueltig.reduce((a, b) => a + b, 0) / gueltig.length : tg;
    for (let i = 0; i < ts.length; i++) if (ts[i] === null) ts[i] = mittel;
    const hell = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const fy = Math.min(N - 1, Math.max(0, y / th - 0.5)), y0 = Math.floor(fy), y1 = Math.min(N - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < w; x++) {
        const fx = Math.min(N - 1, Math.max(0, x / tw - 0.5)), x0 = Math.floor(fx), x1 = Math.min(N - 1, x0 + 1), tx = fx - x0;
        const t = (ts[y0 * N + x0] * (1 - tx) + ts[y0 * N + x1] * tx) * (1 - ty) + (ts[y1 * N + x0] * (1 - tx) + ts[y1 * N + x1] * tx) * ty;
        hell[y * w + x] = s[y * w + x] > t ? 1 : 0;
      }
    }
    // Schrift im Papier schließen: helle Fläche um 2 Pixel erweitern und wieder verkleinern
    const morph = (src, erweitern) => {
      const out = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let v = erweitern ? 0 : 1;
        for (let dy = -2; dy <= 2 && v === (erweitern ? 0 : 1); dy++) for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx, yy = y + dy;
          const p = xx >= 0 && yy >= 0 && xx < w && yy < h ? src[yy * w + xx] : 0;
          if (erweitern && p) { v = 1; break; }
          if (!erweitern && !p) { v = 0; break; }
        }
        out[y * w + x] = v;
      }
      return out;
    };
    const m = morph(morph(hell, true), false);
    // größte zusammenhängende helle Fläche
    const lab = new Int32Array(w * h);
    const stack = new Int32Array(w * h);
    let bestLab = 0, bestN = 0, nLab = 0;
    for (let i = 0; i < m.length; i++) {
      if (!m[i] || lab[i]) continue;
      nLab++; let sp = 0, n = 0; stack[sp++] = i; lab[i] = nLab;
      while (sp) {
        const p = stack[--sp]; n++;
        const x = p % w, y = (p - x) / w;
        if (x > 0 && m[p - 1] && !lab[p - 1]) { lab[p - 1] = nLab; stack[sp++] = p - 1; }
        if (x < w - 1 && m[p + 1] && !lab[p + 1]) { lab[p + 1] = nLab; stack[sp++] = p + 1; }
        if (y > 0 && m[p - w] && !lab[p - w]) { lab[p - w] = nLab; stack[sp++] = p - w; }
        if (y < h - 1 && m[p + w] && !lab[p + w]) { lab[p + w] = nLab; stack[sp++] = p + w; }
      }
      if (n > bestN) { bestN = n; bestLab = nLab; }
    }
    const anteil = bestN / (w * h);
    if (anteil < 0.12 || anteil > 0.97) return ganz;
    // Randpunkte der Fläche, konvexe Hülle
    const pts = [];
    for (let y = 0; y < h; y++) {
      let l = -1, r = -1;
      for (let x = 0; x < w; x++) if (lab[y * w + x] === bestLab) { if (l < 0) l = x; r = x; }
      if (l >= 0) { pts.push([l, y]); if (r !== l) pts.push([r, y]); }
    }
    const hull = huelle(pts);
    if (hull.length < 4) return ganz;
    const quad = viereck(hull);
    if (!quad) return ganz;
    // Plausibilität: Fläche des Vierecks ähnlich der Fläche, nicht zu schief
    const fl = Math.abs(flaeche(quad));
    if (fl < 0.1 * w * h || bestN / fl < 0.85) return ganz;
    return { punkte: quad, erkannt: true, anteil };
  }
  function kreuz(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
  function huelle(p) {
    p = p.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const lo = [], hi = [];
    for (const q of p) { while (lo.length >= 2 && kreuz(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && kreuz(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
    return lo.slice(0, -1).concat(hi.slice(0, -1));
  }
  function flaeche(q) { let a = 0; for (let i = 0; i < q.length; i++) { const p = q[i], n = q[(i + 1) % q.length]; a += p[0] * n[1] - n[0] * p[1]; } return a / 2; }
  // Viereck größter Fläche aus der Hülle (Diagonale = am weitesten entfernte Punkte, dazu je der entfernteste Punkt beidseits)
  function viereck(hull) {
    let a = 0, c = 0, d = -1;
    for (let i = 0; i < hull.length; i++) for (let j = i + 1; j < hull.length; j++) {
      const dx = hull[i][0] - hull[j][0], dy = hull[i][1] - hull[j][1], e = dx * dx + dy * dy;
      if (e > d) { d = e; a = i; c = j; }
    }
    let b = -1, bd = 0, e2 = -1, ed = 0;
    for (let i = 0; i < hull.length; i++) {
      const k = kreuz(hull[a], hull[c], hull[i]);
      if (k > bd) { bd = k; b = i; }
      if (k < ed) { ed = k; e2 = i; }
    }
    if (b < 0 || e2 < 0) return null;
    const q = [hull[a], hull[b], hull[c], hull[e2]];
    return ordnen(q);
  }
  // Reihenfolge: oben-links, oben-rechts, unten-rechts, unten-links
  function ordnen(q) {
    const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
    const r = q.slice().sort((p, s) => Math.atan2(p[1] - cy, p[0] - cx) - Math.atan2(s[1] - cy, s[0] - cx));
    // atan2 aufsteigend im Bildkoordinatensystem = im Uhrzeigersinn; Start bei kleinster x+y
    let st = 0; for (let i = 1; i < 4; i++) if (r[i][0] + r[i][1] < r[st][0] + r[st][1]) st = i;
    return [0, 1, 2, 3].map(i => r[(st + i) % 4]);
  }

  // ---------------------------------------------------------------- Entzerren (perspektivische Transformation)
  function loese(A, b) {
    const n = b.length;
    for (let i = 0; i < n; i++) {
      let mx = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[mx][i])) mx = r;
      [A[i], A[mx]] = [A[mx], A[i]]; [b[i], b[mx]] = [b[mx], b[i]];
      if (Math.abs(A[i][i]) < 1e-12) return null;
      for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
    }
    const x = new Array(n);
    for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; }
    return x;
  }
  // Abbildung Zielrechteck (W×H) → Viereck im Quellbild
  function homographie(quad, W, H) {
    const ziel = [[0, 0], [W, 0], [W, H], [0, H]];
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [u, v] = ziel[i], [x, y] = quad[i];
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
    }
    const h = loese(A, b);
    return h ? h.concat(1) : null;
  }
  function zielGroesse(quad, maxSeite) {
    const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    let W = (d(quad[0], quad[1]) + d(quad[3], quad[2])) / 2, H = (d(quad[0], quad[3]) + d(quad[1], quad[2])) / 2;
    const f = Math.min(1, maxSeite / Math.max(W, H));
    return [Math.max(1, Math.round(W * f)), Math.max(1, Math.round(H * f))];
  }
  // src: Graustufen w×h; Ergebnis Graustufen W×H (bilinear)
  function entzerren(src, w, h, quad, W, H) {
    const m = homographie(quad, W, H);
    const out = new Uint8Array(W * H);
    if (!m) return out.fill(255);
    for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) {
      const z = m[6] * u + m[7] * v + 1;
      const x = (m[0] * u + m[1] * v + m[2]) / z, y = (m[3] * u + m[4] * v + m[5]) / z;
      const x0 = Math.floor(x), y0 = Math.floor(y);
      if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) { out[v * W + u] = 255; continue; }
      const fx = x - x0, fy = y - y0, i = y0 * w + x0;
      out[v * W + u] = (src[i] * (1 - fx) + src[i + 1] * fx) * (1 - fy) + (src[i + w] * (1 - fx) + src[i + w + 1] * fx) * fy;
    }
    return out;
  }

  // ---------------------------------------------------------------- Aufbereiten: Schatten ausgleichen, Kontrast
  function aufbereiten(g, W, H) {
    const B = 16, sw = Math.ceil(W / B), sh = Math.ceil(H / B);
    // Hintergrund (Papierhelligkeit) je Block: helles Quantil statt Mittelwert, damit Schrift nicht zählt
    let bg = new Float32Array(sw * sh);
    const hist = new Uint32Array(256);
    for (let by = 0; by < sh; by++) for (let bx = 0; bx < sw; bx++) {
      hist.fill(0); let n = 0;
      for (let y = by * B; y < Math.min(H, by * B + B); y++) for (let x = bx * B; x < Math.min(W, bx * B + B); x++) { hist[g[y * W + x]]++; n++; }
      let k = 0, z = 255; const ziel = n * 0.1;
      for (; z > 0; z--) { k += hist[z]; if (k >= ziel) break; }
      bg[by * sw + bx] = z;
    }
    // größere Umgebung: Maximum (Schriftblöcke überbrücken), dann glätten
    const filter = (a, r, fn) => {
      const o = new Float32Array(a.length);
      for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
        let v = fn === 'max' ? 0 : 0, n = 0;
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= sw || yy >= sh) continue;
          const p = a[yy * sw + xx];
          if (fn === 'max') v = Math.max(v, p); else { v += p; n++; }
        }
        o[y * sw + x] = fn === 'max' ? v : v / n;
      }
      return o;
    };
    bg = filter(filter(bg, 1, 'max'), 2, 'mittel');
    const out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      const fy = Math.min(sh - 1, Math.max(0, y / B - 0.5)), y0 = Math.floor(fy), y1 = Math.min(sh - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < W; x++) {
        const fx = Math.min(sw - 1, Math.max(0, x / B - 0.5)), x0 = Math.floor(fx), x1 = Math.min(sw - 1, x0 + 1), tx = fx - x0;
        const b = (bg[y0 * sw + x0] * (1 - tx) + bg[y0 * sw + x1] * tx) * (1 - ty) + (bg[y1 * sw + x0] * (1 - tx) + bg[y1 * sw + x1] * tx) * ty;
        let v = g[y * W + x] / Math.max(24, b);           // 1 = Papier
        v = (v - 0.25) / 0.65;                              // Kontrast: dunkle Töne schwarz, Papier weiß
        out[y * W + x] = v >= 1 ? 255 : v <= 0 ? 0 : Math.round(255 * Math.pow(v, 1.4));
      }
    }
    // Dunkle, gefüllte Flächen mit heller Schrift (z. B. Tabellenkopf weiß auf farbigem Grund) umkehren, damit die Schrift lesbar wird.
    // Erkannt werden zusammenhängende dunkle Bereiche, die groß und überwiegend gefüllt sind (keine Buchstaben, keine Linien).
    const lab = new Int32Array(W * H), st = new Int32Array(W * H);
    let nl = 0;
    for (let i0 = 0; i0 < W * H; i0++) {
      if (out[i0] >= 110 || lab[i0]) continue;
      nl++; let sp = 0, n = 0, x0 = W, x1 = 0, y0 = H, y1 = 0; st[sp++] = i0; lab[i0] = nl;
      while (sp) {
        const p = st[--sp]; n++;
        const x = p % W, y = (p - x) / W;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && out[p - 1] < 110 && !lab[p - 1]) { lab[p - 1] = nl; st[sp++] = p - 1; }
        if (x < W - 1 && out[p + 1] < 110 && !lab[p + 1]) { lab[p + 1] = nl; st[sp++] = p + 1; }
        if (y > 0 && out[p - W] < 110 && !lab[p - W]) { lab[p - W] = nl; st[sp++] = p - W; }
        if (y < H - 1 && out[p + W] < 110 && !lab[p + W]) { lab[p + W] = nl; st[sp++] = p + W; }
      }
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      if (bw > W * 0.08 && bh > H * 0.008 && bh < H * 0.2 && n / (bw * bh) > 0.5) {
        // je Zeile vom ersten bis zum letzten Pixel der Fläche umkehren (folgt einer leichten Schräglage)
        for (let y = y0; y <= y1; y++) {
          let a = -1, b = -1;
          for (let x = x0; x <= x1; x++) if (lab[y * W + x] === nl) { if (a < 0) a = x; b = x; }
          for (let x = a; a >= 0 && x <= b; x++) out[y * W + x] = 255 - out[y * W + x];
        }
      }
    }
    return out;
  }
  function drehen90(g, W, H) {           // im Uhrzeigersinn
    const out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[x * H + (H - 1 - y)] = g[y * W + x];
    return out;
  }

  // ---------------------------------------------------------------- Bild-PDF aus JPEG-Seiten (unverändertes Seitenbild, A4)
  function bildPdf(seiten, titel) {
    const enc = s => { const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) & 255; return a; };
    const teile = []; let laenge = 0; const offs = [];
    const add = x => { const b = typeof x === 'string' ? enc(x) : x; teile.push(b); laenge += b.length; };
    const obj = (nr, inhalt) => { offs[nr] = laenge; add(nr + ' 0 obj\n'); for (const c of [].concat(inhalt)) add(c); add('\nendobj\n'); };
    add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    const n = seiten.length, nr = i => 3 + i * 3;
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Count ${n} /Kids [${seiten.map((_, i) => nr(i) + ' 0 R').join(' ')}] >>`);
    seiten.forEach((s, i) => {
      const quer = s.w > s.h;
      const PW = quer ? 841.89 : 595.28, PH = quer ? 595.28 : 841.89;
      const f = Math.min(PW / s.w, PH / s.h), bw = s.w * f, bh = s.h * f, x = (PW - bw) / 2, y = (PH - bh) / 2;
      const inhalt = `q ${bw.toFixed(2)} 0 0 ${bh.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /Im0 Do Q`;
      obj(nr(i), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 ${nr(i) + 2} 0 R >> >> /Contents ${nr(i) + 1} 0 R >>`);
      obj(nr(i) + 1, [`<< /Length ${inhalt.length} >>\nstream\n`, inhalt, '\nendstream']);
      obj(nr(i) + 2, [`<< /Type /XObject /Subtype /Image /Width ${s.w} /Height ${s.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${s.jpeg.length} >>\nstream\n`, s.jpeg, '\nendstream']);
    });
    const info = nr(n);
    const t = String(titel || 'Scan').replace(/[()\\]/g, '');
    obj(info, `<< /Title (${t}) /Producer (Belege-App Scan) >>`);
    const xref = laenge;
    let x = `xref\n0 ${info + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= info; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
    add(x + `trailer\n<< /Size ${info + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(laenge); let p = 0;
    for (const tt of teile) { out.set(tt, p); p += tt.length; }
    return out;
  }

  // ---------------------------------------------------------------- Texterkennung → Zeilen wie beim PDF-Import (Millimeter)
  // Typische Lesefehler in Zahlen korrigieren (nur in Wörtern, die überwiegend aus Ziffern bestehen)
  function zahlKorrektur(s) {
    if (!/\d/.test(s)) return s;
    const ziffern = (s.match(/\d/g) || []).length, buchst = (s.match(/[A-Za-zÄÖÜäöü]/g) || []).length;
    if (buchst === 0 || buchst > ziffern / 2 || /^[A-Za-z]{2,}/.test(s)) return s;
    return s.replace(/[Oo](?=[\d.,])|(?<=[\d.,])[Oo]/g, '0').replace(/(?<=\d)[lI|](?=\d)/g, '1').replace(/(?<=\d)S(?=\d)/g, '5').replace(/(?<=\d)B(?=\d)/g, '8');
  }
  // woerter: [{text, x0,y0,x1,y1 (Pixel), konf (0–100)}]; breitePx: Bildbreite = Dokumentbreite (A4: 210 mm)
  function ocrZeilen(woerter, breitePx, breiteMm) {
    const f = (breiteMm || 210) / breitePx;
    const w = woerter.filter(x => String(x.text || '').trim()).map(x => ({
      s: zahlKorrektur(String(x.text).trim()), x: x.x0 * f, r: x.x1 * f, o: x.y0 * f, u: x.y1 * f, k: x.konf === undefined ? 100 : x.konf
    }));
    w.forEach(x => { x.m = (x.o + x.u) / 2; x.h = x.u - x.o; });
    w.sort((a, b) => a.m - b.m);
    const zeilen = [];
    for (const x of w) {
      const z = zeilen.find(z => Math.abs(z.m - x.m) < Math.max(1.2, Math.min(z.h, x.h) * 0.55));
      if (z) { z.w.push(x); z.m = (z.m * (z.w.length - 1) + x.m) / z.w.length; z.h = Math.max(z.h, x.h); }
      else zeilen.push({ m: x.m, h: x.h, w: [x] });
    }
    const out = [];
    for (const z of zeilen) {
      z.w.sort((a, b) => a.x - b.x);
      const hs = z.w.map(x => x.h).sort((a, b) => a - b), hm = hs[Math.floor(hs.length / 2)];
      const zellen = [];
      for (const x of z.w) {
        const c = zellen[zellen.length - 1];
        if (c && x.x - c.r < hm * 0.9) { c.s += ' ' + x.s; c.r = x.r; c.k = Math.min(c.k, x.k); }
        else zellen.push({ x: x.x, r: x.r, s: x.s, k: x.k });
      }
      const g = hm / 0.7 * 72 / 25.4;      // Wortkasten ≈ 70 % der Schriftgröße
      const oben = Math.min(...z.w.map(x => x.u)) ;
      for (const c of zellen) c.s = c.s.replace(/(^|\s)[8S$]\s?(19\s*UStG)/, '$1§ $2');
      out.push({ oben, zellen: zellen.map(c => ({ x: c.x, s: c.s, g, k: c.k })), text: zellen.map(c => c.s).join('  '), g, konf: Math.min(...zellen.map(c => c.k)) });
    }
    out.sort((a, b) => a.oben - b.oben);
    return out;
  }

  // ---------------------------------------------------------------- Unsichere Werte markieren
  // a: Ergebnis von PDFText.analysieren; seiten: Zeilen mit Konfidenz (k je Zelle). Felder, deren Fundstelle unsicher gelesen wurde
  // oder nicht wiedergefunden wird, gelten als unsicher.
  function unsicherheit(a, seiten, grenze) {
    grenze = grenze || 80;
    const zellen = [].concat(...seiten.map(s => [].concat(...s.map(z => z.zellen))));
    const norm = t => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const de = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? [m[3] + '.' + m[2] + '.' + m[1], m[3] + '.' + m[2] + '.' + m[1].slice(2)] : []; };
    const geld = v => { if (typeof v !== 'number') return []; const a = Math.abs(v).toFixed(2); const [g, c] = a.split('.'); const t = g.replace(/\B(?=(\d{3})+(?!\d))/g, '.'); return [t + ',' + c, g + ',' + c, g.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + c]; };
    // Fundstelle nur an Wortgrenzen (z. B. „50,00“ zählt nicht in „950,00“ oder „050,00“)
    const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const suche = nadeln => {
      let best = -1;
      for (const n of nadeln.map(norm).filter(Boolean)) {
        const re = new RegExp('(^|[^0-9a-zäöüß.,])' + esc(n) + '($|[^0-9a-zäöüß])');
        for (const c of zellen) if (re.test(norm(c.s))) best = Math.max(best, c.k === undefined ? 100 : c.k);
      }
      return best;
    };
    const u = {};
    for (const k of Object.keys(a.erkannt || {})) {
      const v = a[k];
      if (typeof v === 'boolean' || typeof v === 'object') continue;
      const nadeln = /^(datum|faellig|von|bis)$/.test(k) ? de(v) : /^(gesamt|netto|ust)$/.test(k) ? geld(v) : [String(v === undefined ? '' : v)];
      const kf = suche(nadeln);
      if (kf < grenze) u[k] = true;
    }
    (a.positionen || []).forEach((p, i) => {
      const kf = Math.min(suche(geld(p.betrag)), p.preis !== null && p.preis !== undefined ? suche(geld(p.preis)) : 100);
      if (kf < grenze) u['pos' + i] = true;
    });
    return u;
  }

  // ---------------------------------------------------------------- Plausibilitätsprüfung (Scan und PDF)
  function plausibel(a, heute) {
    const h = [];
    const r2 = v => Math.round(v * 100) / 100;
    const eur = v => r2(v).toFixed(2).replace('.', ',') + ' €';
    const pos = a.positionen || [];
    pos.forEach((p, i) => {
      if (typeof p.menge === 'number' && typeof p.preis === 'number' && typeof p.betrag === 'number' && Math.abs(r2(p.menge * p.preis) - p.betrag) > 0.011)
        h.push(`Position ${i + 1}: Menge × Einzelpreis (${eur(p.menge * p.preis)}) passt nicht zum Betrag (${eur(p.betrag)}).`);
    });
    const summe = r2(pos.reduce((s, p) => s + (typeof p.betrag === 'number' ? p.betrag : 0), 0));
    const basis = a.ku === false || a.ust ? (typeof a.netto === 'number' ? a.netto : null) : (typeof a.gesamt === 'number' ? a.gesamt : null);
    if (pos.length && basis !== null && Math.abs(summe - basis) > 0.011) h.push(`Die Summe der Positionen (${eur(summe)}) passt nicht zum ${a.ku === false || a.ust ? 'Nettobetrag' : 'Gesamtbetrag'} (${eur(basis)}).`);
    if (typeof a.netto === 'number' && typeof a.ust === 'number' && typeof a.gesamt === 'number' && Math.abs(r2(a.netto + a.ust) - a.gesamt) > 0.011)
      h.push(`Netto + Umsatzsteuer (${eur(a.netto + a.ust)}) ergibt nicht den Gesamtbetrag (${eur(a.gesamt)}).`);
    const d = heute || new Date().toISOString().slice(0, 10);
    if (a.datum && (a.datum < '2000-01-01' || a.datum > String(Number(d.slice(0, 4)) + 1) + d.slice(4))) h.push('Das Rechnungsdatum wirkt unplausibel – bitte prüfen.');
    if (a.datum && a.faellig && a.faellig < a.datum) h.push('„Zahlbar bis“ liegt vor dem Rechnungsdatum – bitte prüfen.');
    if (a.von && a.bis && a.bis < a.von) h.push('Der Leistungszeitraum endet vor seinem Beginn – bitte prüfen.');
    return h;
  }

  // ---------------------------------------------------------------- Browser: Bilder, Texterkennung
  const IM_BROWSER = typeof document !== 'undefined';
  let ocrWorker = null, ocrLaden = null;
  function basis() { return new URL('ocr/', document.baseURI).href; }
  function simd() {
    try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch (e) { return false; }
  }
  function skript(src) {
    return new Promise((res, rej) => {
      if (root.Tesseract) return res();
      const s = document.createElement('script'); s.src = src; s.onload = () => res(); s.onerror = () => rej(new Error('Texterkennung konnte nicht geladen werden'));
      document.head.appendChild(s);
    });
  }
  // Lädt die Texterkennung (einmalig ca. 6 MB, danach offline aus dem Zwischenspeicher)
  function ocrBereit(fortschritt) {
    if (ocrWorker) return Promise.resolve(ocrWorker);
    if (ocrLaden) return ocrLaden;
    const b = basis();
    ocrLaden = skript(b + 'tesseract.min.js').then(() => root.Tesseract.createWorker('deu', 1, {
      workerPath: b + 'worker.min.js', corePath: b + (simd() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'),
      langPath: b.replace(/\/$/, ''), workerBlobURL: false, gzip: true, cacheMethod: 'none',
      logger: m => { if (fortschritt && m && m.status) fortschritt(m.status, m.progress || 0); }
    })).then(async w => {
      await w.setParameters({ preserve_interword_spaces: '1', user_defined_dpi: '200' });
      ocrWorker = w; return w;
    }).catch(e => { ocrLaden = null; throw e; });
    return ocrLaden;
  }
  // Dateien der Texterkennung im Hintergrund in den Offline-Speicher holen (beim Öffnen des Scanners)
  function vorladen() {
    const b = basis();
    return Promise.all(['tesseract.min.js', 'worker.min.js', simd() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js', 'deu.traineddata.gz']
      .map(f => fetch(b + f).then(r => r.ok).catch(() => false))).then(l => l.every(Boolean));
  }
  async function ocrBeenden() { if (ocrWorker) { const w = ocrWorker; ocrWorker = null; ocrLaden = null; await w.terminate(); } }
  // canvas → Wörter mit Position und Konfidenz
  async function erkennen(canvas, fortschritt) {
    const w = await ocrBereit(fortschritt);
    const r = await w.recognize(canvas, {}, { text: true, blocks: true });
    const woerter = [];
    for (const b of (r.data.blocks || [])) for (const p of (b.paragraphs || [])) for (const l of (p.lines || [])) for (const x of (l.words || []))
      woerter.push({ text: x.text, x0: x.bbox.x0, y0: x.bbox.y0, x1: x.bbox.x1, y1: x.bbox.y1, konf: x.confidence });
    return { woerter, text: r.data.text || '', konf: r.data.confidence };
  }

  // Bilddatei laden (EXIF-Ausrichtung wird vom Browser berücksichtigt), auf max. Kantenlänge begrenzen
  function bildLaden(blob, maxSeite) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(blob), img = new Image();
      img.onload = () => {
        const f = Math.min(1, (maxSeite || 3000) / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); res(c);
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Das Bild konnte nicht gelesen werden.')); };
      img.src = url;
    });
  }
  function canvasGrau(c) { return grau(c.getContext('2d').getImageData(0, 0, c.width, c.height).data, c.width * c.height); }
  function grauCanvas(g, W, H) {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d'), id = ctx.createImageData(W, H), d = id.data;
    for (let i = 0, j = 0; i < g.length; i++, j += 4) { d[j] = d[j + 1] = d[j + 2] = g[i]; d[j + 3] = 255; }
    ctx.putImageData(id, 0, 0); return c;
  }
  // Ecken im (großen) Bild erkennen: Erkennung auf einer verkleinerten Kopie
  function eckenFinden(c) {
    const f = Math.min(1, 360 / Math.max(c.width, c.height));
    const k = document.createElement('canvas'); k.width = Math.max(8, Math.round(c.width * f)); k.height = Math.max(8, Math.round(c.height * f));
    k.getContext('2d').drawImage(c, 0, 0, k.width, k.height);
    const e = ecken(canvasGrau(k), k.width, k.height);
    const sx = c.width / k.width, sy = c.height / k.height;
    return { punkte: e.punkte.map(p => [p[0] * sx, p[1] * sy]), erkannt: e.erkannt };
  }
  // Seite herstellen: entzerren + aufbereiten → Graustufen-Canvas
  function seiteHerstellen(c, quad, drehung, maxSeite) {
    const g = canvasGrau(c);
    let [W, H] = zielGroesse(quad, maxSeite || 2400);
    let s = aufbereiten(entzerren(g, c.width, c.height, quad, W, H), W, H);
    for (let i = 0; i < ((drehung || 0) / 90) % 4; i++) { s = drehen90(s, W, H); [W, H] = [H, W]; }
    return grauCanvas(s, W, H);
  }
  function jpeg(c, q) {
    return new Promise(res => c.toBlob(b => b.arrayBuffer().then(x => res(new Uint8Array(x))), 'image/jpeg', q || 0.82));
  }

  const api = { grau, otsu, ecken, homographie, zielGroesse, entzerren, aufbereiten, drehen90, bildPdf, zahlKorrektur, ocrZeilen, unsicherheit, plausibel };
  if (IM_BROWSER) Object.assign(api, { vorladen, ocrBereit, ocrBeenden, erkennen, bildLaden, eckenFinden, seiteHerstellen, grauCanvas, jpeg, simd });
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Scanner = api;
})(typeof self !== 'undefined' ? self : this);
