/* Design (hell/dunkel, Glas/Deckend) vor dem ersten Zeichnen setzen – verhindert ein Aufblitzen im falschen Modus */
(function () {
  var t = 'system';
  try { t = localStorage.getItem('derletal-design') || 'system'; } catch (e) { /* privat */ }
  var dunkel = t === 'dunkel' || (t === 'system' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dunkel ? 'dark' : 'light');
  // Material „Glas“ (Standard) oder „Deckend“ (alle Glaseffekte aus)
  try { if (localStorage.getItem('derletal-material') === 'deckend') document.documentElement.setAttribute('data-material', 'deckend'); } catch (e) { /* privat */ }
  var m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute('content', dunkel ? '#0D1015' : '#F6F7F9');
  try {
    var inst = navigator.standalone === true || (window.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches));
    if (inst) document.documentElement.classList.add('standalone');
  } catch (e) { /* ältere Browser */ }
})();
