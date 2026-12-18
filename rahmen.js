/* App-Rahmen an die tatsächliche Bildschirmhöhe anpassen (iOS-Home-Bildschirm-App).
   Hintergrund: Der gesamte App-Rahmen (Kopf, Inhalt, Navigationsleiste) ist mit position: fixed; inset: 0 am
   Bildschirm befestigt. Einige iOS-Versionen (bekannt aus iOS 26, Web-Apps vom Home-Bildschirm) melden für
   diesen Bereich eine zu geringe Höhe – der Rahmen endet dann oberhalb der Bildschirmunterkante und darunter
   bleibt ein leerer Streifen sichtbar. Eine Home-Bildschirm-App belegt auf dem iPhone aber immer den
   gesamten Bildschirm. Ist die gemeldete Fensterhöhe kleiner als die Bildschirmhöhe, wird der Rahmen deshalb
   ausdrücklich auf die Bildschirmhöhe gesetzt. In Safari (Browser) und auf anderen Geräten ändert sich nichts.
   Die Werte sind unter Mehr → Hilfe → „Anzeige prüfen“ einsehbar. */
(function () {
  'use strict';
  const html = document.documentElement;
  const istStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const eingabeAktiv = () => { const a = document.activeElement; return !!(a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && !/^(checkbox|radio|file|button)$/.test(a.type)); };
  const zustand = { angewendet: false, soll: 0, gemeldet: 0, grund: '' };

  function bildschirmHoehe() {
    const s = window.screen || {};
    const quer = window.matchMedia && matchMedia('(orientation: landscape)').matches;
    const a = s.width || 0, b = s.height || 0;
    return quer ? Math.min(a, b) : Math.max(a, b);
  }

  function messen() {
    zustand.gemeldet = window.innerHeight;
    zustand.soll = 0;
    if (!istStandalone()) { setzen(false, 'kein Home-Bildschirm-Modus'); return; }
    // Bei geöffneter Tastatur nichts verändern (iOS verschiebt dann den sichtbaren Bereich selbst)
    if (eingabeAktiv()) return;
    const h = bildschirmHoehe();
    zustand.soll = h;
    if (h && window.innerHeight > 0 && window.innerHeight < h - 1 && h - window.innerHeight < 160) setzen(true, 'gemeldete Höhe ' + window.innerHeight + ' px < Bildschirm ' + h + ' px');
    else setzen(false, 'gemeldete Höhe entspricht dem Bildschirm');
  }
  function setzen(an, grund) {
    zustand.grund = grund;
    if (an) { html.style.setProperty('--app-h', zustand.soll + 'px'); html.classList.add('hoehe-fix'); }
    else { html.classList.remove('hoehe-fix'); html.style.removeProperty('--app-h'); }
    zustand.angewendet = an;
  }
  let t = 0;
  const spaeter = () => { clearTimeout(t); t = setTimeout(messen, 80); };
  window.addEventListener('resize', spaeter);
  window.addEventListener('orientationchange', () => setTimeout(messen, 300));
  window.addEventListener('pageshow', spaeter);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) spaeter(); });
  document.addEventListener('focusout', () => setTimeout(messen, 350));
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
      korrektur: zustand.angewendet ? 'aktiv: Rahmenhöhe ' + zustand.soll + ' px (' + zustand.grund + ')' : 'nicht nötig (' + (zustand.grund || '–') + ')'
    };
  }
  window.Rahmen = { messen, diagnose, zustand };
  // Sicherheitsnetz: Falls die App beim Start hängen bleibt, den Startbildschirm spätestens nach 12 s entfernen,
  // damit eine Fehlermeldung sichtbar wird (im Normalfall entfernt app.js ihn nach etwa 1 s)
  setTimeout(() => { const s = document.getElementById('start'); if (s) s.remove(); }, 12000);
})();
