// Theme choice: auto (follows the phone) / light / dark. Classic script, loaded in <head> before the
// stylesheet so the first paint already has the right colours. Saved per device; sign-out does not clear it.
(function () {
  var KEY = 'theme';
  var COLOUR = { light: '#F2F2F7', dark: '#000000' };
  function saved() {
    try { var v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'auto'; } catch (e) { return 'auto'; }
  }
  function apply(value) {
    var v = value === 'light' || value === 'dark' ? value : 'auto';
    var root = document.documentElement;
    if (v === 'auto') delete root.dataset.theme; else root.dataset.theme = v;
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) {
      var m = metas[i];
      if (m.dataset.autoMedia === undefined) { m.dataset.autoMedia = m.getAttribute('media') || ''; m.dataset.autoContent = m.getAttribute('content') || ''; }
      if (v === 'auto') {
        m.setAttribute('content', m.dataset.autoContent);
        if (m.dataset.autoMedia) m.setAttribute('media', m.dataset.autoMedia);
      } else {
        m.setAttribute('content', COLOUR[v]);
        m.removeAttribute('media');
      }
    }
  }
  window.applyTheme = function (value) {
    var v = value === 'light' || value === 'dark' ? value : 'auto';
    try { localStorage.setItem(KEY, v); } catch (e) { /* private mode: still applies for this visit */ }
    apply(v);
  };
  window.currentTheme = saved;
  apply(saved());
})();
