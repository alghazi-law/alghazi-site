// Booking page shell: the mobile menu (the language switch and the steps are handled by lang.js and app.js).
(function () {
  'use strict';
  var menuBtn = document.getElementById('menuBtn');
  var nav = document.getElementById('nav');
  if (!menuBtn || !nav) return;
  menuBtn.addEventListener('click', function () {
    var open = nav.classList.toggle('is-open');
    menuBtn.setAttribute('aria-expanded', String(open));
  });
  nav.addEventListener('click', function (e) {
    if (e.target.closest('a')) { nav.classList.remove('is-open'); menuBtn.setAttribute('aria-expanded', 'false'); }
  });
})();
