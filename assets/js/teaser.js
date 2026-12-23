/* "Coming soon" teaser (approved design, 23 Dec 2026).
   Until Sunday 27 December 2026 at 00:00 Riyadh time, every page is shown blurred behind a notice
   with a countdown; the page still scrolls (mouse wheel or finger) with the notice staying in place,
   but nothing on it can be clicked or reached by keyboard. Only the X account opens.
   At the launch moment the teaser removes itself (an open page unlocks without a reload), and after that
   this file does nothing, so it can stay in place until it is removed at leisure. */
(function () {
  var LAUNCH = Date.parse('2026-12-27T00:00:00+03:00');
  if (!(Date.now() < LAUNCH)) return;

  var root = document.documentElement;
  var en = (root.lang || '').slice(0, 2) === 'en';
  var me = document.currentScript;
  var assets = me && me.src ? me.src.replace(/js\/teaser\.js(\?.*)?$/, '') : '/assets/';
  root.classList.add('teaser-on');

  var T = en
    ? { kicker: 'Al-Ghazi Legal Group · Taif', title: 'Coming soon', day: 'Sunday', units: [['Day', 'Days'], ['Hour', 'Hours'], ['Minute', 'Minutes'], ['Second', 'Seconds']],
        timer: 'Countdown', accounts: 'Our accounts', x: 'Our account on X', soon: 'soon', note: 'Our digital accounts', done: 'We are live',
        names: ['Instagram', 'TikTok', 'Snapchat', 'LinkedIn', 'YouTube'] }
    : { kicker: 'مجموعة الغازي القانونية · الطائف', title: 'قريباً', day: 'الأحد', units: [['يوم', 'يومان', 'أيام', 'يوماً'], ['ساعة', 'ساعتان', 'ساعات', 'ساعة'],
                 ['دقيقة', 'دقيقتان', 'دقائق', 'دقيقة'], ['ثانية', 'ثانيتان', 'ثوانٍ', 'ثانية']],
        timer: 'العد التنازلي', accounts: 'حساباتنا', x: 'حسابنا على X', soon: 'قريباً', note: 'حساباتنا الرقمية', done: 'انطلقنا',
        names: ['إنستغرام', 'تيك توك', 'سناب شات', 'لينكدإن', 'يوتيوب'] };

  var ICONS = {
    x: 'M17.8 3h3.1l-6.8 7.7L22 21h-6.2l-4.9-6.3L5.3 21H2.2l7.2-8.3L1.8 3h6.4l4.4 5.8L17.8 3Zm-1.1 16.2h1.7L7.4 4.7H5.6l11.1 14.5Z',
    ig: 'M12 7.3a4.7 4.7 0 1 0 0 9.4 4.7 4.7 0 0 0 0-9.4Zm0 7.7a3 3 0 1 1 0-6 3 3 0 0 1 0 6Zm6-7.9a1.1 1.1 0 1 1-2.2 0 1.1 1.1 0 0 1 2.2 0ZM21 8c0-1.5-.4-2.9-1.5-4S17 2.5 15.5 2.5C14 2.4 10 2.4 8.5 2.5 7 2.6 5.6 2.9 4.5 4S3 6.5 2.9 8c-.1 1.5-.1 6.5 0 8 .1 1.5.4 2.9 1.5 4s2.5 1.4 4 1.5c1.5.1 5.5.1 7 0 1.5-.1 2.9-.4 4-1.5s1.4-2.5 1.5-4c.1-1.5.1-6.5 0-8Zm-2 9.6a3 3 0 0 1-1.7 1.7c-1.2.5-4 .4-5.3.4s-4.1.1-5.3-.4a3 3 0 0 1-1.7-1.7c-.5-1.2-.4-4-.4-5.3s-.1-4.1.4-5.3a3 3 0 0 1 1.7-1.7C7.9 4.6 10.7 4.7 12 4.7s4.1-.1 5.3.4a3 3 0 0 1 1.7 1.7c.5 1.2.4 4 .4 5.3s.1 4.1-.4 5.3Z',
    tt: 'M16.6 5.8A4.3 4.3 0 0 1 15.5 3h-3.1v12.4a2.6 2.6 0 1 1-1.8-2.5V9.8a5.7 5.7 0 1 0 4.9 5.6V9.1a7.3 7.3 0 0 0 4.3 1.4V7.4a4.3 4.3 0 0 1-3.2-1.6Z',
    sc: 'M12.1 2c2.5 0 5.1 1.6 5.4 4.7.1 1.1 0 2.3 0 3.3.4.2 1 .1 1.5-.1.6-.2 1.3.4.9 1-.4.6-1.6.8-2.1 1.1-.4.3 0 1 .2 1.4a7 7 0 0 0 3.5 3.2c.5.2.5.8 0 1-1 .5-2 .5-2.4.8-.3.3-.2 1.1-.6 1.3-.6.3-1.6-.1-2.6 0-1.3.2-2.3 2.1-4 2.1h-.1c-1.7 0-2.7-1.9-4-2.1-1-.1-2 .3-2.6 0-.4-.2-.3-1-.6-1.3-.4-.3-1.4-.3-2.4-.8-.5-.2-.5-.8 0-1a7 7 0 0 0 3.5-3.2c.2-.4.6-1.1.2-1.4-.5-.3-1.7-.5-2.1-1.1-.4-.6.3-1.2.9-1 .5.2 1.1.3 1.5.1 0-1-.1-2.2 0-3.3C6.9 3.6 9.5 2 12 2h.1Z',
    li: 'M6.9 8.8H3.3V21h3.6V8.8ZM5.1 3a2.1 2.1 0 1 0 0 4.2 2.1 2.1 0 0 0 0-4.2ZM21 14c0-3.4-.7-5.5-4.6-5.5-1.9 0-3.1.7-3.6 1.6V8.8H9.3V21h3.6v-6.1c0-1.6.3-3.1 2.3-3.1s2 1.8 2 3.2v6h3.6L21 14Z',
    yt: 'M22.5 7.2a2.8 2.8 0 0 0-2-2C18.8 4.8 12 4.8 12 4.8s-6.8 0-8.5.4a2.8 2.8 0 0 0-2 2C1.1 8.9 1.1 12 1.1 12s0 3.1.4 4.8a2.8 2.8 0 0 0 2 2c1.7.4 8.5.4 8.5.4s6.8 0 8.5-.4a2.8 2.8 0 0 0 2-2c.4-1.7.4-4.8.4-4.8s0-3.1-.4-4.8ZM9.8 15.1V8.9l5.7 3.1-5.7 3.1Z'
  };
  function svg(d) { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>'; }

  var CSS =
    '#teaser { position: fixed; inset: 0; z-index: 2147483000; display: grid; place-items: center; padding: 24px; overflow: hidden; pointer-events: none;' +
      ' background: rgba(255,255,255,.22); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); color: #1f1d1a; font-family: var(--font, "Almarai", system-ui, sans-serif); }' +
    '#teaser .t-card { width: min(520px, 100%); text-align: center; padding: 40px 16px; position: relative; animation: t-rise .9s cubic-bezier(.16,.84,.3,1) both; }' +
    '#teaser .t-card::before { content: ""; position: absolute; inset: -60px -120px; z-index: -1; pointer-events: none;' +
      ' background: radial-gradient(closest-side, rgba(255,255,255,.78), rgba(255,255,255,.45) 60%, rgba(255,255,255,0)); }' +
    '@keyframes t-rise { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: none; } }' +
    '#teaser .t-logo { width: 96px; height: auto; display: block; margin: 0 auto 14px; }' +
    '#teaser .t-kicker { font-size: 14px; color: #7a5d17; margin: 0 0 6px; }' +
    '#teaser .t-title { font-size: clamp(36px, 8vw, 48px); line-height: 1.2; margin: 0; font-weight: 700; color: #1f1d1a; }' +
    '#teaser .t-date { margin: 6px 0 0; font-size: 16px; color: rgba(31,29,26,.68); }' +
    '#teaser .t-date b { color: #1f1d1a; }' +
    '#teaser .t-count { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 20px 0 4px; }' +
    '#teaser .t-unit { padding: 2px 4px; }' +
    '#teaser .t-unit + .t-unit { border-inline-start: 1px solid rgba(122,93,23,.25); }' +
    '#teaser .t-num { display: block; font-size: clamp(24px, 5vw, 32px); font-weight: 700; line-height: 1.1; color: #7a5d17; font-variant-numeric: tabular-nums; }' +
    '#teaser .t-lbl { display: block; font-size: 13px; color: rgba(31,29,26,.68); margin-top: 6px; }' +
    '#teaser .t-done { display: none; font-size: 20px; margin: 20px 0 4px; color: #7a5d17; }' +
    '#teaser .t-links { display: flex; justify-content: center; flex-wrap: wrap; gap: 8px; margin: 22px 0 0; padding: 0; }' +
    '#teaser .t-links a, #teaser .t-links span { pointer-events: auto; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; position: relative; text-decoration: none; }' +
    '#teaser .t-links svg { width: 18px; height: 18px; fill: currentColor; }' +
    '#teaser .t-links a { background: #1f1d1a; color: #fff; transition: background .2s, transform .2s; }' +
    '#teaser .t-links a:hover, #teaser .t-links a:focus-visible { background: #7a5d17; transform: translateY(-2px); outline: none; }' +
    '#teaser .t-links span { background: rgba(255,255,255,.6); color: #b9b5ae; cursor: not-allowed; }' +
    '#teaser .t-links span::after { content: attr(data-tip); position: absolute; bottom: calc(100% + 8px); white-space: nowrap; font-size: 12px;' +
      ' background: #1f1d1a; color: #fff; padding: 4px 8px; border-radius: 6px; opacity: 0; pointer-events: none; transition: opacity .15s; }' +
    '#teaser .t-links span:hover::after { opacity: 1; }' +
    '#teaser .t-note { font-size: 12.5px; color: rgba(31,29,26,.68); margin: 14px 0 0; }' +
    '@media (max-width: 420px) { #teaser .t-card { padding: 24px 8px; } #teaser .t-card::before { inset: -40px -30px;' +
      ' background: radial-gradient(closest-side, rgba(255,255,255,.9), rgba(255,255,255,.6) 65%, rgba(255,255,255,0)); } }' +
    '@media (prefers-reduced-motion: reduce) { #teaser .t-card { animation: none; } }';

  var style = document.createElement('style');
  style.id = 'teaser-style';
  style.textContent = CSS;
  (document.head || root).appendChild(style);

  var digits = en ? function (s) { return s; } : function (s) { return s.replace(/\d/g, function (c) { return '٠١٢٣٤٥٦٧٨٩'[c]; }); };
  var grey = ['ig', 'tt', 'sc', 'li', 'yt'].map(function (k, i) {
    var label = T.names[i] + ' — ' + T.soon;
    return '<span role="img" aria-label="' + label + '" data-tip="' + label + '">' + svg(ICONS[k]) + '</span>';
  }).join('');

  var box = document.createElement('div');
  box.id = 'teaser';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', 'teaserTitle');
  box.setAttribute('dir', en ? 'ltr' : 'rtl');
  box.innerHTML =
    '<div class="t-card">' +
      '<img class="t-logo" src="' + assets + 'img/logo-full.webp" alt="" width="548" height="413">' +
      '<p class="t-kicker">' + T.kicker + '</p>' +
      '<h2 class="t-title" id="teaserTitle">' + T.title + '</h2>' +
      '<p class="t-date">' + T.day + ' <b dir="ltr">27 / 12 / 2026</b></p>' +
      '<div class="t-count" role="timer" aria-label="' + T.timer + '">' +
        T.units.map(function (u) { return '<div class="t-unit"><span class="t-num">0</span><span class="t-lbl">' + u[0] + '</span></div>'; }).join('') +
      '</div>' +
      '<p class="t-done">' + T.done + '</p>' +
      '<nav class="t-links" aria-label="' + T.accounts + '">' +
        '<a href="https://x.com/alghazilaw" target="_blank" rel="noopener noreferrer" aria-label="' + T.x + '" title="X">' + svg(ICONS.x) + '</a>' +
        grey +
      '</nav>' +
      '<p class="t-note">' + T.note + '</p>' +
    '</div>';

  var locked = [];
  function lock() {
    // Everything else on the page: no mouse, no keyboard, hidden from screen readers.
    Array.prototype.forEach.call(document.body.children, function (el) {
      if (el === box || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
      if (!el.hasAttribute('inert')) { el.setAttribute('inert', ''); locked.push(el); }
    });
  }
  function unlock() {
    locked.forEach(function (el) { el.removeAttribute('inert'); });
    if (box.parentNode) box.parentNode.removeChild(box);
    if (style.parentNode) style.parentNode.removeChild(style);
    root.classList.remove('teaser-on');
  }

  // The word under a number follows it. Arabic: 1 (and 0) يوم, 2 يومان, 3-10 أيام, 11-99 يوماً (same for ساعة, دقيقة, ثانية).
  // English: 1 Day, otherwise Days.
  function word(i, n) {
    var f = T.units[i];
    if (en) return n === 1 ? f[0] : f[1];
    var r = n % 100;
    if (n === 2) return f[1];
    if (r >= 3 && r <= 10) return f[2];
    if (r >= 11) return f[3];
    return f[0];
  }

  var nums, lbls;
  function tick() {
    var left = Math.max(0, LAUNCH - Date.now());
    var sec = Math.floor(left / 1000);
    var v = [Math.floor(sec / 86400), Math.floor(sec % 86400 / 3600), Math.floor(sec % 3600 / 60), sec % 60];
    for (var i = 0; i < 4; i++) {
      nums[i].textContent = digits(i ? String(v[i]).padStart(2, '0') : String(v[i]));
      lbls[i].textContent = word(i, v[i]);
    }
    if (!left) { unlock(); return; }
    setTimeout(tick, 1000 - (Date.now() % 1000));
  }

  function start() {
    document.body.appendChild(box);
    lock();
    nums = box.querySelectorAll('.t-num');
    lbls = box.querySelectorAll('.t-lbl');
    tick();
    var x = box.querySelector('a');
    if (x) x.focus({ preventScroll: true });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
