/* Text aus PDF-Rechnungen auslesen – vollständig lokal, ohne externe Bibliotheken.
   Unterstützt die üblichen PDFs aus Excel, LibreOffice, Word und dieser App (FlateDecode, Objektströme,
   WinAnsi- und Unicode-Schriften). Das Ergebnis ist nur ein Vorschlag und wird vor dem Speichern geprüft. */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- Inflate (zlib / FlateDecode)
  const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const CLORD = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  function baue(len, n) {
    const counts = new Uint16Array(16), offs = new Uint16Array(16), symbols = new Uint16Array(n);
    for (let i = 0; i < n; i++) counts[len[i]]++;
    counts[0] = 0;
    for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + counts[i - 1];
    for (let i = 0; i < n; i++) if (len[i]) symbols[offs[len[i]]++] = i;
    return { counts, symbols };
  }
  let FEST = null;
  function inflate(src) {
    let pos = ((src[0] & 0x0f) === 8 && ((src[0] << 8) | src[1]) % 31 === 0) ? 2 : 0;   // zlib-Kopf überspringen
    let bb = 0, bc = 0, out = new Uint8Array(Math.max(1024, src.length * 4)), ol = 0;
    const platz = n => { if (ol + n > out.length) { const o = new Uint8Array(Math.max(out.length * 2, ol + n)); o.set(out.subarray(0, ol)); out = o; } };
    const bits = n => {
      while (bc < n) { if (pos >= src.length) throw new Error('Ende'); bb |= src[pos++] << bc; bc += 8; }
      const v = bb & ((1 << n) - 1); bb >>>= n; bc -= n; return v;
    };
    const dec = t => {
      let code = 0, first = 0, index = 0;
      for (let l = 1; l < 16; l++) {
        code |= bits(1);
        const c = t.counts[l];
        if (code - c < first) return t.symbols[index + (code - first)];
        index += c; first += c; first <<= 1; code <<= 1;
      }
      throw new Error('Code');
    };
    if (!FEST) {
      const l = new Uint8Array(288);
      for (let i = 0; i < 288; i++) l[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
      FEST = { lit: baue(l, 288), dist: baue(new Uint8Array(30).fill(5), 30) };
    }
    try {
      let fin = 0;
      do {
        fin = bits(1);
        const typ = bits(2);
        if (typ === 0) {
          bb = 0; bc = 0;
          const n = src[pos] | (src[pos + 1] << 8); pos += 4;
          platz(n); out.set(src.subarray(pos, pos + n), ol); ol += n; pos += n;
          continue;
        }
        let lit, dist;
        if (typ === 1) { lit = FEST.lit; dist = FEST.dist; }
        else if (typ === 2) {
          const hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
          const cl = new Uint8Array(19);
          for (let i = 0; i < hclen; i++) cl[CLORD[i]] = bits(3);
          const clt = baue(cl, 19);
          const ln = new Uint8Array(hlit + hdist);
          for (let i = 0; i < hlit + hdist;) {
            const s = dec(clt);
            if (s < 16) ln[i++] = s;
            else if (s === 16) { const p = ln[i - 1]; for (let r = 3 + bits(2); r > 0; r--) ln[i++] = p; }
            else if (s === 17) i += 3 + bits(3);
            else i += 11 + bits(7);
          }
          lit = baue(ln.subarray(0, hlit), hlit); dist = baue(ln.subarray(hlit), hdist);
        } else throw new Error('Blocktyp');
        for (;;) {
          const s = dec(lit);
          if (s < 256) { platz(1); out[ol++] = s; }
          else if (s === 256) break;
          else {
            const k = s - 257, len = LBASE[k] + bits(LEXT[k]);
            const d = dec(dist), ab = DBASE[d] + bits(DEXT[d]);
            platz(len);
            for (let i = 0; i < len; i++, ol++) out[ol] = out[ol - ab];
          }
        }
      } while (!fin);
    } catch (e) { /* beschädigt/abgeschnitten: bisher Gelesenes verwenden */ }
    return out.subarray(0, ol);
  }

  // ---------------------------------------------------------------- PDF-Objekte
  const latin1 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return s; };
  const WS = c => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
  const DELIM = '()<>[]{}/%';

  // Ein PDF-Objekt aus einem String lesen (für Dictionaries, Arrays, Werte)
  function leseObjekt(s, i) {
    const p = { i };
    const v = wert(s, p);
    return { v, i: p.i };
  }
  function ueberspringe(s, p) {
    for (;;) {
      while (p.i < s.length && WS(s.charCodeAt(p.i))) p.i++;
      if (s[p.i] === '%') { while (p.i < s.length && s[p.i] !== '\n' && s[p.i] !== '\r') p.i++; } else return;
    }
  }
  function wort(s, p) {
    const a = p.i;
    while (p.i < s.length && !WS(s.charCodeAt(p.i)) && DELIM.indexOf(s[p.i]) < 0) p.i++;
    return s.slice(a, p.i);
  }
  function litString(s, p) {
    let tiefe = 1, o = '';
    p.i++;
    while (p.i < s.length) {
      const c = s[p.i++];
      if (c === '\\') {
        const n = s[p.i++];
        if (n === 'n') o += '\n'; else if (n === 'r') o += '\r'; else if (n === 't') o += '\t'; else if (n === 'b') o += '\b'; else if (n === 'f') o += '\f';
        else if (n >= '0' && n <= '7') { let z = n; while (z.length < 3 && s[p.i] >= '0' && s[p.i] <= '7') z += s[p.i++]; o += String.fromCharCode(parseInt(z, 8) & 255); }
        else if (n === '\r') { if (s[p.i] === '\n') p.i++; }
        else if (n === '\n') { /* Zeilenfortsetzung */ }
        else o += n;
      } else if (c === '(') { tiefe++; o += c; }
      else if (c === ')') { if (--tiefe === 0) break; o += c; }
      else o += c;
    }
    return o;
  }
  function hexString(s, p) {
    const e = s.indexOf('>', p.i);
    let h = s.slice(p.i + 1, e).replace(/[^0-9a-fA-F]/g, '');
    p.i = e + 1;
    if (h.length % 2) h += '0';
    let o = '';
    for (let i = 0; i < h.length; i += 2) o += String.fromCharCode(parseInt(h.substr(i, 2), 16));
    return o;
  }
  function wert(s, p) {
    ueberspringe(s, p);
    const c = s[p.i];
    if (c === '<' && s[p.i + 1] === '<') {
      p.i += 2;
      const d = Object.create(null);
      for (;;) {
        ueberspringe(s, p);
        if (s[p.i] === '>' && s[p.i + 1] === '>') { p.i += 2; return d; }
        if (p.i >= s.length) return d;
        if (s[p.i] !== '/') { p.i++; continue; }
        p.i++;
        const k = wort(s, p);
        d[k] = wert(s, p);
      }
    }
    if (c === '[') {
      p.i++;
      const a = [];
      for (;;) {
        ueberspringe(s, p);
        if (s[p.i] === ']') { p.i++; return a; }
        if (p.i >= s.length) return a;
        a.push(wert(s, p));
      }
    }
    if (c === '(') return { str: litString(s, p) };
    if (c === '<') return { str: hexString(s, p) };
    if (c === '/') { p.i++; return '/' + wort(s, p); }
    const w = wort(s, p);
    if (w === '') { p.i++; return null; }
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) {
      // Referenz "n g R"?
      const q = { i: p.i };
      ueberspringe(s, q);
      const m = /^(\d+)\s+R(?![A-Za-z])/.exec(s.slice(q.i, q.i + 16));
      if (m && /^\d+$/.test(w)) { p.i = q.i + m[0].length; return { ref: Number(w) }; }
      return Number(w);
    }
    if (w === 'true') return true;
    if (w === 'false') return false;
    if (w === 'null') return null;
    return { op: w };
  }

  function dekodiere(dict, roh) {
    let f = dict.Filter;
    if (!f) return roh;
    if (!Array.isArray(f)) f = [f];
    let d = roh;
    for (const x of f) {
      if (x === '/FlateDecode' || x === '/Fl') d = inflate(d);
      else return null;                       // Bilder (DCT) usw. werden nicht gebraucht
    }
    return d;
  }

  function objekteLesen(bytes) {
    const s = latin1(bytes);
    const obj = new Map();
    const re = /(\d+)\s+(\d+)\s+obj\b/g;
    let m;
    while ((m = re.exec(s))) {
      const nr = Number(m[1]);
      let i = m.index + m[0].length;
      let r;
      try { r = leseObjekt(s, i); } catch (e) { continue; }
      const eintrag = { v: r.v };
      let j = r.i;
      while (j < s.length && WS(s.charCodeAt(j))) j++;
      if (s.startsWith('stream', j) && r.v && typeof r.v === 'object' && !Array.isArray(r.v)) {
        j += 6;
        if (s[j] === '\r') j++;
        if (s[j] === '\n') j++;
        let len = typeof r.v.Length === 'number' ? r.v.Length : -1;
        if (len < 0 || s.slice(j + len, j + len + 30).indexOf('endstream') < 0) {
          const e = s.indexOf('endstream', j);
          len = e < 0 ? s.length - j : e - j;
          while (len > 0 && (s[j + len - 1] === '\n' || s[j + len - 1] === '\r')) len--;
        }
        eintrag.roh = bytes.subarray(j, j + len);
        re.lastIndex = j + len;
      } else re.lastIndex = r.i;
      obj.set(nr, eintrag);   // spätere Objekte (inkrementelle Updates) ersetzen frühere
    }
    // Objektströme auspacken
    for (const [, e] of [...obj]) {
      if (!e.roh || !e.v || e.v.Type !== '/ObjStm') continue;
      const d = dekodiere(e.v, e.roh);
      if (!d) continue;
      const t = latin1(d), n = e.v.N, first = e.v.First;
      const kopf = t.slice(0, first).trim().split(/\s+/).map(Number);
      for (let k = 0; k < n; k++) {
        const nr = kopf[2 * k], off = kopf[2 * k + 1];
        if (obj.has(nr) && !obj.get(nr).ausStrom) continue;
        try { obj.set(nr, { v: leseObjekt(t, first + off).v, ausStrom: true }); } catch (x) { /* ignorieren */ }
      }
    }
    return obj;
  }

  // ---------------------------------------------------------------- Schriften → Unicode
  const CP1252 = { 128: '€', 130: '‚', 131: 'ƒ', 132: '„', 133: '…', 134: '†', 135: '‡', 136: 'ˆ', 137: '‰', 138: 'Š', 139: '‹', 140: 'Œ', 142: 'Ž',
    145: '‘', 146: '’', 147: '“', 148: '”', 149: '•', 150: '–', 151: '—', 152: '˜', 153: '™', 154: 'š', 155: '›', 156: 'œ', 158: 'ž', 159: 'Ÿ' };
  const GLYPHE = { Euro: '€', endash: '–', emdash: '—', bullet: '•', quoteright: '’', quoteleft: '‘', quotedblleft: '“', quotedblright: '”', quotedblbase: '„',
    adieresis: 'ä', odieresis: 'ö', udieresis: 'ü', Adieresis: 'Ä', Odieresis: 'Ö', Udieresis: 'Ü', germandbls: 'ß', section: '§', periodcentered: '·',
    space: ' ', hyphen: '-', minus: '-', comma: ',', period: '.', colon: ':', slash: '/', ellipsis: '…', degree: '°', multiply: '×', twosuperior: '²' };
  function cmapLesen(t) {
    const map = new Map();
    let breite = 1;
    const cs = /begincodespacerange([\s\S]*?)endcodespacerange/.exec(t);
    if (cs) { const h = /<([0-9a-fA-F]+)>/.exec(cs[1]); if (h) breite = h[1].length / 2; }
    const u16 = h => { let o = ''; h = h.replace(/\s/g, ''); for (let i = 0; i + 3 < h.length + 0; i += 4) o += String.fromCharCode(parseInt(h.substr(i, 4), 16)); return o; };
    for (const b of t.match(/beginbfchar[\s\S]*?endbfchar/g) || []) {
      const re = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F\s]*)>/g; let m;
      while ((m = re.exec(b))) map.set(parseInt(m[1], 16), u16(m[2]));
    }
    for (const b of t.match(/beginbfrange[\s\S]*?endbfrange/g) || []) {
      const re = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F\s]*>|\[[^\]]*\])/g; let m;
      while ((m = re.exec(b))) {
        const lo = parseInt(m[1], 16), hi = parseInt(m[2], 16);
        if (m[3][0] === '[') {
          const l = m[3].match(/<([0-9a-fA-F\s]*)>/g) || [];
          for (let c = lo; c <= hi && c - lo < l.length; c++) map.set(c, u16(l[c - lo].slice(1, -1)));
        } else {
          const d = m[3].slice(1, -1).replace(/\s/g, '');
          const basis = u16(d);
          for (let c = lo; c <= hi && c - lo < 65536; c++) map.set(c, basis.slice(0, -1) + String.fromCharCode(basis.charCodeAt(basis.length - 1) + (c - lo)));
        }
      }
    }
    return { map, breite };
  }
  function schrift(obj, fd) {
    const f = { breite: 1, map: null, diff: null };
    if (!fd) return f;
    if (fd.Subtype === '/Type0') f.breite = 2;
    const tu = fd.ToUnicode && fd.ToUnicode.ref !== undefined ? obj.get(fd.ToUnicode.ref) : null;
    if (tu && tu.roh) {
      const d = dekodiere(tu.v, tu.roh);
      if (d) { const c = cmapLesen(latin1(d)); f.map = c.map; if (fd.Subtype === '/Type0') f.breite = c.breite; }
    }
    let enc = fd.Encoding;
    if (enc && enc.ref !== undefined) enc = (obj.get(enc.ref) || {}).v;
    if (enc && typeof enc === 'object' && Array.isArray(enc.Differences)) {
      f.diff = new Map(); let code = 0;
      for (const x of enc.Differences) {
        if (typeof x === 'number') code = x;
        else if (typeof x === 'string') {
          const n = x.slice(1);
          const u = /^uni([0-9A-Fa-f]{4})$/.exec(n);
          f.diff.set(code++, GLYPHE[n] || (u ? String.fromCharCode(parseInt(u[1], 16)) : n.length === 1 ? n : ''));
        }
      }
    }
    return f;
  }
  function text(f, roh) {
    let o = '';
    if (f.breite === 2) {
      for (let i = 0; i + 1 < roh.length; i += 2) {
        const c = (roh.charCodeAt(i) << 8) | roh.charCodeAt(i + 1);
        o += f.map && f.map.has(c) ? f.map.get(c) : '';
      }
      return o;
    }
    for (let i = 0; i < roh.length; i++) {
      const c = roh.charCodeAt(i);
      if (f.map && f.map.has(c)) o += f.map.get(c);
      else if (f.diff && f.diff.has(c)) o += f.diff.get(c);
      else o += CP1252[c] || String.fromCharCode(c);
    }
    return o;
  }

  // ---------------------------------------------------------------- Seiteninhalt lesen
  const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
  function inhaltLesen(obj, inhalt, ressourcen, ctm0, items, tiefe) {
    if (tiefe > 5) return;
    const res = aufl(obj, ressourcen) || {};
    const fontsD = aufl(obj, res.Font) || {};
    const xobjD = aufl(obj, res.XObject) || {};
    const fonts = {};
    const s = latin1(inhalt);
    const p = { i: 0 };
    let st = [];
    let g = { ctm: ctm0.slice() };
    const gStapel = [];
    let tm = [1, 0, 0, 1, 0, 0], tlm = tm.slice(), tl = 0, font = null, groesse = 10, th = 1;
    const ausgabe = roh => {
      if (!font) return;
      const t = text(font, roh);
      const m = mul(tm, g.ctm);
      const gr = Math.abs(groesse * Math.hypot(m[2], m[3])) || groesse;
      if (t) items.push({ x: m[4], y: m[5], s: t, g: gr });
      const vor = t.length * 0.5 * groesse * th;   // ungefährer Vorschub (nur für die Reihenfolge)
      tm = mul([1, 0, 0, 1, vor, 0], tm);
    };
    const neueZeile = (tx, ty) => { tlm = mul([1, 0, 0, 1, tx, ty], tlm); tm = tlm.slice(); };
    while (p.i < s.length) {
      ueberspringe(s, p);
      if (p.i >= s.length) break;
      const c = s[p.i];
      if (c === '(' || c === '<' || c === '[' || c === '/' || (c >= '0' && c <= '9') || c === '-' || c === '+' || c === '.') {
        const v = wert(s, p); st.push(v); continue;
      }
      if (c === ']' || c === '>' || c === ')' || c === '{' || c === '}') { p.i++; continue; }
      const op = wort(s, p);
      if (!op) { p.i++; continue; }
      const a = st; st = [];
      switch (op) {
        case 'q': gStapel.push({ ctm: g.ctm.slice() }); break;
        case 'Q': g = gStapel.pop() || g; break;
        case 'cm': if (a.length >= 6) g.ctm = mul(a.slice(-6), g.ctm); break;
        case 'BT': tm = [1, 0, 0, 1, 0, 0]; tlm = tm.slice(); break;
        case 'Tf': {
          const n = String(a[0]).slice(1); groesse = Number(a[1]) || groesse;
          if (!fonts[n]) fonts[n] = schrift(obj, aufl(obj, fontsD[n]));
          font = fonts[n]; break;
        }
        case 'Tz': th = (Number(a[0]) || 100) / 100; break;
        case 'TL': tl = Number(a[0]) || 0; break;
        case 'Td': neueZeile(Number(a[0]), Number(a[1])); break;
        case 'TD': tl = -Number(a[1]); neueZeile(Number(a[0]), Number(a[1])); break;
        case 'Tm': if (a.length >= 6) { tm = a.slice(-6).map(Number); tlm = tm.slice(); } break;
        case 'T*': neueZeile(0, -tl); break;
        case 'Tj': if (a[0] && a[0].str !== undefined) ausgabe(a[0].str); break;
        case "'": neueZeile(0, -tl); if (a[0] && a[0].str !== undefined) ausgabe(a[0].str); break;
        case '"': neueZeile(0, -tl); if (a[2] && a[2].str !== undefined) ausgabe(a[2].str); break;
        case 'TJ': {
          if (!Array.isArray(a[0]) || !font) break;
          let t = '';
          for (const x of a[0]) {
            if (x && x.str !== undefined) t += text(font, x.str);
            else if (typeof x === 'number' && x < -200) t += ' ';
          }
          const m = mul(tm, g.ctm);
          const gr = Math.abs(groesse * Math.hypot(m[2], m[3])) || groesse;
          if (t.trim()) items.push({ x: m[4], y: m[5], s: t, g: gr });
          tm = mul([1, 0, 0, 1, t.length * 0.5 * groesse * th, 0], tm);
          break;
        }
        case 'Do': {
          const xo = obj.get((xobjD[String(a[0]).slice(1)] || {}).ref);
          if (xo && xo.roh && xo.v.Subtype === '/Form') {
            const d = dekodiere(xo.v, xo.roh);
            if (d) inhaltLesen(obj, d, xo.v.Resources || ressourcen, mul(Array.isArray(xo.v.Matrix) ? xo.v.Matrix : [1, 0, 0, 1, 0, 0], g.ctm), items, tiefe + 1);
          }
          break;
        }
        case 'BI': { const e = s.indexOf('EI', s.indexOf('ID', p.i)); p.i = e < 0 ? s.length : e + 2; break; }
        default: break;
      }
    }
  }
  function aufl(obj, v) {
    let n = 0;
    while (v && v.ref !== undefined && n++ < 10) v = (obj.get(v.ref) || {}).v;
    return v;
  }

  // Liefert je Seite die Textzeilen (oben → unten) mit Positionen in mm
  function lesen(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (latin1(u8.subarray(0, 1024)).indexOf('%PDF') < 0) throw new Error('Keine PDF-Datei');
    const obj = objekteLesen(u8);
    // Seiten in Dokumentreihenfolge
    let kat = null;
    for (const [, e] of obj) if (e.v && e.v.Type === '/Catalog') kat = e.v;
    const seiten = [];
    const besuche = (knoten, erbe, tiefe) => {
      const k = aufl(obj, knoten);
      if (!k || tiefe > 30) return;
      const e = { Resources: k.Resources || erbe.Resources, MediaBox: k.MediaBox || erbe.MediaBox };
      if (k.Type === '/Page' || (!k.Kids && k.Contents)) seiten.push(Object.assign({}, k, e));
      else for (const kid of (aufl(obj, k.Kids) || [])) besuche(kid, e, tiefe + 1);
    };
    if (kat) besuche(kat.Pages, {}, 0);
    if (!seiten.length) for (const [, e] of obj) if (e.v && e.v.Type === '/Page') seiten.push(e.v);
    const ergebnis = [];
    for (const sd of seiten) {
      const mb = aufl(obj, sd.MediaBox) || [0, 0, 595.28, 841.89];
      const hoehe = Number(mb[3]) - Number(mb[1]);
      let cont = aufl(obj, sd.Contents);
      const teile = Array.isArray(cont) ? cont : [sd.Contents];
      const stuecke = [];
      for (const t of teile) {
        const e = t && t.ref !== undefined ? obj.get(t.ref) : null;
        if (e && e.roh) { const d = dekodiere(e.v, e.roh); if (d) stuecke.push(d); }
      }
      let len = stuecke.reduce((a, x) => a + x.length + 1, 0);
      const alles = new Uint8Array(len); let o = 0;
      for (const x of stuecke) { alles.set(x, o); o += x.length; alles[o++] = 10; }
      const items = [];
      inhaltLesen(obj, alles, sd.Resources, [1, 0, 0, 1, 0, 0], items, 0);
      const mm = 25.4 / 72;
      const it = items.map(x => ({ x: (x.x - Number(mb[0])) * mm, oben: (hoehe - (x.y - Number(mb[1]))) * mm, s: x.s.replace(/\u00a0/g, ' '), g: x.g }))
        .filter(x => x.s.trim() !== '');
      ergebnis.push(zeilen(it));
    }
    return ergebnis;
  }
  function zeilen(items) {
    items.sort((a, b) => a.oben - b.oben || a.x - b.x);
    const out = [];
    for (const x of items) {
      const z = out.length ? out[out.length - 1] : null;
      if (z && Math.abs(z.oben - x.oben) < Math.max(0.9, x.g * 0.35 * 25.4 / 72)) z.items.push(x);
      else out.push({ oben: x.oben, items: [x] });
    }
    for (const z of out) {
      z.items.sort((a, b) => a.x - b.x);
      // Zellen: nahe beieinander liegende Stücke zusammenfassen
      const zellen = [];
      for (const x of z.items) {
        const c = zellen[zellen.length - 1];
        const ende = c ? c.x + c.s.length * c.g * 0.5 * 25.4 / 72 : 0;
        if (c && x.x - ende < c.g * 0.9 * 25.4 / 72) { c.s += (/\s$/.test(c.s) || /^\s/.test(x.s) || x.x - ende < c.g * 0.12 * 25.4 / 72 ? '' : ' ') + x.s; }
        else zellen.push({ x: x.x, s: x.s, g: x.g });
      }
      for (const c of zellen) c.s = c.s.replace(/\s+/g, ' ').trim();
      z.zellen = zellen.filter(c => c.s);
      z.text = z.zellen.map(c => c.s).join('  ');
      z.g = Math.max(...z.items.map(i => i.g));
      delete z.items;
    }
    return out;
  }

  // ---------------------------------------------------------------- Rechnungsdaten erkennen
  const DATUM = '(\\d{1,2}\\.\\d{1,2}\\.\\d{2,4})';
  const BETRAG = '(-?(?:\\d{1,3}(?:[.,\\s]\\d{3})*|\\d+)[.,]\\d{2})';
  function isoDatum(t) {
    const m = /^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/.exec(String(t || '').trim());
    if (!m) return '';
    let j = Number(m[3]); if (j < 100) j += 2000;
    const d = new Date(j, Number(m[2]) - 1, Number(m[1]));
    if (d.getMonth() !== Number(m[2]) - 1) return '';
    return j + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[1]).padStart(2, '0');
  }
  function betrag(t) {
    let s = String(t || '').replace(/[€\s]/g, '').replace(/EUR/i, '');
    if (!s) return null;
    const neg = /^-/.test(s); s = s.replace(/^-/, '');
    let n;
    if (/^\d{1,3}(,\d{3})*\.\d{1,2}$/.test(s) || /^\d+\.\d{1,2}$/.test(s)) n = Number(s.replace(/,/g, ''));   // 1,370.00 (englisch)
    else n = Number(s.replace(/\./g, '').replace(',', '.'));                                               // 1.370,00 (deutsch)
    if (isNaN(n)) return null;
    return neg ? -n : n;
  }
  function menge(t) {
    const s = String(t || '').trim();
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) || /^\d+\.\d+$/.test(s)) return Number(s.replace(/,/g, ''));
    const n = Number(s.replace(/\./g, '').replace(',', '.'));
    return isNaN(n) ? null : n;
  }

  // seiten: Ergebnis von lesen(); eigene: { name, strasse, ort } zum Ausblenden der eigenen Anschrift
  function analysieren(seiten, eigene) {
    eigene = eigene || {};
    const alle = [].concat(...seiten.map((s, i) => s.map(z => Object.assign({ seite: i }, z))));
    const texte = alle.map(z => z.text);
    const voll = texte.join('\n');
    const r = { erkannt: {}, positionen: [], rohtext: voll };
    const setze = (k, v) => { if (v !== '' && v !== null && v !== undefined && r[k] === undefined) { r[k] = v; r.erkannt[k] = true; } };
    // Wert rechts neben einer Beschriftung in derselben Zeile
    const nebenLabel = (re, wertRe) => {
      for (const z of alle) {
        for (let i = 0; i < z.zellen.length; i++) {
          const c = z.zellen[i];
          const m = re.exec(c.s);
          if (!m) continue;
          const rest = c.s.slice(m.index + m[0].length).replace(/^[\s:.-]+/, '');
          const kand = [rest].concat(z.zellen.slice(i + 1).map(x => x.s));
          for (const k of kand) { const w = wertRe.exec(k); if (w) return w; }
        }
      }
      // Wert in einer Nachbarzeile (±3,5 mm) rechts der Beschriftung – z. B. Tabellenzellen mit unterschiedlicher Höhe
      for (let zi = 0; zi < alle.length; zi++) {
        const z = alle[zi];
        for (const c of z.zellen) {
          if (!re.test(c.s) || c.s.replace(re, '').replace(/[\s:.-]/g, '').length > 3) continue;
          const nachbarn = alle.filter(y => y !== z && y.seite === z.seite && Math.abs(y.oben - z.oben) <= 3.5).sort((a, b) => Math.abs(a.oben - z.oben) - Math.abs(b.oben - z.oben));
          for (const y of nachbarn) {
            const rechts = y.zellen.filter(d => d.x > c.x + 5).map(d => d.s).join(' ');
            const w = wertRe.exec(rechts);
            if (w) return w;
          }
        }
      }
      return null;
    };
    let m;
    // Rechnungsnummer
    m = nebenLabel(/Rechnungs\s*-?\s*(?:nummer|nr\.?)|Rechnung\s+Nr\.?|Rg\.?\s*-?\s*Nr\.?|Beleg\s*-?\s*Nr\.?/i, /([A-Za-z]{0,5}[-\s]?\d{2,4}(?:[-\/.]?\d{1,6})?(?:[-\/][A-Za-z0-9]+)?)/);
    if (m) setze('nr', m[1].replace(/\s+/g, ''));
    // Datum, Leistungszeitraum, Fälligkeit, Kunde
    m = nebenLabel(/Rechnungsdatum|Datum der Rechnung/i, new RegExp(DATUM)) || nebenLabel(/^Datum\b/i, new RegExp(DATUM));
    if (m) setze('datum', isoDatum(m[1]));
    m = nebenLabel(/Leistungs\s*zeitraum|Abrechnungszeitraum|Zeitraum/i, new RegExp(DATUM + '\\s*(?:-|–|—|bis)\\s*' + DATUM));
    if (m) { setze('von', isoDatum(m[1])); setze('bis', isoDatum(m[2])); }
    else {
      m = nebenLabel(/Leistungs\s*datum|Liefer\s*datum/i, new RegExp(DATUM));
      if (m) { setze('von', isoDatum(m[1])); setze('bis', isoDatum(m[1])); }
    }
    m = nebenLabel(/Zahlbar bis|Fällig(?:keit)?(?: am| bis)?|Zahlungsziel bis/i, new RegExp(DATUM)) || new RegExp('bis zum\\s+' + DATUM).exec(voll);
    if (m) setze('faellig', isoDatum(m[1]));
    m = /(\d{1,3})\s*Tage(?:n)?\s*(?:nach Rechnungsdatum|netto|ohne Abzug|ab Rechnungsdatum)/i.exec(voll) || /(?:Zahlungsziel|zahlbar innerhalb)[^\d\n]{0,30}(\d{1,3})\s*Tage/i.exec(voll);
    if (m) setze('ziel', Number(m[1]));
    m = nebenLabel(/Kunden\s*-?\s*(?:nummer|nr\.?)/i, /([A-Za-z0-9][A-Za-z0-9\-\/]*)/);
    if (m) setze('kundenNr', m[1]);
    m = /Objekt:\s*(.+)/.exec(voll);
    if (m) setze('objekt', m[1].trim());
    m = /Bezug:\s*Angebot\s+(\S+)/.exec(voll);
    if (m) setze('angebotNr', m[1]);
    if (/§\s*19\s*UStG|Kleinunternehmer/i.test(voll)) setze('ku', true);
    if (/Storno|Stornorechnung|Gutschrift/i.test(texte.slice(0, 40).join(' '))) setze('storno', true);
    // Beträge
    const betragNeben = re => { const w = nebenLabel(re, new RegExp(BETRAG)); return w ? betrag(w[1]) : null; };
    const gesamt = betragNeben(/Gesamtbetrag|Rechnungsbetrag|Endbetrag|Gesamtsumme|Zu zahlen|Zahlbetrag|Bruttobetrag|Summe brutto/i);
    if (gesamt !== null) setze('gesamt', gesamt);
    const netto = betragNeben(/Nettobetrag|Summe netto|Zwischensumme|Netto/i);
    if (netto !== null) setze('netto', netto);
    m = nebenLabel(/(?:zzgl\.?\s*)?(?:USt|MwSt|Umsatzsteuer|Mehrwertsteuer)\.?\s*\d{1,2}(?:[.,]\d)?\s*%/i, new RegExp(BETRAG));
    if (m) setze('ust', betrag(m[1]));
    m = /(?:USt|MwSt|Umsatzsteuer|Mehrwertsteuer)\.?\s*(\d{1,2}(?:[.,]\d)?)\s*%/i.exec(voll);
    if (m && !/§\s*19/.test(voll)) setze('ustSatz', Number(m[1].replace(',', '.')) / 100);
    if (r.gesamt === undefined) {
      m = new RegExp('Gesamtbetrag von\\s+' + BETRAG).exec(voll);
      if (m) setze('gesamt', betrag(m[1]));
    }

    // Empfängeranschrift: linke Spalte im Adressfeld (unterhalb der Absenderzeile)
    const eig = [eigene.name, eigene.strasse].filter(Boolean).map(x => x.toLowerCase());
    const kandAbs = alle.filter(z => z.seite === 0 && z.oben < 110 && z.zellen.some(c => c.x < 100 && /·|\||\s[-–•]\s/.test(c.s) && c.g < 9 && /\d{5}/.test(c.s)));
    const eigName = String(eigene.name || '').toLowerCase();
    // Absenderzeile über dem Anschriftfeld: bevorzugt die Zeile mit eigenem Namen und PLZ, sonst die letzte passende
    const absender = (eigName && kandAbs.filter(z => z.text.toLowerCase().indexOf(eigName) >= 0).pop()) || kandAbs.pop();
    const start = absender ? absender.oben + 0.5 : 38;
    const adr = [];
    for (const z of alle) {
      if (z.seite !== 0 || z.oben <= start || z.oben > Math.min(start + 45, 110)) continue;
      const links = z.zellen.filter(c => c.x < 100);
      if (!links.length) continue;
      const t = links.map(c => c.s).join(' ').trim();
      if (!t || /^(RECHNUNG|Rechnung|Objekt:|Bezug:)/.test(t) || z.g > 14) { if (adr.length) break; continue; }
      if (eig.some(e => t.toLowerCase().indexOf(e) >= 0) && /·|\||\s[-–•]\s/.test(t)) continue;
      if (adr.length && z.oben - adr[adr.length - 1].oben > 9) break;
      adr.push({ t, oben: z.oben });
    }
    const zeilenAdr = adr.map(x => x.t);
    if (zeilenAdr.length) {
      const plzI = zeilenAdr.findIndex(t => /^\d{5}\s+\S/.test(t));
      const ende = plzI >= 0 ? plzI : zeilenAdr.length - 1;
      const a = zeilenAdr.slice(0, ende + 1);
      if (plzI >= 0) { const pm = /^(\d{5})\s+(.+)$/.exec(a[a.length - 1]); setze('plz', pm[1]); setze('ort', pm[2]); }
      if (a.length >= 3 || (a.length === 2 && plzI < 0)) setze('strasse', a[a.length - (plzI >= 0 ? 2 : 1)]);
      setze('name', a[0]);
      const mitte = a.slice(1, plzI >= 0 ? a.length - 2 : a.length - 1);
      if (mitte.length) setze('zusatz', mitte.join(', '));
    }

    // Positionen: zwischen Tabellenkopf und Summenzeile
    const kopfI = alle.findIndex(z => /\bPos\.?\b/i.test(z.text) && /Beschreibung|Leistung|Bezeichnung|Artikel|Text/i.test(z.text));
    const spalten = kopfI >= 0 ? positionenSpalten(alle, kopfI) : null;
    if (spalten && spalten.length) r.positionen = spalten;
    else if (kopfI >= 0) {
      const posRe = new RegExp('^(\\d{1,3})\\s+(.+?)\\s+(-?[\\d.,]*\\d)\\s+(\\S+(?:\\s?\\(e\\))?)\\s+' + BETRAG + '\\s*€?\\s+' + BETRAG + '\\s*€?$');
      const posRe2 = new RegExp('^(\\d{1,3})\\s+(.+?)\\s+' + BETRAG + '\\s*€?$');   // Pos., Text, Betrag
      let zuletzt = null, nachKopf = false;
      for (let i = kopfI + 1; i < alle.length; i++) {
        const z = alle[i];
        const t = z.text.replace(/\s{2,}/g, ' ').trim();
        if (/Gesamtbetrag|Nettobetrag|Zwischensumme|Summe|Rechnungsbetrag|Übertrag/i.test(t)) {
          if (/Übertrag/i.test(t)) continue;
          // mehrseitig: nach der Summe nur weiterlesen, wenn auf der nächsten Seite erneut ein Tabellenkopf folgt
          break;
        }
        if (/\bPos\.?\b/i.test(t) && /Beschreibung|Leistung|Bezeichnung/i.test(t)) { nachKopf = true; continue; }   // Kopf wiederholt (Folgeseite)
        if (/^Seite \d+ von \d+/.test(t) || z.oben > 271 || /IBAN|BIC|Steuernr|Inhaber:/.test(t)) continue;                              // Fußzeile
        let p = posRe.exec(t);
        if (p) {
          r.positionen.push({ text: p[2].trim(), menge: menge(p[3]), einheit: p[4], preis: betrag(p[5]), betrag: betrag(p[6]) });
          zuletzt = z; nachKopf = false; continue;
        }
        p = posRe2.exec(t);
        if (p) { r.positionen.push({ text: p[2].trim(), menge: 1, einheit: 'Psch.', preis: betrag(p[3]), betrag: betrag(p[3]) }); zuletzt = z; nachKopf = false; continue; }
        const letzte = r.positionen[r.positionen.length - 1];
        const nah = zuletzt && ((z.seite === zuletzt.seite && z.oben - zuletzt.oben < 8) || (z.seite !== zuletzt.seite && nachKopf));
        if (letzte && nah && !/\d+[.,]\d{2}\s*€/.test(t)) { letzte.text += ' ' + t; zuletzt = z; nachKopf = false; }
      }
    }
    if (r.positionen.length) r.erkannt.positionen = true;
    return r;
  }

  // Positionstabelle über die Spalten des Tabellenkopfs lesen (unabhängig vom Layout):
  // Kopfzeilen (auch umbrochen, z. B. „Einhei“/„t“) zusammenführen, Spalten bestimmen, jede Zeile mit Betrag
  // ist eine Position; Textzeilen ohne Betrag gehören zur vertikal nächstgelegenen Position (umbrochene Beschreibung).
  function positionenSpalten(alle, kopfI) {
    const k0 = alle[kopfI];
    const kopfZeilen = alle.filter(z => z.seite === k0.seite && Math.abs(z.oben - k0.oben) <= 3.5);
    const frag = [];
    for (const z of kopfZeilen.sort((a, b) => a.oben - b.oben)) for (const c of z.zellen) {
      // Zelle „Pos. Beschreibung“ in zwei Spalten teilen
      const m = /^(Pos\.?|Nr\.?)\s+(.+)$/i.exec(c.s);
      if (m) { frag.push({ x: c.x, s: m[1] }); frag.push({ x: c.x + Math.max(4, m[1].length * 1.8), s: m[2] }); } else frag.push({ x: c.x, s: c.s });
    }
    const spalten = [];
    for (const f of frag.sort((a, b) => a.x - b.x)) {
      const sp = spalten.find(x => Math.abs(x.x - f.x) < 2.5);
      if (sp) sp.s += f.s; else spalten.push({ x: f.x, s: f.s });
    }
    const art = s => /^(Pos|Nr)/i.test(s) ? 'pos' : /Beschreib|Leistung|Bezeichn|Artikel|Text/i.test(s) ? 'text' : /Menge|Anz/i.test(s) ? 'menge'
      : /Einh/i.test(s) ? 'einheit' : /Einzel|E-?Preis|^Preis|Satz/i.test(s) ? 'preis' : /Gesamt|Betrag|Summe/i.test(s) ? 'betrag' : null;
    for (const sp of spalten) sp.art = art(sp.s);
    const hat = a => spalten.some(x => x.art === a);
    if (!hat('text') || !hat('betrag')) return null;
    const grenzeX = spalten.map(x => x.x);
    const spalteVon = x => { let i = 0; for (let j = 0; j < grenzeX.length; j++) if (x >= grenzeX[j] - 3) i = j; return spalten[i]; };
    const kopfEnde = Math.max(...kopfZeilen.map(z => z.oben));
    const ENDE = /Gesamtbetrag|Nettobetrag|Zwischensumme|Rechnungsbetrag|Endbetrag|Zu zahlen|^Summe|\bSumme\b(?!n)/i;
    // Summenzeile (deren Betrag in einer Tabellenzelle leicht versetzt stehen kann) ist das Ende der Tabelle
    const endeZ = alle.slice(kopfI + 1).find(z => ENDE.test(z.text) && !/Übertrag/i.test(z.text));
    const zeilen = [];
    for (let i = kopfI + 1; i < alle.length; i++) {
      const z = alle[i];
      if (z.seite === k0.seite && z.oben <= kopfEnde) continue;
      if (endeZ && z.seite === endeZ.seite && z.oben >= endeZ.oben - 3.5) break;
      const t = z.text.replace(/\s{2,}/g, ' ').trim();
      if (ENDE.test(t)) {
        if (/Übertrag/i.test(t)) continue;
        break;
      }
      if (/\bPos\.?\b/i.test(t) && /Beschreibung|Leistung|Bezeichnung/i.test(t)) continue;   // Kopf auf Folgeseite
      if (/^Seite \d+ von \d+/.test(t) || z.oben > 271 || /IBAN|BIC|Steuernr|Inhaber:/.test(t)) continue;
      const w = {};
      for (const c of z.zellen) { const sp = spalteVon(c.x); w[sp.art || 'x'] = ((w[sp.art || 'x'] || '') + ' ' + c.s).trim(); }
      zeilen.push({ z, w });
    }
    const BET = new RegExp('^' + BETRAG + '\\s*(?:€|EUR)?$');
    const anker = zeilen.filter(x => x.w.betrag && BET.test(x.w.betrag.replace(/\s*(€|EUR)\s*$/, '').trim() ));
    if (!anker.length) return null;
    const pos = anker.map(a => ({ a, teile: [] }));
    const yWert = x => x.z.seite * 1000 + x.z.oben;
    for (const x of zeilen) {
      const text = [x.w.pos && !/^\d{1,3}$/.test(x.w.pos) ? x.w.pos : '', x.w.text || ''].join(' ').trim();
      if (!text) continue;
      let best = null, d = 1e9;
      for (const p of pos) { const dd = Math.abs(yWert(p.a) - yWert(x)); if (dd < d) { d = dd; best = p; } }
      if (best && d <= 12) best.teile.push({ y: yWert(x), text });
    }
    return pos.map(p => {
      const w = p.a.w;
      const bet = betrag(w.betrag);
      const preis = w.preis ? betrag(w.preis) : null;
      // Menge und Einheit können in einer Spalte stehen („2 Einsatz“)
      let einh = (w.einheit || '').trim();
      const me = /^(-?[\d.,]+)\s*(.*)$/.exec((w.menge || '').trim());
      if (me && !einh && me[2]) einh = me[2].trim();
      let mg = me ? menge(me[1]) : null;
      if ((mg === null || isNaN(mg)) && preis) mg = Math.round(bet / preis * 1000) / 1000;
      const text = p.teile.sort((a, b) => a.y - b.y).map(t => t.text).join(' ').replace(/\s+/g, ' ').trim();
      return { text, menge: mg === null || isNaN(mg) ? 1 : mg, einheit: einh || 'Psch.', preis: preis === null ? bet : preis, betrag: bet };
    });
  }

  // Seitenbilder aus einer PDF ohne Text (eingescannte Dokumente): je Seite das größte Bild.
  // Unterstützt JPEG (DCTDecode) und unkomprimierte/Flate-Bilder mit 8 Bit Grau/RGB.
  function bilder(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const obj = objekteLesen(u8);
    let kat = null;
    for (const [, e] of obj) if (e.v && e.v.Type === '/Catalog') kat = e.v;
    const seiten = [];
    const besuche = (knoten, erbe, tiefe) => {
      const k = aufl(obj, knoten);
      if (!k || tiefe > 30) return;
      const e = { Resources: k.Resources || erbe.Resources };
      if (k.Type === '/Page' || (!k.Kids && k.Contents)) seiten.push(Object.assign({}, k, e));
      else for (const kid of (aufl(obj, k.Kids) || [])) besuche(kid, e, tiefe + 1);
    };
    if (kat) besuche(kat.Pages, {}, 0);
    const out = [];
    for (const sd of seiten) {
      const res = aufl(obj, sd.Resources) || {};
      const xo = aufl(obj, res.XObject) || {};
      let best = null;
      for (const k of Object.keys(xo)) {
        const ref = xo[k];
        const e = ref && ref.ref !== undefined ? obj.get(ref.ref) : null;
        if (!e || !e.roh || !e.v || e.v.Subtype !== '/Image') continue;
        const w = Number(aufl(obj, e.v.Width)), h = Number(aufl(obj, e.v.Height));
        if (!best || w * h > best.breite * best.hoehe) best = { breite: w, hoehe: h, e };
      }
      if (!best) { out.push(null); continue; }
      const d = best.e.v;
      let f = aufl(obj, d.Filter); if (!Array.isArray(f)) f = f ? [f] : [];
      const cs = aufl(obj, d.ColorSpace);
      const bpc = Number(aufl(obj, d.BitsPerComponent) || 8);
      if (f.length === 1 && (f[0] === '/DCTDecode' || f[0] === '/DCT')) { out.push({ breite: best.breite, hoehe: best.hoehe, jpeg: best.e.roh }); continue; }
      if (bpc === 8 && (cs === '/DeviceRGB' || cs === '/DeviceGray') && f.every(x => x === '/FlateDecode' || x === '/Fl')) {
        let px = best.e.roh; try { for (let i = 0; i < f.length; i++) px = inflate(px); } catch (x) { out.push(null); continue; }
        out.push({ breite: best.breite, hoehe: best.hoehe, kanaele: cs === '/DeviceRGB' ? 3 : 1, pixel: px }); continue;
      }
      out.push(null);
    }
    return out;
  }

  const api = { inflate, lesen, zeilen, analysieren, isoDatum, betrag, bilder };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PDFText = api;
})(typeof self !== 'undefined' ? self : this);
