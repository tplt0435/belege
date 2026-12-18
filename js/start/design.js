/* Design (hell/dunkel) vor dem ersten Zeichnen setzen – verhindert ein Aufblitzen im falschen Modus */
(function () {
  var t = 'system';
  try { t = localStorage.getItem('derletal-design') || 'system'; } catch (e) { /* privat */ }
  var dunkel = t === 'dunkel' || (t === 'system' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dunkel ? 'dark' : 'light');
  var m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute('content', dunkel ? '#0D1015' : '#F6F7F9');
})();
