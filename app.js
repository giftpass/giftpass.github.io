/* ==========================================================================
   GiftPass — app.js
   Pure vanilla JS. No dependencies. No network calls. Nothing leaves the page.
   ========================================================================== */
(() => {
  'use strict';

  const root = document.documentElement;
  const $ = (sel, r = document) => r.querySelector(sel);
  const $$ = (sel, r = document) => Array.from(r.querySelectorAll(sel));

  /* ---------- Sample copy per template ---------- */
  const DEFAULTS = {
    boarding: {
      passenger: 'Sophia Bennett',
      fromCode: 'JFK', fromCity: 'New York',
      toCode: 'CDG', toCity: 'Paris',
      depDate: '2026-06-14',
      flightNo: 'GP 0626',
      seat: '1A', gate: 'G7',
      whisper: 'Pack your bags, my love — we leave Friday. ✈',
      from: '— Alex'
    },
    concert: {
      artist: 'The Midnight Hours',
      venue: 'Beacon Theatre', city: 'New York, NY',
      eventDate: '2026-08-22', eventTime: '20:00',
      seat: 'Orch C · Row 4 · Seat 12',
      message: 'Clear your calendar — you are going to see them live.',
      from: '— Alex'
    },
    hotel: {
      guest: 'Sophia Bennett',
      hotel: 'The Rosewood Cove', location: 'Big Sur, California',
      checkin: '2026-09-18', checkout: '2026-09-20',
      room: 'Oceanview Suite',
      perks: 'Champagne on arrival, Spa credit, Late checkout',
      message: 'Two nights of nothing but sea air, slow mornings and you.',
      from: '— Alex'
    }
  };

  const TEMPLATE_META = {
    boarding: { name: 'Vintage Boarding Pass', short: 'Boarding Pass' },
    concert: { name: 'Live Concert Reveal', short: 'Concert Reveal' },
    hotel: { name: 'Weekend Getaway Voucher', short: 'Getaway Voucher' }
  };
  const THEME_META = {
    midnight: 'Midnight Gold',
    ivory: 'Ivory Cream',
    navy: 'Classic Navy',
    rose: 'Rose Champagne'
  };

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const state = JSON.parse(JSON.stringify(DEFAULTS));
  let watermarkOn = true;

  /* ---------- Date helpers (no timezone drift) ---------- */
  function parseISO(iso) {
    if (!iso) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso));
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    const dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    return dt;
  }
  function fmtTime(hhmm) {
    if (!hhmm) return '—';
    const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm));
    if (!m) return String(hhmm);
    let h = +m[1];
    const mm = m[2];
    const ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return `${h}:${mm} ${ap}`;
  }
  function alnum(s) { return String(s || '').replace(/[^A-Za-z0-9]/g, ''); }

  /* ---------- Derived display values ---------- */
  function derive() {
    const b = state.boarding, c = state.concert, h = state.hotel;
    const bd = parseISO(b.depDate);
    const cd = parseISO(c.eventDate);
    const ci = parseISO(h.checkin), co = parseISO(h.checkout);

    const boarding = {
      depDateMain: bd ? `${MONTHS[bd.getMonth()]} ${bd.getDate()}, ${bd.getFullYear()}` : 'Date to come',
      depDay: bd ? DAYS[bd.getDay()] : '',
      serial: (alnum(b.flightNo).slice(-4) || '0000').toUpperCase()
    };

    let nights = null;
    let hotelDates = 'Dates to come';
    if (ci && co) {
      const a = Date.UTC(ci.getFullYear(), ci.getMonth(), ci.getDate());
      const z = Date.UTC(co.getFullYear(), co.getMonth(), co.getDate());
      nights = Math.round((z - a) / 86400000);
      if (ci.getFullYear() === co.getFullYear()) {
        hotelDates = (ci.getMonth() === co.getMonth())
          ? `${MONTHS[ci.getMonth()]} ${ci.getDate()} – ${co.getDate()}, ${co.getFullYear()}`
          : `${MONTHS[ci.getMonth()]} ${ci.getDate()} – ${MONTHS[co.getMonth()]} ${co.getDate()}, ${co.getFullYear()}`;
      } else {
        hotelDates = `${MONTHS[ci.getMonth()]} ${ci.getDate()}, ${ci.getFullYear()} – ${MONTHS[co.getMonth()]} ${co.getDate()}, ${co.getFullYear()}`;
      }
    } else if (ci) {
      hotelDates = `${MONTHS[ci.getMonth()]} ${ci.getDate()}, ${ci.getFullYear()}`;
    }
    let nightsLabel = 'A little escape';
    if (nights !== null) {
      if (nights > 0) nightsLabel = `${nights} night${nights === 1 ? '' : 's'}`;
      else if (nights === 0) nightsLabel = 'A day escape';
    }

    const concert = {
      date: cd ? `${DAYS_SHORT[cd.getDay()]}, ${MONTHS[cd.getMonth()]} ${cd.getDate()}, ${cd.getFullYear()}` : 'Date to come',
      time: fmtTime(c.eventTime),
      year: cd ? String(cd.getFullYear()) : '—',
      serial: cd ? `${String(cd.getMonth() + 1).padStart(2, '0')}${String(cd.getDate()).padStart(2, '0')}` : '0000'
    };

    return { boarding, concert, hotel: { dates: hotelDates, nights: nightsLabel } };
  }

  function resolve(key, derived) {
    const parts = key.split('.');
    const group = parts[0], field = parts[1];
    if (derived[group] && Object.prototype.hasOwnProperty.call(derived[group], field)) {
      const v = derived[group][field];
      return v === '' ? '—' : v;
    }
    const raw = state[group] && state[group][field] !== undefined ? String(state[group][field]).trim() : '';
    return raw || '—';
  }

  /* ---------- Deterministic decorative QR + barcode ---------- */
  function hashString(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function renderQR(el, seedText) {
    if (!el) return;
    const size = 25, quiet = 2, total = size + quiet * 2;
    const rnd = mulberry32(hashString(seedText || 'giftpass'));
    const mat = Array.from({ length: size }, () => new Array(size).fill(0));
    const finder = (ox, oy) => {
      for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
        const border = x === 0 || x === 6 || y === 0 || y === 6;
        const core = x >= 2 && x <= 4 && y >= 2 && y <= 4;
        mat[oy + y][ox + x] = (border || core) ? 1 : 0;
      }
    };
    finder(0, 0); finder(size - 7, 0); finder(0, size - 7);
    for (let i = 8; i < size - 8; i += 2) { mat[6][i] = 1; mat[i][6] = 1; }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const inFinder = (x < 8 && y < 8) || (x >= size - 8 && y < 8) || (x < 8 && y >= size - 8);
      if (inFinder) continue;
      mat[y][x] = rnd() < 0.46 ? 1 : 0;
    }
    let rects = '';
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (mat[y][x]) rects += `<rect x="${x + quiet}" y="${y + quiet}" width="1" height="1"/>`;
    }
    el.innerHTML = `<svg viewBox="0 0 ${total} ${total}" role="img" aria-label="Decorative code — not scannable" shape-rendering="crispEdges" fill="currentColor">${rects}</svg>`;
  }
  function renderBarcode(el, seedText) {
    if (!el) return;
    const rnd = mulberry32(hashString(seedText || 'giftpass'));
    let x = 0, rects = '';
    while (x < 118) {
      const w = 1 + Math.floor(rnd() * 3);
      const gap = 1 + Math.floor(rnd() * 2);
      if (x + w > 119) break;
      rects += `<rect x="${x}" y="0" width="${w}" height="26"/>`;
      x += w + gap;
    }
    el.innerHTML = `<svg viewBox="0 0 120 26" preserveAspectRatio="none" aria-hidden="true" fill="currentColor">${rects}</svg>`;
  }

  /* ---------- Serrated edges on the concert ticket (clip-path polygon) ---------- */
  function setupConcertClip() {
    const el = $('.ticket-concert');
    if (!el) return;
    const w = 720, h = 440, half = 8, depth = 8;
    const pts = [`0px ${depth}px`];
    let up = true;
    for (let x = half; x < w; x += half) {
      pts.push(`${x}px ${up ? 0 : depth}px`);
      up = !up;
    }
    pts.push(`${w}px ${depth}px`);
    pts.push(`${w}px ${h - depth}px`);
    up = true;
    for (let x = w - half; x >= 0; x -= half) {
      pts.push(`${x}px ${up ? h : h - depth}px`);
      up = !up;
    }
    el.style.clipPath = `polygon(${pts.join(', ')})`;
    el.style.webkitClipPath = `polygon(${pts.join(', ')})`;
  }

  /* ---------- Render the live preview ---------- */
  function render() {
    const d = derive();

    $$('[data-bind]').forEach(el => {
      el.textContent = resolve(el.dataset.bind, d);
    });

    $$('[data-counter-for]').forEach(el => {
      const input = document.getElementById(el.dataset.counterFor);
      if (input) el.textContent = `${input.value.length} / ${input.maxLength}`;
    });

    const perksEl = $('#hotel-perks');
    const perksRow = $('.th-perks-row');
    const perks = state.hotel.perks.split(/[,\n]/).map(s => s.trim()).filter(Boolean).slice(0, 7);
    perksEl.innerHTML = '';
    if (perks.length) {
      if (perksRow) perksRow.hidden = false;
      perks.forEach(p => {
        const li = document.createElement('li');
        li.textContent = p;
        perksEl.appendChild(li);
      });
    } else if (perksRow) {
      perksRow.hidden = true;
    }

    renderQR($('#qr-boarding'), JSON.stringify(state.boarding));
    renderBarcode($('#barcode-boarding'), JSON.stringify(state.boarding) + d.boarding.serial);
    renderBarcode($('#barcode-concert'), JSON.stringify(state.concert) + d.concert.serial);

    updateChrome();
  }

  function updateChrome() {
    const tpl = root.dataset.template;
    const theme = root.dataset.theme;
    const page = root.dataset.page;
    const layout = root.dataset.layout;

    const summary = $('#editor-summary');
    if (summary) summary.textContent = `${TEMPLATE_META[tpl].name} · ${THEME_META[theme]}`;

    const sizeLabel = $('#sheet-size-label');
    if (sizeLabel) sizeLabel.textContent = page === 'a4' ? 'A4 · 210 × 297 MM' : 'US LETTER · 8.5 × 11 IN';

    const layoutLabel = $('#sheet-layout-label');
    if (layoutLabel) layoutLabel.textContent = layout === 'envelope'
      ? 'TICKET + FOLDING ENVELOPE · PRINT AT 100%'
      : 'SINGLE FRAMED TICKET · PRINT AT 100%';

    const stageState = $('#stage-state');
    if (stageState) stageState.textContent = watermarkOn ? 'PREVIEW · WATERMARK ON' : 'CLEAN PREVIEW · WATERMARK OFF';

    const swState = $('#wm-switch-state');
    if (swState) swState.textContent = watermarkOn ? 'ON' : 'OFF';
  }

  /* ---------- Form hydration & events ---------- */
  function hydrateInputs() {
    $$('[data-model]').forEach(input => {
      const [g, f] = input.dataset.model.split('.');
      if (state[g] && state[g][f] !== undefined) input.value = state[g][f];
    });
  }

  function setWatermark(on) {
    watermarkOn = !!on;
    root.dataset.watermark = watermarkOn ? 'on' : 'off';
    const toggle = $('#watermark-toggle');
    if (toggle) toggle.checked = !watermarkOn;
    updateChrome();
  }

  function updatePageRule() {
    const rule = $('#page-rule');
    if (!rule) return;
    rule.textContent = root.dataset.page === 'a4'
      ? '@page { size: 210mm 297mm; margin: 0; }'
      : '@page { size: 8.5in 11in; margin: 0; }';
  }

  /* ---------- Fit the paper sheet into the preview stage ---------- */
  function fitPreview() {
    const stage = $('#preview');
    if (!stage) return;
    const isMobile = window.matchMedia('(max-width: 980px)').matches;
    const cs = getComputedStyle(stage);
    const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const availW = Math.max(200, stage.clientWidth - padX);
    const pw = parseFloat(getComputedStyle(root).getPropertyValue('--paper-w'));
    const ph = parseFloat(getComputedStyle(root).getPropertyValue('--paper-h'));
    let scale = availW / pw;
    if (!isMobile) {
      const topbarH = $('#topbar').getBoundingClientRect().height || 64;
      const head = $('.stage-head');
      const tip = $('.stage-tip');
      const headH = head ? head.offsetHeight + 10 : 40;
      const tipH = tip ? tip.offsetHeight + 14 : 30;
      const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      const availH = window.innerHeight - topbarH - headH - tipH - padY - 14;
      scale = Math.min(scale, Math.max(0.3, availH / ph));
    }
    scale = Math.max(0.26, Math.min(scale, 0.9));
    root.style.setProperty('--scale', scale.toFixed(4));
  }

  /* ---------- Unlock modal ---------- */
  const modal = $('#unlock-modal');
  let lastFocus = null;

  function onModalKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
    if (e.key !== 'Tab') return;
    const focusables = $$('button, [href], input, select, textarea', modal)
      .filter(el => !el.disabled && el.offsetParent !== null);
    if (!focusables.length) return;
    const first = focusables[0], last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  function openModal(opener) {
    if (!modal) return;
    lastFocus = opener || document.activeElement;
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    const cleanBtn = $('#modal-clean');
    if (cleanBtn) cleanBtn.focus();
    document.addEventListener('keydown', onModalKey);
  }
  function closeModal() {
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onModalKey);
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
  }

  /* ---------- Init ---------- */
  function init() {
    hydrateInputs();
    setupConcertClip();

    $$('input[name="template"]').forEach(r => r.addEventListener('change', () => {
      if (!r.checked) return;
      root.dataset.template = r.value;
      $$('.template-fields').forEach(fs => { fs.hidden = fs.dataset.fields !== r.value; });
      render();
      fitPreview();
    }));

    $$('input[name="theme"]').forEach(r => r.addEventListener('change', () => {
      if (!r.checked) return;
      root.dataset.theme = r.value;
      render();
    }));

    $$('input[name="pagesize"]').forEach(r => r.addEventListener('change', () => {
      if (!r.checked) return;
      root.dataset.page = r.value;
      updatePageRule();
      render();
      requestAnimationFrame(fitPreview);
    }));

    $$('input[name="layout"]').forEach(r => r.addEventListener('change', () => {
      if (!r.checked) return;
      root.dataset.layout = r.value;
      render();
      requestAnimationFrame(fitPreview);
    }));

    const form = $('#editor-form');
    if (form) form.addEventListener('input', e => {
      const t = e.target;
      if (!t || !t.matches || !t.matches('[data-model]')) return;
      const [g, f] = t.dataset.model.split('.');
      if (!state[g]) return;
      state[g][f] = t.value;
      render();
    });

    const wmToggle = $('#watermark-toggle');
    if (wmToggle) wmToggle.addEventListener('change', () => setWatermark(!wmToggle.checked));

    const resetBtn = $('#reset-sample');
    if (resetBtn) resetBtn.addEventListener('click', () => {
      const tpl = root.dataset.template;
      state[tpl] = JSON.parse(JSON.stringify(DEFAULTS[tpl]));
      hydrateInputs();
      render();
      resetBtn.textContent = 'Sample text restored ✓';
      window.setTimeout(() => { resetBtn.textContent = "Restore this template's sample text"; }, 1600);
    });

    ['#print-top', '#print-side'].forEach(sel => {
      const btn = $(sel);
      if (btn) btn.addEventListener('click', () => window.print());
    });
    window.addEventListener('beforeprint', updatePageRule);

    $$('.js-unlock').forEach(btn => btn.addEventListener('click', () => openModal(btn)));
    if (modal) {
      const x = $('#modal-x'), close = $('#modal-close'), clean = $('#modal-clean');
      if (x) x.addEventListener('click', closeModal);
      if (close) close.addEventListener('click', closeModal);
      if (clean) clean.addEventListener('click', () => { setWatermark(false); closeModal(); });
      modal.addEventListener('click', e => { if (e.target === modal) closeModal(); });
    }

    const editorToggle = $('#editor-toggle');
    const editorBody = $('#editor-body');
    function setEditorOpen(open) {
      if (!editorToggle || !editorBody) return;
      editorToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      editorBody.dataset.collapsed = open ? 'false' : 'true';
    }
    if (editorToggle) editorToggle.addEventListener('click', () => {
      const open = editorToggle.getAttribute('aria-expanded') !== 'true';
      setEditorOpen(open);
      requestAnimationFrame(fitPreview);
    });
    if (window.matchMedia('(max-width: 980px)').matches) setEditorOpen(false);

    setWatermark(true);
    updatePageRule();
    render();
    fitPreview();

    let raf = null;
    window.addEventListener('resize', () => {
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { fitPreview(); });
    });

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => fitPreview());
    }
    window.setTimeout(fitPreview, 250);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
