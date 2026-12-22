// Flüssige Glasblase („Schwappen“): Vorder- und Hinterkante der Blase sind zwei eigene Federn. Die Vorderkante eilt voraus,
// die Hinterkante zieht träge nach – die Blase wird lang und flach, holt sich am Ziel wieder ein, staucht kurz und kommt
// zur Ruhe. Die Bahn wird vorab berechnet und als Web Animation abgespielt (läuft weiter, während die neue Seite zeichnet).
// Unterbrechbar: Wird mittendrin neu getippt, geht es mit der aktuellen Lage UND Geschwindigkeit weiter (kein Ruck).
const BILD = 1000 / 60, FEIN = 6;
const VORN = { antwort: .36, daempfung: .72 }, HINTEN = { antwort: .62, daempfung: .74 }, HOEHE = { antwort: .42, daempfung: .36 };
const laeuft = new WeakMap();
export const ruhig = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function feder(x, v, ziel, { antwort, daempfung }, dt) {
  const w = 2 * Math.PI / antwort; v += (-w * w * (x - ziel) - 2 * daempfung * w * v) * dt; return [x + v * dt, v];
}
// Zustände je Bild (1/60 s): a/b = Kanten, h = Höhenfaktor, tempo = Geschwindigkeit der Mitte (px/s)
export function berechne(start, ziel) {
  const vorwaerts = ziel.a + ziel.b >= start.a + start.b, dt = BILD / 1000 / FEIN, laenge = ziel.b - ziel.a;
  const fa = vorwaerts ? HINTEN : VORN, fb = vorwaerts ? VORN : HINTEN;
  let { a, b, va = 0, vb = 0, h = 1, vh = 0 } = start; vh += 3.4;   // kleiner Auftrieb: die Blase hebt sich beim Antippen an
  const zeile = () => {
    const dehnung = Math.max(-.35, Math.min(1.2, (b - a) / laenge - 1));
    return { a, b, va, vb, h, vh, hoehe: Math.max(.72, Math.min(1.24, h * (1 - .2 * dehnung))), tempo: Math.abs(va + vb) / 2 };
  };
  const aus = [zeile()];
  for (let i = 0; i < 84; i++) {
    for (let j = 0; j < FEIN; j++) { [a, va] = feder(a, va, ziel.a, fa, dt); [b, vb] = feder(b, vb, ziel.b, fb, dt); [h, vh] = feder(h, vh, 1, HOEHE, dt); }
    if (b - a < laenge * .72) { const m = (a + b) / 2; a = m - laenge * .36; b = m + laenge * .36; }
    aus.push(zeile());
    if (Math.abs(a - ziel.a) < .25 && Math.abs(b - ziel.b) < .25 && Math.abs(h - 1) < .004 && Math.abs(va) + Math.abs(vb) < 6 && Math.abs(vh) < .08) break;
  }
  aus.push({ ...ziel, va: 0, vb: 0, h: 1, vh: 0, hoehe: 1, tempo: 0 });
  return aus;
}
// anker: Element, an dem die laufende Bewegung hängt; spuren: [Element, Zustand → Keyframe][]
export function schwappe(anker, von, nach, spuren) {
  const alt = laeuft.get(anker); let start = von;
  if (alt) {
    const i = Math.min(alt.bahn.length - 1, Math.max(0, Math.round((performance.now() - alt.t0) / BILD)));
    if (i < alt.bahn.length - 1) start = alt.bahn[i];
    alt.anims.forEach(x => x.cancel()); laeuft.delete(anker);
  }
  if (Math.abs(start.a - nach.a) < .5 && Math.abs(start.b - nach.b) < .5) return;
  if (ruhig() || typeof anker.animate !== 'function') { spuren[0][0].animate && spuren[0][0].animate([{ opacity: .4 }, { opacity: 1 }], { duration: 160, easing: 'linear' }); return; }
  const bahn = berechne(start, nach), dauer = (bahn.length - 1) * BILD;
  const lauf = { bahn, t0: performance.now(), anims: spuren.map(([el, f]) => el.animate(bahn.map(f), { duration: dauer, easing: 'linear' })) };
  laeuft.set(anker, lauf);
  lauf.anims[0].finished.then(() => { if (laeuft.get(anker) === lauf) laeuft.delete(anker); }, () => {});
}
export function stoppe(anker) { const l = laeuft.get(anker); if (l) { l.anims.forEach(x => x.cancel()); laeuft.delete(anker); } }

// Einfache Kapsel (Segment, Filter, Reiter, Seitenleiste): liegt unter dem gewählten Element und schwappt beim Wechsel hinüber.
// setzen(bewegt): bewegt = true nur bei echtem Wechsel, sonst (Größenänderung) wird still nachgeführt.
export function kapselSetzer(behaelter, kapsel, auswahl, achse = 'x') {
  const x = achse === 'x'; let lage = null;
  return bewegt => {
    const el = behaelter.querySelector(auswahl), l = el && (x ? el.offsetWidth : el.offsetHeight);
    if (!l) { behaelter.classList.remove('mit-anzeiger'); lage = null; return; }
    const a = x ? el.offsetLeft : el.offsetTop, neu = { a, b: a + l }, alt = lage; lage = neu;
    if (alt && alt.a === neu.a && alt.b === neu.b) return;
    kapsel.style[x ? 'width' : 'height'] = l + 'px'; kapsel.style.transform = `translate${x ? 'X' : 'Y'}(${a}px)`;
    behaelter.classList.add('mit-anzeiger');
    if (!bewegt || !alt) { stoppe(kapsel); return; }
    schwappe(kapsel, alt, neu, [[kapsel, s => ({ transform: x ? `translateX(${s.a.toFixed(2)}px) scaleY(${Math.min(1.04, s.hoehe).toFixed(4)})` : `translateY(${s.a.toFixed(2)}px) scaleX(${Math.min(1.01, 1 - (1 - s.hoehe) * .25).toFixed(4)})`, [x ? 'width' : 'height']: (s.b - s.a).toFixed(2) + 'px' })]]);
  };
}
