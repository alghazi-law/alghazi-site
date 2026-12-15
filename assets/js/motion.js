// Motion layer: reveal on scroll, pictures that grow while scrolling, pointer light.
// Loaded in <head> so html.m is set before first paint. Does nothing under reduced motion.
(function () {
  'use strict';
  var root = document.documentElement;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  root.classList.add('m');

  function all(sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); }

  function start() {
    // ---- reveal ----
    var targets = [];
    function mark(el, i) { el.setAttribute('data-rv', ''); el.style.setProperty('--i', i); targets.push(el); }
    all('.xl__text, .hub-hero .wrap').forEach(function (box) {
      Array.prototype.forEach.call(box.children, function (el, i) { mark(el, i); });
    });
    all('.promo').forEach(function (el, i) { mark(el, i % 2); });
    all('.hub__row').forEach(function (rowEl) { all('.hub__item', rowEl).forEach(function (el, i) { mark(el, i); }); });
    all('.acc__item').forEach(function (el, i) { mark(el, Math.min(i, 4)); });
    all('.cap, #faq-h').forEach(function (el) { mark(el, 0); });
    all('.col').forEach(function (box) { Array.prototype.forEach.call(box.children, function (el, i) { mark(el, Math.min(i, 3)); }); });
    all('.person, .photo').forEach(function (el, i) { mark(el, i % 2); });

    // ---- scroll-linked: growing pictures, hero drift, header shade ----
    var frames = all('.xl__media--frame');
    var ticking = false;
    var easing = false;
    function setP(el) { el.style.setProperty('--p', el._c.toFixed(4)); }
    // pictures glide toward their scroll position instead of jumping with every wheel step
    var last = 0;
    function ease(now) {
      // time-based, so the glide takes the same time on fast and slow screens
      var k = 1 - Math.exp(-Math.min(now - last || 16, 250) / 130); last = now;
      var moving = false;
      frames.forEach(function (el) {
        var d = el._t - el._c;
        if (Math.abs(d) > 0.0015) { el._c += d * k; moving = true; } else el._c = el._t;
        setP(el);
      });
      if (moving) window.requestAnimationFrame(ease); else easing = false;
    }
    function update(snap) {
      ticking = false;
      var vh = window.innerHeight;
      var y = window.pageYOffset || 0;
      root.classList.toggle('is-scrolled', y > 8);
      root.style.setProperty('--s', Math.min(y, 900));
      for (var k = targets.length - 1; k >= 0; k--) {
        var t = targets[k], tr = t.getBoundingClientRect();
        if (tr.top < vh * 0.94 && tr.bottom > 0) { t.classList.add('in'); targets.splice(k, 1); }
        else if (tr.bottom <= 0) { t.style.transitionDuration = '0s'; t.classList.add('in'); targets.splice(k, 1); }
      }
      frames.forEach(function (el) {
        var h = el.offsetHeight;
        var top = el.getBoundingClientRect().bottom - h; // bottom edge does not move while scaling
        var p = (vh - top) / Math.min(h, vh * 0.8);
        p = p < 0 ? 0 : p > 1 ? 1 : p;
        p = 1 - (1 - p) * (1 - p);
        el._t = p;
        if (el._c === undefined || snap === true) { el._c = p; setP(el); }
      });
      if (snap !== true && !easing) { easing = true; last = 0; window.requestAnimationFrame(ease); }
    }
    // the timer covers browsers that pause animation frames (background tabs, embedded viewers)
    function request() {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(function () { update(); });
      window.setTimeout(function () { if (ticking) { easing = false; update(true); } }, 200);
    }
    window.addEventListener('scroll', request, { passive: true });
    window.addEventListener('resize', request);
    window.addEventListener('load', request);
    update(true);

    // ---- glowing pointer: a small bright dot and a wide soft light that trails it ----
    if (window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      var glow = document.createElement('div'); glow.className = 'glow'; glow.setAttribute('aria-hidden', 'true');
      var dot = document.createElement('div'); dot.className = 'glow__dot'; dot.setAttribute('aria-hidden', 'true');
      document.body.appendChild(glow); document.body.appendChild(dot);
      var px = 0, py = 0, gx = 0, gy = 0, running = false, placed = false;
      function place() {
        gx += (px - gx) * 0.14; gy += (py - gy) * 0.14;
        glow.style.transform = 'translate3d(' + gx.toFixed(1) + 'px,' + gy.toFixed(1) + 'px,0)';
        if (Math.abs(px - gx) > 0.3 || Math.abs(py - gy) > 0.3) window.requestAnimationFrame(place); else running = false;
      }
      document.addEventListener('pointermove', function (e) {
        if (e.pointerType && e.pointerType !== 'mouse') return;
        px = e.clientX; py = e.clientY;
        if (!placed) { placed = true; gx = px; gy = py; }
        dot.style.transform = 'translate3d(' + px + 'px,' + py + 'px,0)';
        root.classList.add('has-pointer');
        root.classList.toggle('on-link', !!(e.target.closest && e.target.closest('a, button')));
        if (!running) { running = true; window.requestAnimationFrame(place); }
      }, { passive: true });
      all('.promo').forEach(function (el) {
        el.addEventListener('pointermove', function (e) {
          var r = el.getBoundingClientRect();
          el.style.setProperty('--tx', (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(2));
          el.style.setProperty('--ty', (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(2));
        }, { passive: true });
      });
      document.documentElement.addEventListener('pointerleave', function () { root.classList.remove('has-pointer'); });
      window.addEventListener('blur', function () { root.classList.remove('has-pointer'); });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
