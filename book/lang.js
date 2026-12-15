// Arabic / English switch.
// Arabic is the reference language: the Arabic text lives in the HTML itself.
// An element carries its English text in data-en (innerHTML), and attributes in
// data-en-placeholder / data-en-aria-label / data-en-alt / data-en-title.
// Texts built by app.js use window.L(arabic, english).
(function () {
  'use strict';

  var STORAGE_KEY = 'lang';
  var ATTRS = ['placeholder', 'aria-label', 'alt', 'title'];
  var listeners = [];
  var lang = 'ar';

  try {
    var saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'ar') lang = saved;
  } catch (e) { /* storage blocked: stay Arabic */ }

  function apply() {
    var root = document.documentElement;
    root.lang = lang;
    root.dir = lang === 'en' ? 'ltr' : 'rtl';

    // The Arabic original is kept in a data-ar attribute (not a JS property), so
    // copies made with cloneNode (extra reminder rows) keep it too.
    document.querySelectorAll('[data-en]').forEach(function (el) {
      var isTitle = el.tagName === 'TITLE';
      if (!el.hasAttribute('data-ar')) el.setAttribute('data-ar', isTitle ? el.textContent : el.innerHTML);
      var value = lang === 'en' ? el.getAttribute('data-en') : el.getAttribute('data-ar');
      if (isTitle) el.textContent = value; else el.innerHTML = value;
    });

    ATTRS.forEach(function (attr) {
      document.querySelectorAll('[data-en-' + attr + ']').forEach(function (el) {
        var key = 'data-ar-' + attr;
        if (!el.hasAttribute(key)) el.setAttribute(key, el.getAttribute(attr) || '');
        el.setAttribute(attr, lang === 'en' ? el.getAttribute('data-en-' + attr) : el.getAttribute(key));
      });
    });

    var toggle = document.getElementById('langToggle');
    if (toggle) {
      // The two options (العربية | English) are fixed in the HTML; the CSS fills the active one.
      toggle.setAttribute('aria-label', lang === 'en' ? 'التبديل إلى العربية' : 'Switch to English');
    }

    listeners.forEach(function (fn) { try { fn(lang); } catch (e) { /* keep going */ } });
  }

  // The page fades out for a moment while the language changes, then fades back in.
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function set(next) {
    if (next !== 'ar' && next !== 'en') return;
    var root = document.documentElement;
    function change() {
      lang = next;
      try { localStorage.setItem(STORAGE_KEY, lang); } catch (e) {}
      apply();
      root.classList.remove('lang-fade');
    }
    if (reduceMotion || next === lang) { change(); return; }
    root.classList.add('lang-fade');
    setTimeout(change, 170);
  }

  window.I18N = {
    get: function () { return lang; },
    set: set,
    onChange: function (fn) { listeners.push(fn); }
  };
  window.L = function (ar, en) { return lang === 'en' ? en : ar; };

  var toggleBtn = document.getElementById('langToggle');
  if (toggleBtn) toggleBtn.addEventListener('click', function () { set(lang === 'en' ? 'ar' : 'en'); });

  apply();
})();
