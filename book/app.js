// Prototype journey: stations unlock in order. Nothing is sent anywhere;
// progress is kept in this browser tab only (sessionStorage).
// Texts shown to the visitor go through L(arabic, english) so the page can switch language.
(function () {
  'use strict';

  var L = window.L || function (ar) { return ar; };
  var I18N = window.I18N || { get: function () { return 'ar'; }, onChange: function () {} };
  var langChangeHandlers = [];
  function onLangChange(fn) { langChangeHandlers.push(fn); }
  I18N.onChange(function () { langChangeHandlers.forEach(function (fn) { fn(); }); });

  var stations = Array.prototype.slice.call(document.querySelectorAll('.station'));
  var total = stations.length;
  var state = { unlocked: 1, slot: null, slotIdx: -1 };

  try {
    var saved = JSON.parse(sessionStorage.getItem('journey') || 'null');
    if (saved && saved.unlocked) state = saved;
  } catch (e) { /* storage unavailable: start from step 1 */ }

  function save() {
    try { sessionStorage.setItem('journey', JSON.stringify(state)); } catch (e) {}
  }

  // ---------- saving what the visitor enters to the main database (via the Worker) ----------
  var TERMS_VERSION = '2026-10-draft-1';      // change when the terms text changes
  var PRIVACY_VERSION = '2026-10-draft-1';

  // The personal link (?t=TOKEN) says which contact opened the page.
  var linkToken = (location.search.match(/[?&]t=([A-Za-z0-9_-]{8,64})/) || [])[1];
  if (linkToken) { state.token = linkToken; save(); }

  function post(path, data) {
    return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { return { ok: r.ok, status: r.status, body: b }; }); })
      .catch(function () { return { ok: false, status: 0, body: {} }; });
  }
  function withKey(data) { return Object.assign({ visitorId: state.visitorId, sessionKey: state.sessionKey }, data); }
  function isRetryable(res) { return !res.ok && (res.status === 0 || res.status >= 500); }

  // What the details form sends to create the visitor record.
  function visitorPayload() {
    var f = dataForm.elements;
    return {
      fullname: f.fullname.value, mobile: f.mobile.value, email: f.email.value,
      isCompany: f.company.checked, companyName: f.companyName.value, cr: f.cr.value,
      language: I18N.get(), consent: f.consent.checked, otpProof: state.otpProof || '',
      termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, token: state.token || ''
    };
  }
  // The server no longer knows this visitor (the record was deleted, for example while testing). While the details
  // form on this page is still filled in and agreed to, create the record again and carry on; otherwise give up.
  var reRegistering = null;
  function reRegister() {
    if (reRegistering) return reRegistering;
    var f = dataForm.elements;
    var ready = f.consent.checked && f.fullname.value.trim().split(/\s+/).length >= 4 && /^[0-9+\s-]{9,15}$/.test(f.mobile.value.trim());
    // The details form may be empty again (page reloaded): use the details kept in this tab when the visitor was registered.
    var payload = ready ? visitorPayload() : state.profile;
    if (!payload) return Promise.resolve(false);
    payload = Object.assign({}, payload, { otpProof: state.otpProof || payload.otpProof || '' });
    reRegistering = post('/api/visitor', payload).then(function (res) {
      reRegistering = null;
      if (res.ok && res.body && res.body.ok) {
        state.visitorId = res.body.visitorId;
        state.sessionKey = res.body.sessionKey;
        save();
        return true;
      }
      return false;
    });
    return reRegistering;
  }
  // A signed request: if the server answers "unknown visitor" (401), register again once and repeat the request.
  function withSession(send) {
    return send().then(function (res) {
      if (res.status !== 401) return res;
      return reRegister().then(function (ok) { return ok ? send() : res; });
    });
  }
  function postAuth(path, data) { return withSession(function () { return post(path, withKey(data)); }); }

  // Saves that failed (no connection, server problem) are kept and sent again at the next save.
  function flushPending() {
    var list = state.pending || [];
    if (!list.length || !state.visitorId) return Promise.resolve();
    state.pending = [];
    save();
    return list.reduce(function (chain, item) {
      return chain.then(function () {
        return postAuth(item.path, item.data).then(function (res) {
          if (isRetryable(res)) { state.pending.push(item); save(); }
        });
      });
    }, Promise.resolve());
  }
  function saveStep(path, data) {
    if (!state.visitorId) return Promise.resolve();
    return flushPending().then(function () { return postAuth(path, data); }).then(function (res) {
      if (isRetryable(res)) {
        state.pending = (state.pending || []).concat([{ path: path, data: data }]).slice(-10);
        save();
      }
      return res;
    });
  }

  // Sends one file (voice note, document or receipt) to the office's private storage.
  // Resolves { ok } and never rejects, so one failed file does not stop the others.
  function uploadFile(kind, blob, name) {
    if (!state.visitorId) return Promise.resolve({ ok: false });
    return withSession(function () {
      return fetch('/api/upload', {
        method: 'POST',
        headers: {
          'Content-Type': blob.type || 'application/octet-stream',
          'X-Visitor-Id': state.visitorId, 'X-Session-Key': state.sessionKey,
          'X-Kind': kind, 'X-File-Name': encodeURIComponent(name)
        },
        body: blob
      }).then(function (r) { return { ok: r.ok, status: r.status }; }).catch(function () { return { ok: false, status: 0 }; });
    });
  }

  // ---------- number helpers ----------
  function arDigits(s) {
    return String(s).replace(/[0-9]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[d]; });
  }
  function digits(s) { return I18N.get() === 'ar' ? arDigits(s) : String(s); }
  // Arabic-Indic (٠-٩) and Persian (۰-۹) digits -> 0-9, so a number typed on an Arabic keyboard is accepted.
  function westernDigits(s) {
    return String(s)
      .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 1632); })
      .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 1776); });
  }
  // Number fields (mobile, code, registration) are converted as the visitor types.
  document.querySelectorAll('input[inputmode="tel"], input[inputmode="numeric"]').forEach(function (el) {
    el.addEventListener('input', function () {
      var w = westernDigits(el.value);
      if (w !== el.value) el.value = w;
    });
  });

  // ---------- progress ----------
  function render() {
    stations.forEach(function (el) {
      var n = Number(el.dataset.step);
      el.classList.toggle('locked', n > state.unlocked);
      el.classList.toggle('done', n < state.unlocked);
      el.setAttribute('aria-disabled', n > state.unlocked ? 'true' : 'false');
    });
    document.getElementById('progress').textContent =
      L('الخطوة ' + digits(state.unlocked) + ' من ' + digits(total), 'Step ' + state.unlocked + ' of ' + total);
    var fill = document.getElementById('progressFill');
    if (fill) fill.style.width = Math.round(state.unlocked / total * 100) + '%';
  }

  function unlock(n) {
    if (n > state.unlocked) state.unlocked = n;
    save();
    render();
    var el = stations.filter(function (s) { return Number(s.dataset.step) === n; })[0];
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function show(el, msg) { el.textContent = msg; el.hidden = !msg; }

  // Generic "next" buttons
  document.querySelectorAll('button.next[data-unlock]').forEach(function (b) {
    b.addEventListener('click', function () { unlock(Number(b.dataset.unlock)); });
  });

  // ---------- video placeholders: enable the next button after N seconds ----------
  var videos = [];
  document.querySelectorAll('.video-ph').forEach(function (v) {
    var btn = v.closest('.station').querySelector('[data-needs-video]');
    var secs = Number(v.dataset.seconds) || 5;
    var label = v.querySelector('.vp-label');
    var hint = v.querySelector('.vp-hint');
    var phase = 'idle';   // idle | playing | done
    var left = secs;

    function paint() {
      if (phase === 'idle') {
        label.textContent = L(v.dataset.labelAr, v.dataset.labelEn);
        hint.textContent = L('(اضغط للتشغيل)', '(Tap to play)');
      } else if (phase === 'playing') {
        label.textContent = L('يتبقى ' + left + ' ثانية…', left + ' seconds left…');
        hint.textContent = '';
      } else {
        label.textContent = L('انتهى الفيديو', 'The video has finished');
        hint.textContent = '';
      }
    }
    function start() {
      if (phase !== 'idle') return;
      phase = 'playing';
      left = secs;
      paint();
      var tick = setInterval(function () {
        left -= 1;
        if (left <= 0) { clearInterval(tick); phase = 'done'; if (btn) btn.disabled = false; }
        paint();
      }, 1000);
    }
    v.tabIndex = 0;
    v.addEventListener('click', start);
    v.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') start(); });
    videos.push({ paint: paint });
    paint();
  });

  // ---------- the explainer video: "next" opens when it is almost over (or at once if it cannot play) ----------
  // the same behaviour serves the welcome video (step 2) and the explainer (step 4)
  [['welcomeVideo', 'welcomeOpen', '', 'welcome'], ['explainerVideo', 'explainerOpen', 'explainerNote', 'explainer']].forEach(function (cfg) {
    var vid = document.getElementById(cfg[0]);
    if (!vid) return;
    var btn = vid.closest('.station').querySelector('[data-needs-video]');
    var note = cfg[2] ? document.getElementById(cfg[2]) : null;
    var base = cfg[3];
    function open() { if (btn) btn.disabled = false; if (note) note.hidden = true; }
    // one video per language (Arabic voice and captions, English voice and captions)
    var shown = '';
    function pick() {
      var code = I18N.get() === 'en' ? 'en' : 'ar';
      if (code === shown) return;
      var first = shown === '';
      shown = code;
      if (first && code === 'ar') return;           // the page already points at the Arabic file
      var started = vid.currentTime > 0 && !vid.ended;
      vid.pause();
      vid.poster = 'assets/video/' + base + '-poster-' + code + '.jpg';
      vid.src = 'assets/video/' + base + '-' + code + '.mp4';
      var openLink = document.getElementById(cfg[1]);
      if (openLink) openLink.href = vid.src;
      if (started) vid.load();
    }
    pick();
    I18N.onChange(pick);
    vid.addEventListener('timeupdate', function () { if (vid.duration && vid.currentTime >= vid.duration - 4) open(); });
    vid.addEventListener('ended', open);
    vid.addEventListener('error', function () { open(); showLink(); });   // a broken file must never block the visitor
    // a link to the file itself, for a device that cannot start the player (shown on error, or if nothing loads within 8 seconds)
    var link = document.getElementById(cfg[1]);
    function showLink() { if (link) link.hidden = false; }
    setTimeout(function () { if (vid.readyState === 0 && vid.networkState !== 1 && !vid.error) showLink(); }, 8000);
    vid.addEventListener('loadedmetadata', function () { if (link && vid.duration > 0) link.hidden = true; });
  });

  // ---------- station 3: data form ----------
  var dataForm = document.getElementById('dataForm');
  var otpSent = false;
  var otpDemo = false;     // the server is in demo mode: the code is 123456
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  // The "are you a person" check (Cloudflare Turnstile). The server says whether it is on (/api/config); when it is,
  // its small box appears above the "send code" button and its answer travels with the request for a code.
  var botCheck = { key: '', widget: null, answer: '' };
  fetch('/api/config', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (c) {
    if (!c || !/^[A-Za-z0-9_-]{10,80}$/.test(c.turnstileSiteKey || '')) return;
    botCheck.key = c.turnstileSiteKey;
    window.onBotCheckReady = function () {
      var box = document.getElementById('botCheck');
      box.hidden = false;
      botCheck.widget = window.turnstile.render(box, {
        sitekey: botCheck.key, language: I18N.get() === 'en' ? 'en' : 'ar',
        callback: function (t) { botCheck.answer = t; },
        'expired-callback': function () { botCheck.answer = ''; },
        'error-callback': function () { botCheck.answer = ''; }
      });
    };
    var s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onBotCheckReady';
    s.async = true;
    document.head.appendChild(s);
  }).catch(function () { /* no server: nothing to show */ });
  function botCheckUsed() {      // an answer works once: ask for a fresh one
    botCheck.answer = '';
    try { if (botCheck.widget !== null && window.turnstile) window.turnstile.reset(botCheck.widget); } catch (e) { /* ignore */ }
  }

  document.getElementById('sendOtp').addEventListener('click', function () {
    var email = dataForm.elements.email.value.trim();
    if (!EMAIL_RE.test(email)) {
      show(document.getElementById('formError'), L('أدخل بريداً إلكترونياً صحيحاً أولاً.', 'Please enter a valid email address first.'));
      return;
    }
    var errEl = document.getElementById('formError');
    if (botCheck.key && !botCheck.answer) {
      show(errEl, L('أكمل خانة التحقق الصغيرة أعلى الزر أولاً، ثم اضغط مرة أخرى.', 'Please complete the small check above the button first, then press again.'));
      return;
    }
    var btn = this;
    btn.disabled = true;
    post('/api/otp/send', { email: email, botToken: botCheck.answer }).then(function (res) {
      btn.disabled = false;
      botCheckUsed();
      if (res.ok && res.body && res.body.ok) {
        otpSent = true;
        otpDemo = !!res.body.demo;
        document.getElementById('otpRow').hidden = false;
        document.getElementById('otpDemo').hidden = !otpDemo;
        show(errEl, otpDemo ? '' : L('أرسلنا الرمز إلى بريدك. إن لم تجده فتفقّد البريد غير المرغوب فيه.', 'We sent the code to your email. If you cannot find it, check your spam folder.'));
        btn.textContent = L('أعد إرسال الرمز', 'Send the code again');
      } else if (res.status === 429) {
        show(errEl, L('أُرسلت رموز كثيرة لهذا البريد. انتظر عشر دقائق ثم أعد المحاولة.', 'Too many codes were sent to this email. Please wait ten minutes and try again.'));
      } else if (res.status === 400) {
        show(errEl, L('البريد الإلكتروني غير صحيح.', 'The email address is not valid.'));
      } else if (res.status === 403) {
        show(errEl, L('لم يكتمل التحقق. أعد تحميل الصفحة وحاول مرة أخرى.', 'The check did not complete. Please reload the page and try again.'));
      } else {
        show(errEl, L('تعذّر إرسال الرمز الآن. أعد المحاولة بعد قليل.', 'The code could not be sent right now. Please try again shortly.'));
      }
    });
  });
  document.getElementById('isCompany').addEventListener('change', function (e) {
    document.getElementById('companyBox').hidden = !e.target.checked;
  });

  // Lists the empty required fields in the red message at the end of the form
  // and highlights each one. Returns true when something is missing.
  function reportMissing(form, errEl, missing) {
    form.querySelectorAll('[aria-invalid]').forEach(function (el) { el.removeAttribute('aria-invalid'); });
    if (!missing.length) { show(errEl, ''); return false; }
    missing.forEach(function (m) { m.el.setAttribute('aria-invalid', 'true'); });
    var head = missing.length === 1
      ? L('يرجى إكمال هذه الخانة: ', 'Please complete this field: ')
      : L('يرجى إكمال هذه الخانات: ', 'Please complete these fields: ');
    show(errEl, head + missing.map(function (m) { return m.name; }).join(L('، ', ', ')));
    errEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return true;
  }
  document.querySelectorAll('form').forEach(function (form) {
    function clearMark(e) { if (e.target && e.target.removeAttribute) e.target.removeAttribute('aria-invalid'); }
    form.addEventListener('input', clearMark);
    form.addEventListener('change', clearMark);
  });

  // PREVIEW ONLY: away from the real booking hosts there is no server to check the email code, so the details step
  // lets the reviewer through without it. On alghazi.sa and workers.dev this is off and the step works as before.
  var PREVIEW_PASS = !/(^|\.)alghazi\.sa$|\.workers\.dev$/.test(location.hostname);
  if (PREVIEW_PASS) {
    var pv = document.getElementById('otpDemo');
    var pvAr = 'معاينة: التحقق بالرمز متوقف هنا. اضغط «تحقّق وتابع» للانتقال إلى الخطوة التالية دون تعبئة.';
    var pvEn = 'Preview: the code check is off here. Press “Verify and continue” to move on without filling anything.';
    pv.setAttribute('data-ar', pvAr); pv.setAttribute('data-en', pvEn);
    pv.textContent = L(pvAr, pvEn); pv.hidden = false;
  }
  dataForm.addEventListener('submit', function (e) {
    e.preventDefault();
    if (PREVIEW_PASS) { show(document.getElementById('formError'), ''); afterDetails(); return; }
    var f = dataForm.elements;
    var err = document.getElementById('formError');
    var missing = [];
    if (f.fullname.value.trim().split(/\s+/).length < 4) missing.push({ el: f.fullname, name: L('الاسم الرباعي', 'Full name (four names)') });
    if (!/^[0-9+\s-]{9,15}$/.test(f.mobile.value.trim())) missing.push({ el: f.mobile, name: L('رقم الجوال', 'Mobile number') });
    if (!EMAIL_RE.test(f.email.value.trim())) missing.push({ el: f.email, name: L('البريد الإلكتروني', 'Email') });
    if (f.company.checked && !f.companyName.value.trim()) missing.push({ el: f.companyName, name: L('اسم الشركة', 'Company name') });
    if (!f.consent.checked) missing.push({ el: f.consent, name: L('الموافقة على إشعار الخصوصية', 'Agreement to the privacy notice') });
    if (reportMissing(dataForm, err, missing)) return;
    if (!otpSent) return show(err, L('اضغط «أرسل رمز التحقق» ثم أدخل الرمز الذي يصلك.', 'Press “Send verification code”, then enter the code you receive.'));
    show(err, '');
    if (state.visitorId) { afterDetails(); return; }      // already saved earlier in this visit
    var submitBtn = dataForm.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    // First the code is checked on the server; it answers with a proof that this email was verified.
    post('/api/otp/verify', { email: f.email.value.trim(), code: westernDigits(f.otp.value).trim() }).then(function (v) {
      if (!(v.ok && v.body && v.body.ok)) {
        submitBtn.disabled = false;
        f.otp.setAttribute('aria-invalid', 'true');
        if (v.status === 429) show(err, L('محاولات خاطئة كثيرة. انتظر ١٥ دقيقة ثم اطلب رمزاً جديداً.', 'Too many wrong attempts. Please wait 15 minutes and request a new code.'));
        else if (v.body && v.body.why === 'expired') show(err, L('انتهت صلاحية الرمز. اضغط «أعد إرسال الرمز» للحصول على رمز جديد.', 'The code has expired. Press “Send the code again” to get a new one.'));
        else if (v.status === 0 || v.status >= 500) show(err, L('تعذّر التحقق الآن. أعد المحاولة.', 'The code could not be checked right now. Please try again.'));
        else show(err, L('رمز التحقق غير صحيح.', 'The verification code is not correct.'));
        return null;
      }
      state.otpProof = v.body.proof; save();
      return post('/api/visitor', visitorPayload());
    }).then(function (res) {
      if (!res) return;
      submitBtn.disabled = false;
      if (res.ok && res.body && res.body.ok) {
        state.visitorId = res.body.visitorId;
        state.sessionKey = res.body.sessionKey;
        state.profile = visitorPayload();      // kept in this tab only, so the record can be created again if it is lost
        save();
        afterDetails();
      } else if (res.status === 429) {
        show(err, L('محاولات كثيرة بالبيانات نفسها. جرّب بعد قليل.', 'Too many attempts with the same details. Please try again shortly.'));
      } else if (res.status === 403) {
        state.otpProof = ''; save();
        show(err, L('لم يُقبل التحقق من البريد. اطلب رمزاً جديداً وأعد المحاولة.', 'The email verification was not accepted. Request a new code and try again.'));
      } else if (res.status === 400) {
        show(err, L('تعذّر قبول البيانات. راجع الاسم والجوال والبريد الإلكتروني.', 'The details were not accepted. Please check the name, mobile and email.'));
      } else {
        show(err, L('تعذّر حفظ بياناتك الآن. تأكد من الاتصال ثم اضغط «تحقّق وتابع» مرة أخرى.', 'Your details could not be saved right now. Check your connection and press “Verify and continue” again.'));
      }
    });
  });

  // ---------- second meeting: a short form about the first meeting, then straight to the case step ----------
  var feedbackBox = document.getElementById('feedbackBox');
  var feedbackForm = document.getElementById('feedbackForm');
  function showFeedback() {
    feedbackBox.hidden = false;
    feedbackBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  // After the details step: a first-time visitor goes on to the video; a returning one fills the form first.
  function afterDetails() {
    if (state.second && !state.feedbackDone) openSecondIfAllowed(); else unlock(4);
  }
  // The server decides (it looks up this mobile number): the form opens only when an earlier appointment exists and has ended.
  function openSecondIfAllowed() {
    var deny = document.getElementById('secondDeny');
    postAuth('/api/second', {}).then(function (res) {
      var b = res.body || {};
      if (res.ok && b.eligible) { show(deny, ''); showFeedback(); return; }
      feedbackBox.hidden = true;
      state.second = false; save();
      if (res.ok && b.reason === 'wait' && b.opensAt) {
        var d = new Date(b.opensAt);
        show(deny, L('لم ينتهِ موعدك الأول بعد. يُفتح الحجز الثاني بعد ', 'Your first appointment has not ended yet. The second booking opens after ') + dayLabel(d, I18N.get()) + ' ' + timeLabel(d, I18N.get()) + '.');
      } else if (res.ok && b.reason === 'none') {
        show(deny, L('لم نجد لقاءً سابقاً مسجّلاً بهذا الرقم. الحجز الثاني لمن حضر لقاءه الأول.', 'We found no earlier meeting booked with this number. The second booking is for those who attended their first meeting.'));
      } else {
        show(deny, L('تعذّر التحقق من موعدك الأول الآن. أعد المحاولة بعد قليل.', 'Your first appointment could not be checked right now. Please try again shortly.'));
      }
      deny.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }
  if (state.second && state.visitorId && !state.feedbackDone && state.unlocked >= 3) openSecondIfAllowed();

  feedbackForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var f = feedbackForm.elements;
    var err = document.getElementById('feedbackError');
    var missing = [];
    if (!f.attended.value) missing.push({ el: f.attended, name: L('هل حضرت اللقاء الأول؟', 'Did you attend the first meeting?') });
    if (!f.rating.value) missing.push({ el: f.rating, name: L('مدى الاستفادة', 'How useful it was') });
    if (f.benefit.value.trim().length < 10) missing.push({ el: f.benefit, name: L('كيف استفدت من اللقاء', 'How you benefited') });
    if (reportMissing(feedbackForm, err, missing)) return;
    var btn = feedbackForm.querySelector('button[type="submit"]');
    btn.disabled = true;
    saveStep('/api/feedback', {
      attended: f.attended.value, rating: f.rating.value, benefit: f.benefit.value, nextAsk: f.nextAsk.value, quote: f.quote.checked
    }).then(function (res) {
      btn.disabled = false;
      if (res && res.ok) {
        state.feedbackDone = true; save();
        show(err, '');
        unlock(5);
      } else if (res && res.status === 403) {
        openSecondIfAllowed();                              // the server says the first appointment has not ended
      } else {
        show(err, L('تعذّر حفظ إجابتك الآن. أعد المحاولة.', 'Your answers could not be saved right now. Please try again.'));
      }
    });
  });

  // ---------- terms dialog ----------
  var terms = document.getElementById('terms');
  var closeTermsBtn = document.getElementById('closeTerms');
  var termsOpener = null;

  function openTerms(opener) {
    termsOpener = opener || null;
    terms.hidden = false;
    closeTermsBtn.focus();
  }
  function closeTerms() {
    terms.hidden = true;
    if (termsOpener && termsOpener.focus) termsOpener.focus();
  }

  // Delegated, because the consent text is re-created when the language changes.
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href="#terms"]');
    if (a) { e.preventDefault(); openTerms(a); }
  });
  document.getElementById('termsBtn').addEventListener('click', function () { openTerms(this); });
  closeTermsBtn.addEventListener('click', closeTerms);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !terms.hidden) closeTerms();
  });

  // ---------- voice recorders (kept in memory; uploaded when the case form is sent) ----------
  var MAX_REC_SECS = 540;      // a recording stops by itself at 9 minutes (keeps the file well under the 10 MB upload limit)
  function fmt(secs) {
    var m = Math.floor(secs / 60), s = secs % 60;
    return digits((m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s);
  }

  var recorders = [];
  // Speech-to-text: when the recording stops, the whole recording is sent to the server (/api/transcribe),
  // which converts it with Whisper. This works on every phone and browser and does not cut off after a pause.
  var TRANSCRIBE_TIMEOUT_MS = 240000;     // a 10-minute recording can take a couple of minutes

  function makeRecorder(root, textarea) {
    var rec = { recorder: null, stream: null, chunks: [], blob: null, url: null, timer: null, secs: 0, failCode: '' };
    // idle | asking | recording | transcribing | done | doneText | doneNoText | doneEmpty | unsupported | denied | failed
    var phase = 'idle';
    var btn = root.querySelector('.rec-btn');
    var deleteBtn = root.querySelector('.rec-delete');
    var audio = root.querySelector('.rec-audio');
    var timerEl = root.querySelector('.rec-timer');
    var status = root.querySelector('.rec-status');
    var aiNote = root.querySelector('.rec-ai-note');
    if (aiNote) aiNote.hidden = false;

    // One button does everything: tap to start, tap again to stop.
    function paint() {
      var text = {
        idle: L('اضغط الزر وتكلّم', 'Tap the button and speak'),
        asking: L('اسمح باستعمال الميكروفون…', 'Allow microphone access…'),
        recording: L('جارٍ التسجيل… الإيقاف بالضغط (الحد ٩ دقائق)', 'Recording… tap to stop (9 minutes at most)'),
        transcribing: L('جارٍ تحويل الصوت إلى نص… (التسجيل الطويل قد يستغرق دقيقة)', 'Converting your voice to text… (a long recording can take a minute)'),
        done: L('تم التسجيل ✓', 'Recorded ✓'),
        doneText: L('تم التسجيل ✓ وحوّلناه إلى نص أدناه، راجعه وعدّله إن شئت.', 'Recorded ✓ and converted to text below — review and edit it if you wish.'),
        doneNoText: L('تم التسجيل ✓ لكن تعذّر تحويله إلى نص (رمز: ' + rec.failCode + ')، يمكنك كتابته أدناه.', 'Recorded ✓ but it could not be converted to text (code: ' + rec.failCode + ') — you can write it below.'),
        doneEmpty: L('تم التسجيل ✓ لكن لم نسمع كلاماً واضحاً في التسجيل. قرّب الجوال من فمك وأعد المحاولة، أو اكتب النص أدناه.', 'Recorded ✓ but we could not hear clear speech. Hold the phone closer and try again, or write the text below.'),
        unsupported: L('المتصفح لا يدعم التسجيل. اكتب إجابتك أدناه.', 'This browser cannot record. Please write below.'),
        denied: L('لم يُسمح بالميكروفون. اسمح به من الإعدادات أو اكتب إجابتك.', 'Microphone not allowed. Allow it in settings or write your answer.'),
        failed: L('تعذّر بدء التسجيل.', 'Could not start recording.')
      };
      var recording = phase === 'recording';
      var finished = phase === 'done' || phase === 'doneText' || phase === 'doneNoText' || phase === 'doneEmpty';
      status.textContent = text[phase];
      timerEl.textContent = fmt(rec.secs);
      timerEl.hidden = !recording;
      root.classList.toggle('is-recording', recording);
      btn.setAttribute('aria-pressed', String(recording));
      btn.setAttribute('aria-label', recording ? L('إيقاف التسجيل', 'Stop recording') : L('ابدأ التسجيل', 'Start recording'));
      btn.hidden = finished || phase === 'transcribing';
      btn.disabled = phase === 'asking';
      audio.hidden = !(finished || (phase === 'transcribing' && rec.blob));
      deleteBtn.hidden = !finished;
    }

    function stopTracks() {
      if (rec.stream) { rec.stream.getTracks().forEach(function (t) { t.stop(); }); rec.stream = null; }
    }
    function clearTimer() { if (rec.timer) { clearInterval(rec.timer); rec.timer = null; } }

    // Puts the converted text in the matching box, after anything already written there.
    function insertText(text) {
      if (!textarea) return;
      var current = textarea.value.trim();
      textarea.value = current ? current + '\n' + text : text;
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      textarea.classList.add('is-transcribed');
      window.setTimeout(function () { textarea.classList.remove('is-transcribed'); }, 3500);
      textarea.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    // Sends the finished recording to the server and puts the returned text in the box.
    // If the server cannot convert it, the visitor simply writes the text instead; the recording is kept either way.
    function transcribe(blob) {
      if (!state.visitorId) { phase = 'done'; paint(); return; }
      phase = 'transcribing';
      paint();
      var ctl = typeof AbortController === 'function' ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctl) ctl.abort(); }, TRANSCRIBE_TIMEOUT_MS);
      withSession(function () {
        return fetch('/api/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': blob.type || 'audio/webm', 'X-Visitor-Id': state.visitorId, 'X-Session-Key': state.sessionKey, 'X-Language': I18N.get() },
          body: blob,
          signal: ctl ? ctl.signal : undefined
        }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { return { ok: r.ok, status: r.status, body: b }; }); })
          .catch(function (e) { return { ok: false, status: e && e.name === 'AbortError' ? 'timeout' : 0, body: {} }; });
      }).then(function (res) {
        clearTimeout(timer);
        if (rec.blob !== blob) return;                   // the recording was deleted meanwhile
        var text = res.ok && res.body && typeof res.body.text === 'string' ? res.body.text.trim() : '';
        if (text) { insertText(text); phase = 'doneText'; }
        else if (res.ok) { phase = 'doneEmpty'; }        // the server answered but heard no speech
        else { rec.failCode = res.status + (res.body && res.body.error ? ' ' + res.body.error : ''); phase = 'doneNoText'; }
        paint();
      });
    }

    function reset() {
      clearTimer();
      stopTracks();
      if (rec.url) { URL.revokeObjectURL(rec.url); }
      rec.recorder = null; rec.chunks = []; rec.blob = null; rec.url = null; rec.secs = 0;
      audio.removeAttribute('src');
      phase = 'idle';
      paint();
    }

    function finish() {
      clearTimer();
      stopTracks();
      var type = (rec.recorder && rec.recorder.mimeType) || 'audio/webm';
      rec.blob = new Blob(rec.chunks, { type: type });
      rec.url = URL.createObjectURL(rec.blob);
      audio.src = rec.url;
      transcribe(rec.blob);
    }

    function start() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
        phase = 'unsupported'; paint();
        return;
      }
      phase = 'asking'; paint();
      navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function (stream) {
        rec.stream = stream;
        rec.chunks = [];
        rec.secs = 0;
        try { rec.recorder = new MediaRecorder(stream, { audioBitsPerSecond: 32000 }); }
        catch (e) { stopTracks(); phase = 'failed'; paint(); return; }
        rec.recorder.addEventListener('dataavailable', function (e) { if (e.data && e.data.size) rec.chunks.push(e.data); });
        rec.recorder.addEventListener('stop', finish);
        rec.recorder.start();
        phase = 'recording'; paint();
        rec.timer = setInterval(function () {
          rec.secs += 1;
          timerEl.textContent = fmt(rec.secs);
          if (rec.secs >= MAX_REC_SECS) stopRecording();
        }, 1000);
      }).catch(function () {
        phase = 'denied'; paint();
      });
    }

    function stopRecording() {
      if (rec.recorder && rec.recorder.state === 'recording') rec.recorder.stop();
    }

    btn.addEventListener('click', function () {
      if (phase === 'recording') {
        stopRecording();
      } else if (phase !== 'asking' && phase !== 'transcribing') {
        start();
      }
    });
    deleteBtn.addEventListener('click', reset);

    paint();
    recorders.push({ paint: paint });
    var api = { id: root.id, hasRecording: function () { return !!rec.blob; }, getBlob: function () { return rec.blob; } };
    voiceRecorders.push(api);
    return api;
  }

  var voiceRecorders = [];
  var detailsRecorder = makeRecorder(document.getElementById('recDetails'), document.querySelector('textarea[name="details"]'));
  var aiRecorder = makeRecorder(document.getElementById('recAi'), document.querySelector('textarea[name="ai"]'));
  makeRecorder(document.getElementById('recColleagues'), document.querySelector('textarea[name="colleagues"]'));
  makeRecorder(document.getElementById('recExpect'), document.querySelector('textarea[name="expect"]'));

  // ---------- documents (kept in memory; uploaded when the case form is sent) ----------
  // Limits are easy to change here. The server checks the type and size again before storing.
  var MAX_FILES = 10;
  var MAX_FILE_MB = 10;
  var MAX_TOTAL_MB = 30;
  var MB = 1024 * 1024;
  // Allowed types: the extension AND the first bytes of the file must agree.
  var DOC_TYPES = {
    pdf:  [0x25, 0x50, 0x44, 0x46],          // %PDF
    jpg:  [0xFF, 0xD8, 0xFF],
    jpeg: [0xFF, 0xD8, 0xFF],
    png:  [0x89, 0x50, 0x4E, 0x47],
    docx: [0x50, 0x4B, 0x03, 0x04]           // zip container
  };

  var docInput = document.getElementById('docInput');
  var docList = document.getElementById('docList');
  var docError = document.getElementById('docError');
  var docLimits = document.getElementById('docLimits');
  var docSummary = document.getElementById('docSummary');
  var docsBox = document.getElementById('docsBox');
  var docs = [];        // accepted File objects
  var docIssues = [];   // { name, key } for files that were refused

  function extOf(name) { var m = /\.([^.]+)$/.exec(name); return m ? m[1].toLowerCase() : ''; }
  function docTotal() { return docs.reduce(function (sum, f) { return sum + f.size; }, 0); }

  function sizeText(bytes) {
    if (bytes < MB) {
      var kb = Math.max(1, Math.round(bytes / 1024));
      return L(arDigits(kb) + ' ك.ب', kb + ' KB');
    }
    var v = String(Math.round(bytes / MB * 10) / 10);
    return L(arDigits(v).replace('.', '٫') + ' م.ب', v + ' MB');
  }

  function issueText(key) {
    var t = {
      type: L('نوع غير مسموح (المسموح: PDF، وصور JPG وPNG، وWord بصيغة DOCX)', 'file type not allowed (allowed: PDF, JPG and PNG images, Word DOCX)'),
      content: L('محتوى الملف لا يطابق نوعه', 'the file content does not match its type'),
      empty: L('الملف فارغ', 'the file is empty'),
      size: L('حجمه أكبر من ' + digits(MAX_FILE_MB) + ' م.ب', 'larger than ' + MAX_FILE_MB + ' MB'),
      total: L('يتجاوز المجموع المسموح (' + digits(MAX_TOTAL_MB) + ' م.ب)', 'exceeds the total allowed (' + MAX_TOTAL_MB + ' MB)'),
      count: L('تجاوزت الحد الأقصى لعدد الملفات (' + digits(MAX_FILES) + ')', 'maximum number of files reached (' + MAX_FILES + ')'),
      dup: L('أُضيف من قبل', 'already added')
    };
    return t[key];
  }

  // Reads the first bytes of a file to confirm it is really what its name says.
  function readHead(file) {
    return new Promise(function (resolve) {
      var reader = new FileReader();
      reader.onload = function () { resolve(new Uint8Array(reader.result)); };
      reader.onerror = function () { resolve(new Uint8Array(0)); };
      reader.readAsArrayBuffer(file.slice(0, 8));
    });
  }

  function checkAndAdd(file) {
    var magic = DOC_TYPES[extOf(file.name)];
    if (!magic) { docIssues.push({ name: file.name, key: 'type' }); return Promise.resolve(); }
    if (file.size === 0) { docIssues.push({ name: file.name, key: 'empty' }); return Promise.resolve(); }
    if (file.size > MAX_FILE_MB * MB) { docIssues.push({ name: file.name, key: 'size' }); return Promise.resolve(); }
    var isDup = docs.some(function (f) { return f.name === file.name && f.size === file.size; });
    if (isDup) { docIssues.push({ name: file.name, key: 'dup' }); return Promise.resolve(); }
    if (docs.length >= MAX_FILES) { docIssues.push({ name: file.name, key: 'count' }); return Promise.resolve(); }
    if (docTotal() + file.size > MAX_TOTAL_MB * MB) { docIssues.push({ name: file.name, key: 'total' }); return Promise.resolve(); }
    return readHead(file).then(function (head) {
      var ok = head.length >= magic.length && magic.every(function (b, i) { return head[i] === b; });
      if (ok) docs.push(file); else docIssues.push({ name: file.name, key: 'content' });
    });
  }

  function addFiles(fileList) {
    var files = Array.prototype.slice.call(fileList);   // copy before the input is cleared
    docIssues = [];
    var chain = Promise.resolve();
    files.forEach(function (file) { chain = chain.then(function () { return checkAndAdd(file); }); });
    return chain.then(paintDocs);
  }

  function paintDocs() {
    // Only the accepted file types are shown; the limits are still enforced and
    // are mentioned only when a file is refused.
    docLimits.textContent = L(
      'المسموح: PDF، وصور JPG وPNG، وWord (DOCX).',
      'Accepted: PDF, JPG and PNG images, and Word (DOCX).'
    );
    docList.textContent = '';
    docs.forEach(function (file, idx) {
      var li = document.createElement('li');
      var name = document.createElement('span');
      name.className = 'doc-name';
      name.dir = 'ltr';
      name.textContent = file.name;
      var size = document.createElement('span');
      size.className = 'doc-size';
      size.textContent = sizeText(file.size);
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'doc-remove';
      del.dataset.index = String(idx);
      del.textContent = L('حذف', 'Delete');
      del.setAttribute('aria-label', L('حذف الملف ', 'Delete file ') + file.name);
      li.appendChild(name); li.appendChild(size); li.appendChild(del);
      docList.appendChild(li);
    });
    docSummary.textContent = docs.length
      ? L('المُرفق: ' + digits(docs.length) + ' ' + (docs.length > 2 && docs.length < 11 ? 'ملفات' : 'ملفاً') + ' (' + sizeText(docTotal()) + ')',
          'Attached: ' + docs.length + (docs.length === 1 ? ' file' : ' files') + ' (' + sizeText(docTotal()) + ')')
      : '';
    var lines = docIssues.map(function (i) { return i.name + ' — ' + issueText(i.key); });
    show(docError, lines.join('\n'));
  }

  docInput.addEventListener('change', function () { addFiles(docInput.files); docInput.value = ''; });
  docList.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('.doc-remove');
    if (!btn) return;
    docs.splice(Number(btn.dataset.index), 1);
    docIssues = [];
    paintDocs();
  });
  ['dragenter', 'dragover'].forEach(function (type) {
    docsBox.addEventListener(type, function (e) { e.preventDefault(); docsBox.classList.add('is-dragover'); });
  });
  ['dragleave', 'drop'].forEach(function (type) {
    docsBox.addEventListener(type, function (e) { e.preventDefault(); docsBox.classList.remove('is-dragover'); });
  });
  docsBox.addEventListener('drop', function (e) {
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  });

  // Uploads the voice notes and documents the visitor has added, once each, one after another.
  var uploadedKeys = {};
  // The message is shown in the case step and again at the top of the appointment step,
  // because the page has already moved on by the time the uploads finish.
  var uploadStatusEls = [document.getElementById('uploadStatus'), document.getElementById('uploadStatus6')];
  var uploadPhase = '';          // '' | busy | fail | ok  (kept so the text can be repainted in the other language)
  var uploadAt = { i: 0, n: 0 }; // which file is being sent
  var uploading = false;         // true while any upload runs: the browser then asks before the page is closed
  window.addEventListener('beforeunload', function (e) { if (uploading) { e.preventDefault(); e.returnValue = ''; } });
  var UPLOAD_TEXT = {
    busy: function () {
      return L('جارٍ رفع الملف ' + digits(uploadAt.i) + ' من ' + digits(uploadAt.n) + '… لا تغلق الصفحة (الملف الكبير قد يستغرق دقيقة).',
               'Uploading file ' + uploadAt.i + ' of ' + uploadAt.n + '… please keep this page open (a large file can take a minute).');
    },
    fail: function () { return L('تعذّر رفع بعض الملفات أو التسجيلات. ارجع إلى خطوة «القضية» واضغط «التالي» مرة أخرى، أو أرسلها عبر واتساب.', 'Some files or recordings could not be uploaded. Go back to “The case” and press “Next” again, or send them via WhatsApp.'); },
    ok: function () { return L('تم رفع الملفات والتسجيلات ✓', 'Files and recordings uploaded ✓'); }
  };
  function setUploadStatus(phase) {
    uploadPhase = phase;
    var msg = phase ? UPLOAD_TEXT[phase]() : '';
    uploadStatusEls.forEach(function (el) { if (el) show(el, msg); });
  }
  function sendAttachments() {
    var jobs = [];
    voiceRecorders.forEach(function (r) {
      var blob = r.getBlob();
      if (!blob) return;
      var ext = /ogg/.test(blob.type) ? 'ogg' : /mp4|m4a|aac/.test(blob.type) ? 'm4a' : 'webm';
      jobs.push({ key: r.id + blob.size, kind: 'voice', blob: blob, name: r.id + '.' + ext });
    });
    docs.forEach(function (f) { jobs.push({ key: 'doc' + f.name + f.size, kind: 'doc', blob: f, name: f.name }); });
    jobs = jobs.filter(function (j) { return !uploadedKeys[j.key]; });
    if (!jobs.length) return Promise.resolve();
    var failed = 0;
    uploading = true;
    uploadAt = { i: 1, n: jobs.length };
    setUploadStatus('busy');
    return jobs.reduce(function (chain, j, idx) {
      return chain.then(function () {
        uploadAt = { i: idx + 1, n: jobs.length };
        setUploadStatus('busy');
        return uploadFile(j.kind, j.blob, j.name).then(function (res) { if (res.ok) uploadedKeys[j.key] = true; else failed += 1; });
      });
    }, Promise.resolve()).then(function () {
      uploading = false;
      setUploadStatus(failed ? 'fail' : 'ok');
    });
  }

  // ---------- station 5: topic ----------
  var topicForm = document.getElementById('topicForm');
  if (PREVIEW_PASS) {
    [topicForm, document.querySelector('.station[data-step="6"]')].forEach(function (box) {
      var p = document.createElement('p');
      var ar = 'معاينة: هذه الخطوة مفتوحة. اضغط الزر في آخرها للانتقال دون تعبئة.';
      var en = 'Preview: this step is open. Press the button at its end to move on without filling anything.';
      p.className = 'hint'; p.setAttribute('data-ar', ar); p.setAttribute('data-en', en); p.textContent = L(ar, en);
      box.insertBefore(p, box.querySelector('.q-title, .choice'));
    });
  }
  topicForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var f = topicForm.elements;
    var err = document.getElementById('topicError');
    if (PREVIEW_PASS) { show(err, ''); unlock(6); return; }      // preview only: no required fields
    var missing = [];
    if (!f.other.value.trim()) missing.push({ el: f.other, name: L('الأطراف الأخرى في القضية', 'The other parties in the case') });
    // Writing, a voice note, or both: any one of them is enough.
    if (!f.details.value.trim() && !detailsRecorder.hasRecording()) {
      missing.push({ el: f.details, name: L('شرح القضية (كتابةً أو بالصوت)', 'Describing the case (in writing or by voice)') });
    }
    if (reportMissing(topicForm, err, missing)) return;
    show(err, '');
    // If artificial intelligence was not used (nothing written), the recorded value is 0.
    state.ai = f.ai.value.trim() || '0';
    state.colleagues = f.colleagues.value.trim();
    state.expect = f.expect.value.trim();
    save();
    saveStep('/api/case', {
      details: f.details.value, ai: state.ai, colleagues: f.colleagues.value, expect: f.expect.value,
      type: f.type ? f.type.value : '', other: f.other.value, hasVoice: detailsRecorder.hasRecording()
    }).then(sendAttachments);
    unlock(6);
  });

  // ---------- station 6: sample slots (replace with the real Google Calendar page later) ----------
  // The visitor books on the Google Calendar page, then writes the time they chose here.
  var slotInput = document.getElementById('slotInput');
  var bookBtn = document.getElementById('bookBtn');
  var channelSel = document.getElementById('channel');
  var booked = false;

  // Two ways to choose: the Google Calendar page ('cal') or a drop-down list of free times ('list').
  var mode = 'cal';
  var panelCal = document.getElementById('panelCal');
  var panelList = document.getElementById('panelList');
  var modeCalBtn = document.getElementById('modeCal');
  var modeListBtn = document.getElementById('modeList');
  var slotSelect = document.getElementById('slotSelect');
  var slotListMsg = document.getElementById('slotListMsg');
  var bookError = document.getElementById('bookError');
  var freeList = null;          // [{ start, end }] from the server, or null if not loaded

  function hasChoice() { return mode === 'list' ? !!slotSelect.value : state.slotIdx >= 0; }
  function updateBook() { bookBtn.disabled = !PREVIEW_PASS && !(hasChoice() && channelSel.value); }
  channelSel.addEventListener('change', updateBook);
  if (PREVIEW_PASS) updateBook();

  function fmt(tag, opts, date) { return new Intl.DateTimeFormat(tag, Object.assign({ timeZone: 'Asia/Riyadh' }, opts)).format(date); }
  // lng: 'ar' or 'en'. Gregorian dates, and the visitor's language for the digits.
  function dayLabel(d, lng) {
    return fmt(lng === 'ar' ? 'ar-SA-u-ca-gregory-nu-arab' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' }, d);
  }
  // The Hijri (Umm al-Qura) date shown next to the Gregorian day.
  function hijriLabel(d, lng) {
    return fmt(lng === 'ar' ? 'ar-SA-u-ca-islamic-umalqura-nu-arab' : 'en-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric' }, d);
  }
  function timeLabel(d, lng) {
    return fmt(lng === 'ar' ? 'ar-SA-u-ca-gregory-nu-arab' : 'en-US', { hour: 'numeric', minute: '2-digit', hour12: true }, d);
  }
  function rangeLabel(slot, lng) {
    var a = timeLabel(new Date(slot.start), lng), b = timeLabel(new Date(slot.end), lng);
    return lng === 'ar' ? a + ' – ' + b : a.toLowerCase().replace(' ', '') + ' – ' + b.toLowerCase().replace(' ', '');
  }

  // A line through the text, using combining characters so it also works inside a drop-down.
  function strike(text) { return Array.from(text).map(function (c) { return c === ' ' ? c : c + '̶'; }).join(''); }

  function renderSlotOptions() {
    if (!freeList) return;
    var lng = I18N.get();
    var keep = slotSelect.value;
    while (slotSelect.children.length > 1) slotSelect.removeChild(slotSelect.lastChild);   // options and day groups
    var group = null, lastDay = '';
    freeList.forEach(function (s) {
      var d = new Date(s.start);
      var day = dayLabel(d, lng);
      if (day !== lastDay) {
        group = document.createElement('optgroup');
        group.label = day + ' — ' + hijriLabel(d, lng);
        slotSelect.appendChild(group);
        lastDay = day;
      }
      var o = document.createElement('option');
      o.value = s.start;
      if (s.booked) {
        // A booked time stays in the list, struck through, lighter and not selectable.
        o.disabled = true;
        o.className = 'slot-booked';
        o.textContent = strike(rangeLabel(s, lng)) + ' ' + L('(محجوز)', '(booked)');
      } else {
        o.textContent = rangeLabel(s, lng);
      }
      group.appendChild(o);
    });
    slotSelect.value = keep;
    if (slotSelect.value !== keep) slotSelect.selectedIndex = 0;
    updateBook();
  }

  function loadSlots() {
    slotListMsg.textContent = L('جارٍ تحميل المواعيد المتاحة…', 'Loading the available times…');
    return fetch('/api/slots', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('slots'); return r.json(); })
      .then(function (d) {
        freeList = d.slots || [];
        slotListMsg.textContent = freeList.some(function (s) { return !s.booked; }) ? '' : L('لا توجد مواعيد متاحة حالياً. جرّب التقويم.', 'No times are available right now. Try the calendar.');
        renderSlotOptions();
      })
      .catch(function () {
        freeList = null;
        slotListMsg.textContent = L('تعذّر تحميل المواعيد. استخدم التقويم.', 'The times could not be loaded. Please use the calendar.');
      });
  }

  function setMode(next) {
    mode = next;
    panelCal.hidden = next !== 'cal';
    panelList.hidden = next !== 'list';
    modeCalBtn.setAttribute('aria-pressed', String(next === 'cal'));
    modeListBtn.setAttribute('aria-pressed', String(next === 'list'));
    show(bookError, '');
    if (next === 'list') loadSlots();
    updateBook();
  }
  modeCalBtn.addEventListener('click', function () { setMode('cal'); });
  modeListBtn.addEventListener('click', function () { setMode('list'); });
  slotSelect.addEventListener('change', function () { show(bookError, ''); updateBook(); });

  if (state.slot) slotInput.value = state.slot;
  slotInput.addEventListener('input', function () {
    state.slot = slotInput.value.trim() || null;
    state.slotAuto = false;
    state.slotStart = null; state.slotEnd = null;      // a typed time has no exact timestamp
    state.slotIdx = state.slot ? 0 : -1;
    save();
    updateBook();
  });
  function paintSlots() { renderSlotOptions(); }

  // Automatic check: while step 6 is open, ask the server whether the visitor's booking
  // has appeared in the office calendar. If the server is not there, the typed time still works.
  var calNote = document.getElementById('calFound');
  function pollBooking() {
    if (state.unlocked < 6 || state.unlocked > 6 || document.hidden) return;
    if (state.slot && state.slotAuto) return;
    // The booking must have been made after the visitor reached this step; start a fresh window
    // if the saved one is old (a tab left open for hours).
    if (!state.calSince || Date.now() - Date.parse(state.calSince) > 3 * 3600000) {
      state.calSince = new Date(Date.now() - 2 * 60000).toISOString();
      save();
    }
    if (!state.visitorId) return;        // only a registered visitor may ask the server about a booking
    fetch('/api/booking?since=' + encodeURIComponent(state.calSince), {
      cache: 'no-store',
      headers: { 'X-Visitor-Id': state.visitorId, 'X-Session-Key': state.sessionKey }
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.found) return;
        var when = new Date(d.start);
        var text = dayLabel(when, 'ar') + ' ' + timeLabel(when, 'ar');
        slotInput.value = text;
        state.slot = text; state.slotIdx = 0; state.slotAuto = true;
        state.slotStart = d.start; state.slotEnd = d.end || d.start;
        save(); updateBook();
        calNote.hidden = false;
      })
      .catch(function () { /* no server: the visitor types the time */ });
  }
  setInterval(pollBooking, 8000);

  var summaryEl = document.getElementById('summary');
  function paintSummary() {
    if (!booked || state.slotIdx < 0) return;
    var channelText = channelSel.options[channelSel.selectedIndex].textContent;
    summaryEl.textContent =
      L('الموعد: ', 'Appointment: ') + state.slot +
      '\n' + L('نوع اللقاء: ', 'Meeting type: ') + channelText +
      '\n' + L('المدة: ١٣ دقيقة', 'Duration: 13 minutes');
    // The permanent Google Meet room (sent by the server) is shown only for a Meet meeting.
    var meetRow = document.getElementById('meetRow'), meetA = document.getElementById('meetLink');
    var isMeet = channelSel.selectedIndex !== 2 && /^https:\/\/meet\.google\.com\/[a-z0-9-]+$/.test(state.meetLink || '');
    meetRow.hidden = !isMeet;
    if (isMeet) { meetA.href = state.meetLink; meetA.textContent = state.meetLink.replace('https://', ''); }
    // the private link to change or cancel this booking (sent by the server; shown only if it has the expected shape)
    var manageRow = document.getElementById('manageRow'), manageA = document.getElementById('manageLink');
    var hasManage = /^https:\/\/[A-Za-z0-9.-]+\/manage[?#]v=[a-f0-9]{16}&k=[A-Za-z0-9_-]{20,80}$/.test(state.manageLink || '');
    if (manageRow) { manageRow.hidden = !hasManage; if (hasManage) { manageA.href = state.manageLink; manageA.textContent = L('تغيير الموعد أو إلغاؤه', 'Change or cancel the appointment'); } }
  }

  function finishBooking() {
    booked = true;
    // Remember on this device that a booking was completed, and in which visit.
    try {
      // A typed time has no exact end: the card then opens a day later (the exact end is used whenever it is known).
      localStorage.setItem('bookedEnd', state.slotEnd || new Date(Date.now() + 24 * 3600000).toISOString());
    } catch (e) { /* storage blocked: the second-appointment card simply will not appear */ }
    paintSummary();
    preparePayment();
    if (typeof paintSecond === 'function') paintSecond();
    saveAppointmentNow();
    unlock(7);
  }

  // Saves the chosen appointment on the server (which also returns the Meet link). A failure is shown, with a retry button,
  // because without the saved appointment the booking is not in the office's sheet and no meeting link can be shown.
  var saveRetry = document.getElementById('saveRetry');
  function saveAppointmentNow() {
    var problem = document.getElementById('saveProblem');
    return saveStep('/api/appointment', {
      start: state.slotStart || '', end: state.slotEnd || '', slotText: state.slot || '',
      channel: channelSel.selectedIndex === 2 ? 'phone' : 'meet', source: mode === 'list' ? 'list' : 'calendar'
    }).then(function (res) {
      if (res && res.ok && res.body && res.body.ok) {
        show(problem, ''); saveRetry.hidden = true;
        if (res.body.meetLink || res.body.manageLink) { state.meetLink = res.body.meetLink || state.meetLink; state.manageLink = res.body.manageLink || ''; save(); paintSummary(); }
      } else {
        var code = res ? res.status + (res.body && res.body.error ? ' ' + res.body.error : '') : 'no visitor';
        show(problem, L('لم يُحفظ حجزك عندنا بعد، ولذلك لا يظهر رابط اللقاء. اضغط «أعد المحاولة». (رمز: ' + code + ')',
                        'Your booking has not been saved with us yet, so the meeting link is not shown. Press “Try again”. (code: ' + code + ')'));
        saveRetry.hidden = false;
      }
    });
  }
  saveRetry.addEventListener('click', function () { saveRetry.disabled = true; saveAppointmentNow().then(function () { saveRetry.disabled = false; }); });

  bookBtn.addEventListener('click', function () {
    if (mode !== 'list' || PREVIEW_PASS) { finishBooking(); return; }      // preview only: no server to book with
    // List mode: the server puts the appointment in the office calendar.
    var slot = freeList && freeList.filter(function (s) { return s.start === slotSelect.value; })[0];
    if (!slot) return;
    show(bookError, '');
    bookBtn.disabled = true;
    postAuth('/api/book', {
      start: slot.start,
      channel: channelSel.selectedIndex === 2 ? 'phone' : 'meet'
    }).then(function (res) {
      // "already": this visitor's booking is in the calendar (for example the first answer was lost); carry on with it
      var have = res.status === 409 && res.body && res.body.error === 'already' && res.body.start;
      if ((res.status === 200 && res.body.ok) || have) {
        if (have && !res.body.end) res.body.end = new Date(Date.parse(res.body.start) + 13 * 60000).toISOString();
        var when = new Date(res.body.start);
        state.slot = dayLabel(when, 'ar') + ' ' + timeLabel(when, 'ar');
        state.slotIdx = 0; state.slotAuto = true;
        state.slotStart = res.body.start; state.slotEnd = res.body.end;
        try { localStorage.setItem('bookedEnd', res.body.end); } catch (err) { /* storage blocked */ }
        save();
        finishBooking();
      } else if (res.status === 409) {
        show(bookError, L('حُجز هذا الموعد قبل لحظات. اختر موعداً آخر.', 'That time was just taken. Please choose another.'));
        slotSelect.selectedIndex = 0;
        loadSlots();
      } else if (res.status === 429) {
        show(bookError, L('محاولات كثيرة خلال وقت قصير. انتظر دقيقة ثم أعد المحاولة.', 'Too many attempts in a short time. Please wait a minute and try again.'));
      } else if (res.status === 401) {
        show(bookError, L('انتهت جلستك. أعد تحميل الصفحة وأدخل بياناتك من جديد.', 'Your session has ended. Please reload the page and enter your details again.'));
      } else if (res.status === 0) {
        show(bookError, L('تعذّر الاتصال. جرّب التقويم أو أعد المحاولة.', 'Could not connect. Please try the calendar or try again.'));
      } else {
        show(bookError, L('تعذّر تثبيت الموعد الآن. جرّب التقويم أو أعد المحاولة.', 'The appointment could not be saved right now. Please try the calendar or try again.'));
      }
    }).then(updateBook);
  });

  // ---------- station 7: bank transfer details with copy buttons ----------
  var copyMsg = document.getElementById('copyMsg');
  var payRef = document.getElementById('payRef');
  var receiptLink = document.getElementById('sendReceipt');

  // The visitor may upload the transfer receipt instead of sending it by WhatsApp.
  var receiptInput = document.getElementById('receiptInput');
  var receiptStatus = document.getElementById('receiptStatus');
  var receiptPhase = '';         // kept so the text can be repainted in the other language
  var RECEIPT_TEXT = {
    type: function () { return L('الصيغ المسموحة: PDF وJPG وPNG.', 'Allowed: PDF, JPG and PNG.'); },
    size: function () { return L('حجم الملف غير مناسب (الحد ' + digits(MAX_FILE_MB) + ' م.ب).', 'The file size is not suitable (limit ' + MAX_FILE_MB + ' MB).'); },
    busy: function () { return L('جارٍ رفع الإيصال…', 'Uploading the receipt…'); },
    content: function () { return L('محتوى الملف لا يطابق نوعه.', 'The file content does not match its type.'); },
    ok: function () { return L('تم رفع الإيصال ✓ سنراجعه ونؤكد حجزك.', 'Receipt uploaded ✓ We will review it and confirm your booking.'); },
    fail: function () { return L('تعذّر رفع الإيصال. أرسله عبر واتساب.', 'The receipt could not be uploaded. Please send it via WhatsApp.'); }
  };
  function setReceiptStatus(phase) { receiptPhase = phase; receiptStatus.textContent = phase ? RECEIPT_TEXT[phase]() : ''; }
  receiptInput.addEventListener('change', function () {
    var file = receiptInput.files[0];
    receiptInput.value = '';
    if (!file) return;
    var magic = DOC_TYPES[extOf(file.name)];
    if (!magic || extOf(file.name) === 'docx') { setReceiptStatus('type'); return; }
    if (file.size === 0 || file.size > MAX_FILE_MB * MB) { setReceiptStatus('size'); return; }
    setReceiptStatus('busy');
    readHead(file).then(function (head) {
      if (!(head.length >= magic.length && magic.every(function (b, i) { return head[i] === b; }))) { setReceiptStatus('content'); return; }
      uploading = true;
      return uploadFile('receipt', file, file.name).then(function (res) { uploading = false; setReceiptStatus(res.ok ? 'ok' : 'fail'); });
    });
  });

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy') ? resolve() : reject(); }
      catch (e) { reject(e); }
      document.body.removeChild(ta);
    });
  }

  // Shows "Copied ✓" on the button for a moment, then restores its label in the current language.
  function flash(btn, ok) {
    btn.textContent = ok ? L('تم النسخ ✓', 'Copied ✓') : L('تعذّر النسخ', 'Copy failed');
    copyMsg.textContent = ok ? L('تم النسخ.', 'Copied.') : L('تعذّر النسخ، انسخ النص يدوياً.', 'Copy failed, please copy the text manually.');
    window.setTimeout(function () {
      var ar = btn.getAttribute('data-ar') || btn.textContent;
      btn.innerHTML = L(ar, btn.getAttribute('data-en') || ar);
      copyMsg.textContent = '';
    }, 1800);
  }

  var extraNote = document.getElementById('extraNote');

  // Reminder preference: for each method (WhatsApp, phone call, email) the visitor picks
  // how long before the appointment, as a number plus minutes, hours or days.
  // Each method can have several times (at most MAX_REMINDERS).
  var MAX_REMINDERS = 5;
  var remItems = Array.prototype.slice.call(document.querySelectorAll('.rem-item'));
  var remPreview = document.getElementById('remPreview');
  var remEmailHint = document.getElementById('remEmailHint');
  var UNITS = {
    ar: { one: { day: 'يوم', hour: 'ساعة', minute: 'دقيقة' },
          many: { day: 'أيام', hour: 'ساعات', minute: 'دقائق' } },
    en: { one: { day: 'day', hour: 'hour', minute: 'minute' },
          many: { day: 'days', hour: 'hours', minute: 'minutes' } }
  };
  var METHODS = {
    ar: { whatsapp: 'رسالة واتساب', call: 'اتصال هاتفي', email: 'بريد إلكتروني' },
    en: { whatsapp: 'WhatsApp message', call: 'phone call', email: 'email' }
  };

  // lng: 'ar' or 'en'
  function rowText(row, lng) {
    var n = parseInt(row.querySelector('.rem-input').value, 10);
    if (!isFinite(n) || n <= 0) return '';
    var unit = row.querySelector('.rem-unit').value;   // minute | hour | day
    if (lng === 'ar') {
      return n === 1 ? UNITS.ar.one[unit] : (arDigits(n) + ' ' + (n <= 10 ? UNITS.ar.many[unit] : UNITS.ar.one[unit]));
    }
    return n + ' ' + (n === 1 ? UNITS.en.one[unit] : UNITS.en.many[unit]);
  }
  // The ticked methods that also have at least one time, e.g. [{ method: 'call', times: ['15 minutes', '1 hour'] }]
  function reminderPairs(lng) {
    var out = [];
    remItems.forEach(function (item) {
      if (!item.querySelector('.rem-method').checked) return;
      var times = [];
      Array.prototype.forEach.call(item.querySelectorAll('.rem-row'), function (row) {
        var t = rowText(row, lng);
        if (t) times.push(t);
      });
      if (times.length) out.push({ method: item.dataset.method, times: times });
    });
    return out;
  }

  // The visitor's reminder choices as numbers the server can use: [{ method, minutes }]
  function reminderList() {
    var mult = { minute: 1, hour: 60, day: 1440 }, out = [];
    remItems.forEach(function (item) {
      if (!item.querySelector('.rem-method').checked) return;
      Array.prototype.forEach.call(item.querySelectorAll('.rem-row'), function (row) {
        var n = parseInt(row.querySelector('.rem-input').value, 10);
        if (isFinite(n) && n > 0) out.push({ method: item.dataset.method, minutes: n * (mult[row.querySelector('.rem-unit').value] || 1) });
      });
    });
    return out;
  }
  // Saved when the visitor leaves the confirmation step (the server sends the WhatsApp ones at the right time).
  document.querySelector('button.next[data-unlock="8"]').addEventListener('click', function () {
    saveStep('/api/reminders', { items: reminderList() });
  });

  function updateReminder() {
    remItems.forEach(function (item) {
      var on = item.querySelector('.rem-method').checked;
      var rows = item.querySelectorAll('.rem-row');
      item.classList.toggle('off', !on);
      Array.prototype.forEach.call(rows, function (row) {
        row.querySelector('.rem-input').disabled = !on;
        row.querySelector('.rem-unit').disabled = !on;
        row.querySelector('.rem-remove').hidden = rows.length === 1;
      });
      item.querySelector('.rem-add').disabled = !on || rows.length >= MAX_REMINDERS;
    });
    // The office message is always in Arabic.
    state.reminders = reminderPairs('ar').map(function (p) { return METHODS.ar[p.method] + ': ' + p.times.join('، '); });
    save();
    // An email reminder needs an email address; it is entered in the details step.
    var emailOn = document.querySelector('.rem-item[data-method="email"] .rem-method').checked;
    var needsEmail = emailOn && !dataForm.elements.email.value.trim();
    remEmailHint.hidden = !needsEmail;
    remEmailHint.textContent = needsEmail
      ? L('لم تُدخل بريدك الإلكتروني في خطوة «بياناتك». أضفه هناك لنرسل لك التذكير بالبريد.',
          'You did not enter your email in the “Your details” step. Add it there so we can email you the reminder.')
      : '';
    var lng = I18N.get();
    var pairs = reminderPairs(lng);
    if (!pairs.length) {
      remPreview.textContent = L('اتركها فارغة إن لم تحتج إلى تذكير خاص.', 'Leave it empty if you do not need a special reminder.');
    } else {
      var parts = pairs.map(function (p) { return METHODS[lng][p.method] + ' — ' + p.times.join(L('، ', ', ')); });
      remPreview.textContent = L('سنذكّرك قبل الموعد: ', 'We will remind you before the appointment: ') + parts.join(L('؛ ', '; ')) + '.';
    }
    buildReceiptLink();
  }

  remItems.forEach(function (item) {
    var rowsBox = item.querySelector('.rem-rows');
    item.querySelector('.rem-method').addEventListener('change', updateReminder);
    rowsBox.addEventListener('change', function (e) {
      if (e.target.classList.contains('rem-unit')) updateReminder();
    });
    rowsBox.addEventListener('input', function (e) {
      var input = e.target;
      if (!input.classList.contains('rem-input')) return;
      // keep whole, non-negative numbers only
      if (input.value !== '' && (isNaN(parseInt(input.value, 10)) || parseInt(input.value, 10) < 0)) input.value = '';
      updateReminder();
    });
    rowsBox.addEventListener('click', function (e) {
      if (!e.target.classList.contains('rem-remove')) return;
      var row = e.target.closest('.rem-row');
      if (row && rowsBox.querySelectorAll('.rem-row').length > 1) row.parentNode.removeChild(row);
      updateReminder();
    });
    item.querySelector('.rem-add').addEventListener('click', function () {
      var rows = rowsBox.querySelectorAll('.rem-row');
      if (rows.length >= MAX_REMINDERS) return;
      var copy = rows[0].cloneNode(true);
      copy.querySelector('.rem-input').value = '';
      copy.querySelector('.rem-unit').value = 'minute';
      rowsBox.appendChild(copy);
      updateReminder();
      copy.querySelector('.rem-input').focus();
    });
  });

  // Builds the WhatsApp message the visitor can send with the receipt.
  // It goes to the office, so it is always written in Arabic. The extra note is
  // included (shortened) so a deletion request or extra information reaches the
  // office; the visitor sees the whole message before sending.
  function buildReceiptLink() {
    var mobile = dataForm.elements.mobile.value.trim();
    var name = dataForm.elements.fullname.value.trim();
    var msg = 'السلام عليكم، هذا إيصال تحويل رسم تأكيد الحجز (١٠٠ ريال).' +
      (name ? '\nالاسم: ' + name : '') +
      (mobile ? '\nالجوال: ' + mobile : '') +
      (state.slot ? '\nالموعد: ' + state.slot : '') +
      (state.reminders && state.reminders.length ? '\nالتذكير قبل الموعد:\n' +
        state.reminders.map(function (t) { return '- ' + t; }).join('\n') : '') +
      (state.reminders && state.reminders.join(' ').indexOf('بريد') >= 0 && dataForm.elements.email.value.trim()
        ? '\nالبريد الإلكتروني: ' + dataForm.elements.email.value.trim() : '');
    receiptLink.href = 'https://wa.me/966532808836?text=' + encodeURIComponent(msg);
  }

  function paintPayRef() {
    var mobile = dataForm.elements.mobile.value.trim();
    payRef.textContent = mobile || L('رقم جوالك', 'Your mobile number');
    payRef.dataset.copy = mobile;
  }
  function preparePayment() {
    paintPayRef();
    buildReceiptLink();
  }

  // The "any other information" note at the very end has its own WhatsApp button.
  // It goes to the office, so it is always written in Arabic; the visitor reads the
  // whole message in WhatsApp before sending. Long notes are shortened to keep the link valid.
  var extraError = document.getElementById('extraError');
  extraNote.addEventListener('input', function () { extraNote.removeAttribute('aria-invalid'); });
  document.getElementById('extraSend').addEventListener('click', function () {
    var note = extraNote.value.trim();
    if (!note) {
      extraNote.setAttribute('aria-invalid', 'true');
      show(extraError, L('اكتب معلومتك أولاً.', 'Please write your information first.'));
      return;
    }
    show(extraError, '');
    saveStep('/api/extra', { note: note });
    if (note.length > 500) note = note.slice(0, 500) + '…';
    var mobile = dataForm.elements.mobile.value.trim();
    var name = dataForm.elements.fullname.value.trim();
    var msg = 'السلام عليكم، لديّ معلومة بخصوص حجزي:' +
      (name ? '\nالاسم: ' + name : '') +
      (mobile ? '\nالجوال: ' + mobile : '') +
      (state.slot ? '\nالموعد: ' + state.slot : '') +
      '\nالمعلومة: ' + note;
    window.open('https://wa.me/966532808836?text=' + encodeURIComponent(msg), '_blank', 'noopener');
  });

  // Value to copy for a row, in the current language when a translation exists.
  function copyValue(el) {
    if (I18N.get() === 'en' && el.dataset.copyEn) return el.dataset.copyEn;
    return el.dataset.copy || '';
  }

  document.querySelectorAll('.pay-row .copy').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var value = copyValue(btn.parentNode.querySelector('.pay-value'));
      if (!value) { copyMsg.textContent = L('لا توجد قيمة للنسخ.', 'Nothing to copy.'); return; }
      copyText(value).then(function () { flash(btn, true); }, function () { flash(btn, false); });
    });
  });

  document.getElementById('copyAll').addEventListener('click', function () {
    var btn = this;
    var rows = document.querySelectorAll('.pay-row');
    var lines = Array.prototype.map.call(rows, function (row) {
      var label = row.querySelector('.pay-label').textContent;
      var valueEl = row.querySelector('.pay-value');
      return label + ': ' + (copyValue(valueEl) || valueEl.textContent);
    });
    copyText(lines.join('\n')).then(function () { flash(btn, true); }, function () { flash(btn, false); });
  });

  // ---------- emergency button ----------
  var em = document.getElementById('emBtn');
  var panel = document.getElementById('emPanel');
  em.addEventListener('click', function () {
    panel.hidden = !panel.hidden;
    em.setAttribute('aria-expanded', String(!panel.hidden));
  });
  function closeEmergency() { panel.hidden = true; em.setAttribute('aria-expanded', 'false'); }
  document.addEventListener('click', function (e) { if (!document.getElementById('emergency').contains(e.target)) closeEmergency(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeEmergency(); });

  // ---------- gift: optional recipient details at the end of the page ----------
  // The visitor sends the invitation from their own WhatsApp; nothing is stored.
  var giftToggle = document.getElementById('giftToggle');
  var giftBox = document.getElementById('giftBox');
  var giftName = document.getElementById('giftName');
  var giftMobile = document.getElementById('giftMobile');
  var giftEmail = document.getElementById('giftEmail');
  var giftCompany = document.getElementById('giftCompany');
  var giftError = document.getElementById('giftError');
  var giftMsg = document.getElementById('giftMsg');
  var pageUrl = location.origin + location.pathname;

  giftToggle.addEventListener('change', function () {
    giftBox.hidden = !giftToggle.checked;
    giftToggle.setAttribute('aria-expanded', String(giftToggle.checked));
    if (giftToggle.checked) giftName.focus();
  });
  giftBox.addEventListener('input', function (e) {
    if (e.target && e.target.removeAttribute) e.target.removeAttribute('aria-invalid');
  });

  // Turns 05XXXXXXXX / 5XXXXXXXX / +9665XXXXXXXX into 9665XXXXXXXX, or '' if invalid.
  function toSaudiMobile(raw) {
    var d = String(raw).replace(/[^0-9]/g, '');
    if (d.indexOf('00966') === 0) d = d.slice(2);
    if (d.indexOf('966') !== 0) {
      if (d.indexOf('05') === 0) d = '966' + d.slice(1);
      else if (d.length === 9 && d.charAt(0) === '5') d = '966' + d;
    }
    return /^9665[0-9]{8}$/.test(d) ? d : '';
  }

  document.getElementById('giftSend').addEventListener('click', function () {
    var missing = [];
    if (!giftName.value.trim()) missing.push({ el: giftName, name: L('اسم المُهدى إليه', 'Recipient’s name') });
    var mobile = toSaudiMobile(giftMobile.value);
    if (!mobile) missing.push({ el: giftMobile, name: L('جوال المُهدى إليه (رقم سعودي صحيح)', 'Recipient’s mobile (a valid Saudi number)') });
    var email = giftEmail.value.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) missing.push({ el: giftEmail, name: L('البريد الإلكتروني (صيغة غير صحيحة)', 'Email (invalid format)') });
    if (reportMissing(giftBox, giftError, missing)) return;
    saveStep('/api/gift', { name: giftName.value, mobile: giftMobile.value, email: giftEmail.value, company: giftCompany.value });
    var who = giftName.value.trim();
    var company = giftCompany.value.trim();
    if (company) who += L(' (' + company + ')', ' (' + company + ')');
    var text = L(
      'السلام عليكم ' + who + '، أُهديك صفحة حجز لقاء مع مكتب المحامي محمد بن غازي السليماني (لقاء مدته ١٣ دقيقة): ' + pageUrl,
      'Hello ' + who + ', I am gifting you a page to book a meeting with the Office of Attorney Mohammed G. Al-Sulimani (a 13-minute meeting): ' + pageUrl
    );
    window.open('https://wa.me/' + mobile + '?text=' + encodeURIComponent(text), '_blank', 'noopener');
    giftMsg.textContent = L('فُتح واتساب برسالة الإهداء، اضغط إرسال لإتمامها.', 'WhatsApp opened with the gift message; press send to complete it.');
  });

  document.getElementById('giftBtn').addEventListener('click', function () {
    if (navigator.share) { navigator.share({ title: L('صفحة الحجز', 'Booking page'), url: pageUrl }).catch(function () {}); return; }
    copyText(pageUrl).then(function () { giftMsg.textContent = L('تم نسخ الرابط.', 'Link copied.'); },
                           function () { giftMsg.textContent = L('تعذّر النسخ، انسخ الرابط من شريط العنوان.', 'Copy failed, please copy the link from the address bar.'); });
  });

  // ---------- language change: repaint everything the script writes ----------
  onLangChange(function () {
    render();
    paintSlots();
    paintSummary();
    paintPayRef();
    updateReminder();
    recorders.forEach(function (r) { r.paint(); });
    videos.forEach(function (v) { v.paint(); });
    paintDocs();
    if (typeof paintSecond === 'function') paintSecond();
    setUploadStatus(uploadPhase);
    setReceiptStatus(receiptPhase);
    copyMsg.textContent = '';
    giftMsg.textContent = '';
    [document.getElementById('formError'), document.getElementById('topicError'), giftError, extraError].forEach(function (el) {
      show(el, '');
    });
  });

  // ---------- second appointment: shown when the visitor comes back ----------
  // A visit is counted once per browser session. The "book your second appointment" card
  // appears only on a LATER visit by someone who completed a booking before.
  // Adding ?second=1 to the address shows it for testing.
  var secondBox = document.getElementById('secondBooking');
  var returning = /[?&]second=1\b/.test(location.search);
  try {
    var visits = parseInt(localStorage.getItem('visits') || '0', 10) || 0;
    if (!sessionStorage.getItem('counted')) {
      visits += 1;
      localStorage.setItem('visits', String(visits));
      sessionStorage.setItem('counted', '1');
    }
    var firstEnd = Date.parse(localStorage.getItem('bookedEnd') || '');
    // The card opens only when the first appointment has ended. A visit alone never opens it.
    if (isFinite(firstEnd) && Date.now() > firstEnd) returning = true;
  } catch (e) { /* storage blocked: treat as a first visit */ }
  // The card is hidden until the first appointment has ended (the server checks the same rule again when it is used).
  var secondBtn = document.getElementById('secondBtn');
  function paintSecond() {
    secondBox.hidden = !returning;   // not shown at all until the first appointment has ended
    secondBox.classList.toggle('locked', !returning);
    secondBox.setAttribute('aria-disabled', String(!returning));
    secondBtn.disabled = !returning;
    document.getElementById('secondLock').hidden = returning;
    // Tell the visitor when it will open (the end of the first appointment), if that time is known.
    var when = document.getElementById('secondWhen');
    var end = null;
    try { end = Date.parse(localStorage.getItem('bookedEnd') || ''); } catch (e) { end = null; }
    if (!returning && end && isFinite(end)) {
      var d = new Date(end);
      when.textContent = L('يُفتح بعد ', 'Opens after ') + dayLabel(d, I18N.get()) + ' ' + timeLabel(d, I18N.get());
      when.hidden = false;
    } else { when.hidden = true; }
  }
  paintSecond();
  // The card also opens while the page stays open: as soon as the end of the first appointment has passed.
  setInterval(function () {
    if (returning) return;
    try {
      var end = Date.parse(localStorage.getItem('bookedEnd') || '');
      if (isFinite(end) && Date.now() > end) returning = true;
    } catch (e) { /* storage blocked */ }
    paintSecond();
  }, 20000);

  // A returning visitor skips the opening and the welcome video and goes straight to the details step.
  secondBtn.addEventListener('click', function () {
    if (!returning) return;
    state.second = true; state.feedbackDone = false; save();
    unlock(3);
  });

  render();
  paintSlots();
  paintPayRef();
  updateReminder();
  paintDocs();
})();
