// Kontinuierliche Ecken (Squircle, „continuous corners“) für das Web.
// CSS border-radius erzeugt Viertelkreise: die Krümmung springt am Übergang zur Geraden von 0 auf 1/r (nur G1-stetig).
// Apple verwendet bei „continuous“ einen weichen Übergang. Nachgebildet wird das hier mit dem bekannten Verfahren
// der Figma-„Corner smoothing“-Kurve: Je Ecke ein verkürzter Kreisbogen, an den beidseitig kubische Bézierkurven
// anschließen, deren Krümmung von 0 (Gerade) sanft auf die des Bogens ansteigt. Glättung 0,6 entspricht der
// iOS-Anmutung. Das ist eine Annäherung an Apples (nicht veröffentlichte) Kurve, keine exakte Kopie.
import { html, useState, useEffect, useRef } from './kern.js';

const rad = g => g * Math.PI / 180;
function eckParameter(r, glaettung, budget) {
  // Ecke darf nicht mehr Platz beanspruchen als die halbe kürzere Seite (budget)
  r = Math.min(r, budget);
  let p = (1 + glaettung) * r;
  if (p > budget) { glaettung = Math.max(0, Math.min(glaettung, budget / r - 1)); p = Math.min(p, budget); }
  const bogenWinkel = 90 * (1 - glaettung);
  const bogen = Math.sin(rad(bogenWinkel / 2)) * r * Math.SQRT2;
  const alpha = (90 - bogenWinkel) / 2;
  const p3p4 = r * Math.tan(rad(alpha / 2));
  const beta = 45 * glaettung;
  const c = p3p4 * Math.cos(rad(beta));
  const d = c * Math.tan(rad(beta));
  const b = (p - bogen - c - d) / 3;
  const a = 2 * b;
  return { a, b, c, d, p, bogen, r };
}
const z = n => Math.round(n * 1000) / 1000;
export function squirclePfad(w, h, radius, glaettung = 0.6) {
  if (!(w > 0 && h > 0)) return '';
  const e = eckParameter(radius, glaettung, Math.min(w, h) / 2);
  const { a, b, c, d, p, bogen, r } = e;
  return [
    `M ${z(p)} 0`,
    `L ${z(w - p)} 0`,
    `c ${z(a)} 0 ${z(a + b)} 0 ${z(a + b + c)} ${z(d)}`,
    `a ${z(r)} ${z(r)} 0 0 1 ${z(bogen)} ${z(bogen)}`,
    `c ${z(d)} ${z(c)} ${z(d)} ${z(b + c)} ${z(d)} ${z(a + b + c)}`,
    `L ${z(w)} ${z(h - p)}`,
    `c 0 ${z(a)} 0 ${z(a + b)} ${z(-d)} ${z(a + b + c)}`,
    `a ${z(r)} ${z(r)} 0 0 1 ${z(-bogen)} ${z(bogen)}`,
    `c ${z(-c)} ${z(d)} ${z(-(b + c))} ${z(d)} ${z(-(a + b + c))} ${z(d)}`,
    `L ${z(p)} ${z(h)}`,
    `c ${z(-a)} 0 ${z(-(a + b))} 0 ${z(-(a + b + c))} ${z(-d)}`,
    `a ${z(r)} ${z(r)} 0 0 1 ${z(-bogen)} ${z(-bogen)}`,
    `c ${z(-d)} ${z(-c)} ${z(-d)} ${z(-(b + c))} ${z(-d)} ${z(-(a + b + c))}`,
    `L 0 ${z(p)}`,
    `c 0 ${z(-a)} 0 ${z(-(a + b))} ${z(d)} ${z(-(a + b + c))}`,
    `a ${z(r)} ${z(r)} 0 0 1 ${z(bogen)} ${z(-bogen)}`,
    `c ${z(c)} ${z(-d)} ${z(b + c)} ${z(-d)} ${z(a + b + c)} ${z(-d)}`,
    'Z',
  ].join(' ');
}

// Fläche mit kontinuierlichen Ecken als SVG hinter dem Inhalt; passt sich der Größe des Elternelements an.
// Um 0,5 px eingerückt, damit ein 1-px-Rand (stroke) vollständig sichtbar ist. Farbe/Rand kommen aus CSS (fill/stroke über die Klasse), damit Hell/Dunkel unverändert funktionieren.
// clip: schneidet zusätzlich das Elternelement auf dieselbe Form zu (clip-path) – für die Glasfläche, deren
// Hintergrundunschärfe (backdrop-filter) sonst rechteckig wäre.
export function SquircleFlaeche({ radius, glaettung = 0.6, cls = '', clip = false }) {
  const ref = useRef(); const [g, setG] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current && ref.current.parentElement; if (!el) return;
    const messen = () => setG(alt => (alt.w === el.offsetWidth && alt.h === el.offsetHeight) ? alt : { w: el.offsetWidth, h: el.offsetHeight });
    messen();
    if (typeof ResizeObserver === 'undefined') { addEventListener('resize', messen); return () => removeEventListener('resize', messen); }
    const ro = new ResizeObserver(messen); ro.observe(el); return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const el = clip && ref.current && ref.current.parentElement; if (!el || !(g.w > 0)) return;
    el.style.clipPath = el.style.webkitClipPath = `path('${squirclePfad(g.w, g.h, radius, glaettung)}')`;
  }, [clip, g.w, g.h, radius, glaettung]);
  return html`<svg ref=${ref} class=${'squircle ' + cls} aria-hidden="true" focusable="false" width=${g.w} height=${g.h} viewBox=${`0 0 ${g.w || 1} ${g.h || 1}`}>
    ${g.w > 0 && html`<path transform="translate(0.5 0.5)" d=${squirclePfad(g.w - 1, g.h - 1, radius, glaettung)} />`}</svg>`;
}
