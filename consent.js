/* ==========================================================================
   GiftPass v3 — consent.js  (minimal privacy preference bar)
   Stores the visitor's analytics choice in localStorage and updates Google
   Analytics Consent Mode v2 (window.gtag). GA4 itself only loads on the
   production hostname (see the snippet in each page's <head>).
   Choice values: 'granted' | 'denied'. No choice yet -> the bar stays open.
   ========================================================================== */
(function () {
  'use strict';
  var KEY = 'giftpass.consent.v1';

  function getChoice() {
    try { return window.localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function applyConsent(choice) {
    if (typeof window.gtag !== 'function') return;
    window.gtag('consent', 'update', {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: choice === 'granted' ? 'granted' : 'denied'
    });
  }
  function setChoice(choice) {
    try { window.localStorage.setItem(KEY, choice); } catch (e) { /* storage unavailable */ }
    applyConsent(choice);
    paint();
    try { window.dispatchEvent(new CustomEvent('giftpass:consent', { detail: choice })); } catch (e) { /* ignore */ }
  }
  var offsetFrame = 0;
  function syncBodyOffset() {
    var bar = document.getElementById('consent-bar');
    if (!bar) return;
    if (bar.hidden) {
      document.body.style.paddingBottom = '';
      document.documentElement.style.setProperty('--consent-h', '0px');
      return;
    }
    var h = Math.ceil(bar.getBoundingClientRect().height);
    document.body.style.paddingBottom = h > 0 ? h + 'px' : '';
    document.documentElement.style.setProperty('--consent-h', h > 0 ? h + 'px' : '0px');
  }
  function scheduleOffset() {
    if (offsetFrame) return;
    offsetFrame = window.requestAnimationFrame(function () { offsetFrame = 0; syncBodyOffset(); });
  }
  function paint() {
    var bar = document.getElementById('consent-bar');
    if (!bar) return;
    var choice = getChoice();
    bar.hidden = !!choice;
    var acc = document.getElementById('consent-accept');
    var dec = document.getElementById('consent-decline');
    if (acc) acc.setAttribute('aria-pressed', choice === 'granted' ? 'true' : 'false');
    if (dec) dec.setAttribute('aria-pressed', choice === 'denied' ? 'true' : 'false');
    syncBodyOffset();
  }
  function init() {
    var bar = document.getElementById('consent-bar');
    if (!bar) return;
    paint();
    var acc = document.getElementById('consent-accept');
    var dec = document.getElementById('consent-decline');
    if (acc) acc.addEventListener('click', function () { setChoice('granted'); });
    if (dec) dec.addEventListener('click', function () { setChoice('denied'); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-open-consent]'), function (btn) {
      btn.addEventListener('click', function (e) { e.preventDefault(); bar.hidden = false; syncBodyOffset(); });
    });
    window.addEventListener('resize', scheduleOffset);
    window.addEventListener('orientationchange', scheduleOffset);
    if (typeof ResizeObserver === 'function') {
      try { new ResizeObserver(scheduleOffset).observe(bar); } catch (e) { /* ignore */ }
    }
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
      document.fonts.ready.then(scheduleOffset);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.__gpConsent = { getChoice: getChoice, setChoice: setChoice };
})();
