/* Nur Testkanal: Messwerte für die Prüfung auf dem echten iPhone (antippen = aus-/einklappen) */
(function () {
  var box = document.createElement('div');
  box.style.cssText = 'position:fixed;z-index:99;left:50%;top:40%;transform:translateX(-50%);background:rgba(255,140,0,.94);color:#000;'
    + 'font:12px/1.35 -apple-system,system-ui,sans-serif;padding:8px 10px;border-radius:10px;max-width:92vw;white-space:pre;pointer-events:auto';
  var probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
  var klein = false;
  box.onclick = function () { klein = !klein; zeigen(); };
  function r(s) { var e = document.querySelector(s); if (!e) return '–'; var b = e.getBoundingClientRect(); return b.height ? Math.round(b.top) + '–' + Math.round(b.bottom) : 'aus'; }
  function nav() {
    var t = document.querySelector('.tabbar'); if (!t || !t.getBoundingClientRect().height) return 'Navigationsinhalt: –';
    var u = t.getBoundingClientRect().bottom - parseFloat(getComputedStyle(t).paddingBottom), m = 0;
    t.querySelectorAll('a, button').forEach(function (e) { m = Math.max(m, e.getBoundingClientRect().bottom); });
    return 'Symbole/Beschriftungen bis: ' + Math.round(m) + ' · Safe-Area ab: ' + Math.round(u);
  }
  function zeigen() {
    if (!document.body.contains(probe)) document.body.appendChild(probe);
    var cs = getComputedStyle(probe), vv = window.visualViewport;
    var inst = document.documentElement.classList.contains('standalone');
    box.textContent = klein ? 'TEST ▸' : 'TEST – Messwerte (antippen)\n'
      + 'App installiert: ' + (inst ? 'ja' : 'nein') + '\n'
      + 'Bildschirm: ' + screen.height + ' · Fenster: ' + innerHeight + ' · sichtbar: ' + (vv ? Math.round(vv.height) : '–') + '\n'
      + 'Safe-Area oben/unten: ' + cs.paddingTop + ' / ' + cs.paddingBottom + '\n'
      + 'Wurzel: ' + Math.round(document.documentElement.getBoundingClientRect().height) + ' · Rahmen: ' + r('.shell') + '\n'
      + 'Aktionsleiste: ' + r('.aktionsleiste.nur-mobil') + '\n'
      + 'Navigation: ' + r('.tabbar') + '\n'
      + nav() + '\n'
      + '(Werte im App-Fenster; es beginnt unter der Statusleiste,\n rechnerisch bei Bildschirm-y ' + (screen.height - innerHeight) + ')';
  }
  function start() { document.body.appendChild(box); zeigen(); setInterval(zeigen, 1000); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
