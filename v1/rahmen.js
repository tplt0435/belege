/* App-Rahmen: Home-Bildschirm-Modus und Bildschirmtastatur erkennen, Messwerte für „Anzeige prüfen“.
   Die Höhe des Rahmens wird NICHT per Skript gesetzt. Der Rahmen ist immer genau der Bereich, den iOS tatsächlich
   darstellt (position: fixed; inset: 0, siehe app.css). Eine frühere Version setzte ihn in der Home-Bildschirm-App
   auf die Bildschirmhöhe (screen.height). Weil iOS dort im Hochformat aber nur bis „Fensterhöhe“ zeichnet
   (iPhone 15: 793 von 852 pt), lag die Navigationsleiste dann teilweise im nicht gezeichneten Bereich, und die
   fixierte Aktionsleiste rechnete mit der anderen Höhe. Seitdem gibt es nur noch eine Höhenquelle. */
(function () {
  'use strict';
  const html = document.documentElement;
  const istStandalone = () => (window.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches)) || navigator.standalone === true;
  const eingabeAktiv = () => { const a = document.activeElement; return !!(a && (/^(TEXTAREA)$/.test(a.tagName) || (a.tagName === 'INPUT' && !/^(checkbox|radio|file|button|submit|range|color)$/.test(a.type)) || a.isContentEditable)); };
  const zustand = { standalone: false, tastatur: false, groesste: 0 };

  // Größte bisher gemessene Fensterhöhe (je Fensterbreite, d. h. je Ausrichtung) = Höhe ohne Tastatur.
  // Die Breite ändert sich beim Drehen, nicht beim Öffnen der Tastatur.
  let ausrichtung = 0;
  function messen() {
    zustand.standalone = istStandalone();
    html.classList.toggle('standalone', zustand.standalone);
    if (window.innerWidth !== ausrichtung) { ausrichtung = window.innerWidth; zustand.groesste = 0; }
    const vv = window.visualViewport;
    const sichtbar = vv ? vv.height : window.innerHeight;
    if (!eingabeAktiv()) zustand.groesste = Math.max(window.innerHeight, sichtbar);
    // Tastatur offen: ein Eingabefeld hat den Fokus und der sichtbare Bereich ist deutlich kleiner als ohne Tastatur
    // (iOS verkleinert den sichtbaren Bereich, Android oft das ganze Fenster)
    const offen = eingabeAktiv() && zustand.groesste > 0 && sichtbar < zustand.groesste - 120;
    if (offen !== zustand.tastatur) { zustand.tastatur = offen; html.classList.toggle('tastatur', offen); }
  }
  let t = 0;
  const spaeter = () => { clearTimeout(t); t = setTimeout(messen, 60); };
  window.addEventListener('resize', spaeter);
  window.addEventListener('orientationchange', () => setTimeout(messen, 300));
  window.addEventListener('pageshow', spaeter);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) spaeter(); });
  document.addEventListener('focusin', () => setTimeout(messen, 350));
  document.addEventListener('focusout', () => setTimeout(messen, 120));
  if (window.visualViewport) visualViewport.addEventListener('resize', spaeter);
  messen();

  // Messwerte für die Diagnose-Seite
  function diagnose() {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right)';
    document.body.appendChild(probe);
    const cs = getComputedStyle(probe);
    const sa = { oben: parseFloat(cs.paddingTop) || 0, unten: parseFloat(cs.paddingBottom) || 0, links: parseFloat(cs.paddingLeft) || 0, rechts: parseFloat(cs.paddingRight) || 0 };
    probe.remove();
    const hoehe = einheit => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:0;top:0;width:1px;visibility:hidden;height:100' + einheit; document.body.appendChild(d); const h = Math.round(d.getBoundingClientRect().height); d.remove(); return h; };
    const r = el => { const e = document.querySelector(el); if (!e) return null; const b = e.getBoundingClientRect(); return { oben: Math.round(b.top * 10) / 10, unten: Math.round(b.bottom * 10) / 10, hoehe: Math.round(b.height * 10) / 10 }; };
    return {
      geraet: navigator.userAgent,
      homeBildschirm: istStandalone(),
      bildschirm: (screen.width || 0) + ' × ' + (screen.height || 0),
      fenster: window.innerWidth + ' × ' + window.innerHeight,
      sichtbar: window.visualViewport ? Math.round(visualViewport.width) + ' × ' + Math.round(visualViewport.height) + ' (Versatz ' + Math.round(visualViewport.offsetTop) + ')' : '–',
      dokument: html.clientWidth + ' × ' + html.clientHeight,
      sicherheitszone: sa,
      pixelverhaeltnis: window.devicePixelRatio,
      rahmen: r('body'), navigation: r('#tabs'),
      einheiten: '100vh ' + hoehe('vh') + ' · 100dvh ' + hoehe('dvh') + ' · 100svh ' + hoehe('svh'),
      aktionsleiste: r('#leiste'),
      tastatur: zustand.tastatur,
      vollbild: window.innerHeight >= (screen.height || 0) - 1 ? 'ja' : 'nein – iOS zeigt die App ' + ((screen.height || 0) - window.innerHeight) + ' px kürzer als den Bildschirm (iOS-Fehler); alle Bedienelemente liegen trotzdem im sichtbaren Bereich'
    };
  }
  window.Rahmen = { messen, diagnose, zustand };
  // Sicherheitsnetz: Falls die App beim Start hängen bleibt, den Startbildschirm spätestens nach 12 s entfernen,
  // damit eine Fehlermeldung sichtbar wird (im Normalfall entfernt app.js ihn nach etwa 1 s)
  setTimeout(() => { const s = document.getElementById('start'); if (s) s.remove(); }, 12000);
})();
