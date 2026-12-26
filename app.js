/* ==========================================================================
   GiftPass v2 — app.js
   Pure vanilla JS. No dependencies. No network calls. Nothing leaves the page.
   Includes a small built-in QR encoder (byte mode, ECC level M, versions 1–16)
   so eSIM codes, profile links, RSVP links and redemption links become real
   vector QR codes that are generated entirely on-device.
   ========================================================================== */
(() => {
  'use strict';

  const root = document.documentElement;
  const $ = (sel, r = document) => r.querySelector(sel);
  const $$ = (sel, r = document) => Array.from(r.querySelectorAll(sel));

  /* ======================================================================
     Zero-dependency QR encoder — byte mode, ECC M, versions 1–16 (max ~450 bytes)
     ====================================================================== */
  const QR = (() => {
    const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
    (() => {
      let x = 1;
      for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11D; }
      for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
    })();
    const mul = (a, b) => (a && b) ? EXP[LOG[a] + LOG[b]] : 0;

    // RS block structure for ECC level M: [blockCount, totalCodewords, dataCodewords]
    const RS_M = {
      1: [[1, 26, 16]], 2: [[1, 44, 28]], 3: [[1, 70, 44]], 4: [[2, 50, 32]],
      5: [[2, 67, 43]], 6: [[4, 43, 27]], 7: [[4, 49, 31]], 8: [[2, 60, 38], [2, 61, 39]],
      9: [[3, 58, 36], [2, 59, 37]], 10: [[4, 69, 43], [1, 70, 44]],
      11: [[1, 80, 50], [4, 81, 51]], 12: [[6, 58, 36], [2, 59, 37]],
      13: [[8, 59, 37], [1, 60, 38]], 14: [[4, 64, 40], [5, 65, 41]],
      15: [[5, 65, 41], [5, 66, 42]], 16: [[7, 73, 45], [3, 74, 46]]
    };
    const ALIGN = {
      1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
      7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
      11: [6, 30, 54], 12: [6, 32, 58], 13: [6, 34, 62], 14: [6, 26, 46, 66],
      15: [6, 26, 48, 70], 16: [6, 26, 50, 74]
    };
    const dataCapacity = v => RS_M[v].reduce((s, b) => s + b[0] * b[2], 0);
    const byteCapacity = v => Math.floor((dataCapacity(v) * 8 - 4 - (v < 10 ? 8 : 16)) / 8);

    function utf8Bytes(str) {
      const out = [];
      for (const ch of String(str)) {
        const c = ch.codePointAt(0);
        if (c < 0x80) out.push(c);
        else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
        else if (c < 0x10000) out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
        else out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      }
      return out;
    }

    function buildDataCodewords(bytes, version) {
      const capBits = dataCapacity(version) * 8;
      const bits = [];
      const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
      push(4, 4);
      push(bytes.length, version < 10 ? 8 : 16);
      bytes.forEach(b => push(b, 8));
      for (let i = 0; i < 4 && bits.length < capBits; i++) bits.push(0);
      while (bits.length % 8) bits.push(0);
      const data = [];
      for (let i = 0; i < bits.length; i += 8) {
        let b = 0;
        for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
        data.push(b);
      }
      const pads = [0xEC, 0x11];
      let pi = 0;
      while (data.length < capBits / 8) data.push(pads[pi++ % 2]);
      return data;
    }

    function rsEncode(data, ecCount) {
      let gen = [1];
      for (let i = 0; i < ecCount; i++) {
        const next = new Array(gen.length + 1).fill(0);
        for (let j = 0; j < gen.length; j++) {
          next[j] ^= mul(gen[j], 1);
          next[j + 1] ^= mul(gen[j], EXP[i]);
        }
        gen = next;
      }
      const res = new Array(ecCount).fill(0);
      for (const b of data) {
        const factor = b ^ res[0];
        res.shift(); res.push(0);
        if (factor) for (let j = 0; j < ecCount; j++) res[j] ^= mul(gen[j + 1], factor);
      }
      return res;
    }

    function interleave(data, version) {
      const blocks = []; let off = 0, ecLen = 0;
      for (const [count, total, dc] of RS_M[version]) {
        for (let i = 0; i < count; i++) { blocks.push(data.slice(off, off + dc)); off += dc; ecLen = total - dc; }
      }
      const ecBlocks = blocks.map(b => rsEncode(b, ecLen));
      const out = [];
      const maxData = Math.max(...blocks.map(b => b.length));
      for (let i = 0; i < maxData; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
      for (let i = 0; i < ecLen; i++) for (const e of ecBlocks) out.push(e[i]);
      return out;
    }

    const G15 = 0x537, G18 = 0x1F25;
    function bchDigit(data) { let d = 0; while (data !== 0) { d++; data >>>= 1; } return d; }
    function formatBits(mask) {
      const data = mask; // ECC level M = 00 → (00 << 3) | mask
      let d = data << 10;
      while (bchDigit(d) - bchDigit(G15) >= 0) d ^= G15 << (bchDigit(d) - bchDigit(G15));
      return ((data << 10) | d) ^ 0x5412;
    }
    function versionBits(version) {
      let d = version << 12;
      while (bchDigit(d) - bchDigit(G18) >= 0) d ^= G18 << (bchDigit(d) - bchDigit(G18));
      return (version << 12) | d;
    }

    function makeMatrix(version, dataBits) {
      const size = version * 4 + 17;
      const m = Array.from({ length: size }, () => new Array(size).fill(0));
      const fn = Array.from({ length: size }, () => new Array(size).fill(false));
      const setFn = (r, c, v) => { if (r >= 0 && r < size && c >= 0 && c < size) { m[r][c] = v ? 1 : 0; fn[r][c] = true; } };

      const finder = (r0, c0) => {
        for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
          const rr = r0 + r, cc = c0 + c;
          if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
          const ring = (r >= 0 && r <= 6 && (c === 0 || c === 6)) || (c >= 0 && c <= 6 && (r === 0 || r === 6));
          const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          setFn(rr, cc, ring || core);
        }
      };
      finder(0, 0); finder(0, size - 7); finder(size - 7, 0);

      for (let i = 0; i < size; i++) {
        if (!fn[6][i]) setFn(6, i, i % 2 === 0);
        if (!fn[i][6]) setFn(i, 6, i % 2 === 0);
      }

      const pos = ALIGN[version];
      for (const r of pos) for (const c of pos) {
        if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
        for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
          setFn(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
        }
      }

      // Reserve format information areas
      for (let i = 0; i < 9; i++) {
        if (!fn[8][i]) setFn(8, i, false);
        if (!fn[i][8]) setFn(i, 8, false);
      }
      for (let i = 0; i < 8; i++) {
        if (!fn[8][size - 1 - i]) setFn(8, size - 1 - i, false);
        if (i < 7 && !fn[size - 1 - i][8]) setFn(size - 1 - i, 8, false);
      }
      // Dark module
      setFn(size - 8, 8, true);

      if (version >= 7) {
        const vb = versionBits(version);
        for (let i = 0; i < 18; i++) {
          const bit = (vb >>> i) & 1;
          const a = Math.floor(i / 3), b = i % 3;
          setFn(a, size - 11 + b, bit);
          setFn(size - 11 + b, a, bit);
        }
      }

      let bitIdx = 0, up = true;
      for (let col = size - 1; col > 0; col -= 2) {
        if (col === 6) col = 5;
        for (let i = 0; i < size; i++) {
          const r = up ? size - 1 - i : i;
          for (let c = 0; c < 2; c++) {
            const cc = col - c;
            if (fn[r][cc]) continue;
            m[r][cc] = bitIdx < dataBits.length ? dataBits[bitIdx++] : 0;
          }
        }
        up = !up;
      }
      return { size, m, fn };
    }

    const MASK_FNS = [
      (r, c) => (r + c) % 2 === 0,
      (r, c) => r % 2 === 0,
      (r, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
      (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    ];

    function putFormat(m, size, mask) {
      const bits = formatBits(mask);
      for (let i = 0; i < 15; i++) {
        const bit = (bits >>> i) & 1;
        if (i < 6) m[i][8] = bit;
        else if (i < 8) m[i + 1][8] = bit;
        else m[size - 15 + i][8] = bit;
        if (i < 8) m[8][size - i - 1] = bit;
        else if (i === 8) m[8][7] = bit;
        else m[8][15 - i - 1] = bit;
      }
      m[size - 8][8] = 1;
    }

    function penalty(m, size) {
      let p = 0;
      for (let r = 0; r < size; r++) {
        let run = 1;
        for (let c = 1; c < size; c++) {
          if (m[r][c] === m[r][c - 1]) run++;
          else { if (run >= 5) p += 3 + (run - 5); run = 1; }
        }
        if (run >= 5) p += 3 + (run - 5);
      }
      for (let c = 0; c < size; c++) {
        let run = 1;
        for (let r = 1; r < size; r++) {
          if (m[r][c] === m[r - 1][c]) run++;
          else { if (run >= 5) p += 3 + (run - 5); run = 1; }
        }
        if (run >= 5) p += 3 + (run - 5);
      }
      for (let r = 0; r < size - 1; r++) for (let c = 0; c < size - 1; c++) {
        const v = m[r][c];
        if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) p += 3;
      }
      const pat1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
      const pat2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
      for (let r = 0; r < size; r++) for (let c = 0; c <= size - 11; c++) {
        let o1 = true, o2 = true;
        for (let k = 0; k < 11; k++) {
          if (m[r][c + k] !== pat1[k]) o1 = false;
          if (m[r][c + k] !== pat2[k]) o2 = false;
        }
        if (o1 || o2) p += 40;
      }
      for (let c = 0; c < size; c++) for (let r = 0; r <= size - 11; r++) {
        let o1 = true, o2 = true;
        for (let k = 0; k < 11; k++) {
          if (m[r + k][c] !== pat1[k]) o1 = false;
          if (m[r + k][c] !== pat2[k]) o2 = false;
        }
        if (o1 || o2) p += 40;
      }
      let dark = 0;
      for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) dark += m[r][c];
      p += Math.floor(Math.abs(dark * 100 / (size * size) - 50) / 5) * 10;
      return p;
    }

    function encode(text) {
      const bytes = utf8Bytes(text);
      let version = 0;
      for (let v = 1; v <= 16; v++) if (bytes.length <= byteCapacity(v)) { version = v; break; }
      if (!version) return null;
      const data = buildDataCodewords(bytes, version);
      const codewords = interleave(data, version);
      const bits = [];
      for (const cw of codewords) for (let i = 7; i >= 0; i--) bits.push((cw >>> i) & 1);
      const { size, m, fn } = makeMatrix(version, bits);
      let best = null, bestScore = Infinity;
      for (let mask = 0; mask < 8; mask++) {
        const f = MASK_FNS[mask];
        const out = m.map(row => row.slice());
        for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
          if (!fn[r][c] && f(r, c)) out[r][c] ^= 1;
        }
        putFormat(out, size, mask);
        const score = penalty(out, size);
        if (score < bestScore) { bestScore = score; best = out; }
      }
      return { size, modules: best, version };
    }

    return { encode, byteCapacity, maxVersionCapacity: byteCapacity(16) };
  })();

  function drawQR(el, text) {
    if (!el) return false;
    const qr = QR.encode(text);
    if (!qr) { el.innerHTML = ''; return false; }
    /* 4-module quiet zone (QR spec) + a pure-white backing so phone cameras get clean contrast */
    const quiet = 4, total = qr.size + quiet * 2;
    /* one <path> (run-length merged rows) instead of hundreds of <rect> nodes:
       keeps the DOM tiny and rasterises fast */
    let d = '';
    for (let r = 0; r < qr.size; r++) {
      const row = qr.modules[r];
      let c = 0;
      while (c < qr.size) {
        if (row[c]) {
          let w = 1;
          while (c + w < qr.size && row[c + w]) w++;
          d += `M${c + quiet} ${r + quiet}h${w}v1h-${w}z`;
          c += w;
        } else c++;
      }
    }
    el.innerHTML = `<svg viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true" data-qr-version="${qr.version}"><rect width="${total}" height="${total}" fill="#fff"/><path d="${d}"/></svg>`;
    return true;
  }

  /* ======================================================================
     GiftPass v3 runtime
     - One template per page: only that template's DOM is mounted.
     - The card + paper sheet render inside a Shadow DOM host (#paper-host)
       with styles/card.css, so theme variables never touch the editor UI.
     - Typing: one `input` listener, state updated per field, one
       requestAnimationFrame-coalesced render, text nodes only written when
       their value changed; QR codes/barcodes rebuild only when their own
       payload string changes; localStorage drafts debounced 400 ms.
     - export.js (PNG / JPG / Print) is a dynamic import, loaded on click.
     ====================================================================== */

  const VERSION = '20261225v1';
  const TPL = root.dataset.template || 'boarding';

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
      from: 'Alex'
    },
    concert: {
      artist: 'The Midnight Hours',
      venue: 'The Starlight Pavilion', city: 'New York, NY',
      eventDate: '2026-08-22', eventTime: '20:00',
      seat: 'Orch C · Row 4 · Seat 12',
      message: 'Clear your calendar — you are going to see them live.',
      from: 'Alex'
    },
    hotel: {
      guest: 'Sophia Bennett',
      hotel: 'The Rosewood Cove', location: 'Big Sur, California',
      checkin: '2026-09-18', checkout: '2026-09-20',
      room: 'Oceanview Suite',
      perks: 'Champagne on arrival, Spa credit, Late checkout',
      message: 'Two nights of nothing but sea air, slow mornings and you.',
      from: 'Alex'
    },
    birthday: {
      recipient: 'Maya',
      age: '30',
      title: 'Happy Birthday!',
      coverSub: 'Go on, open it — a little surprise is waiting inside.',
      message: 'Happy 30th, Maya! Here’s to slow mornings, reckless laughter and a year that finally feels like yours. So proud of everything you are.',
      from: 'Alex'
    },
    occasion: {
      badge: 'Thank You',
      title: 'For Everything You Do',
      message: 'Thank you for always showing up, for the little things you remember, and for making ordinary days feel a lot brighter.',
      from: 'Alex',
      date: '2026-12-24',
      link: '',
      format: 'fold'
    },
    invitation: {
      preset: 'Wedding',
      title: 'Maya & Leo Are Getting Married',
      hosts: 'Together with their families · Maya Chen & Leo Wong',
      date: '2027-05-22', time: '16:30',
      venue: 'The Garden Pavilion',
      address: '128 Rosewood Lane, Napa Valley, CA',
      notes: 'Black tie · Adults-only · RSVP by May 1',
      rsvp: 'https://example.com/rsvp'
    },
    dinner: {
      occasion: 'Dinner Date',
      guest: 'Sophia Bennett',
      venue: 'Maison Lumière',
      cuisine: 'Modern French · Candlelit Bistro',
      date: '2026-12-31', time: '19:30',
      treats: "Chef's Tasting Menu, Wine Pairing, Dessert",
      message: 'Clear the evening — tonight it is just you, me and a very long dinner.',
      from: 'Alex'
    },
    spa: {
      guest: 'Sophia Bennett',
      treatment: 'Aromatherapy Massage',
      duration: '90 min',
      place: 'Serenity Spa · SoHo',
      expiry: '2027-03-31',
      message: 'Take a deep breath, switch your phone off and let someone else take care of you for a change.',
      from: 'Alex'
    },
    esim: {
      kind: 'data',
      label: 'Japan Trip eSIM',
      coverage: 'Japan',
      data: '10 GB', validity: '15 Days',
      apnNotes: 'APN internet · Turn ON Data Roaming after landing.',
      smdp: 'rsp.example.com',
      matchingId: 'MATCHING-ID-DEMO',
      from: 'Alex'
    },
    social: {
      platform: 'instagram',
      nickname: 'GiftPass Studio',
      handle: '@giftpass.demo',
      bio: 'Printable surprises & little celebrations — made in your browser.',
      url: 'https://instagram.com/giftpass.demo',
      format: 'card'
    },
    giftcard: {
      preset: 'Software Gift',
      recipient: 'Maya Chen',
      service: 'Fieldnotes Pro',
      value: '12 Months',
      code: 'GP2X-9K4M-7QW2-8Z1A',
      conceal: false,
      note: 'Redeem in the app under Settings → Account → Redeem code.',
      message: 'A whole year of your favourite notebook — enjoy every page of it.',
      from: 'Alex',
      link: 'https://example.com/redeem'
    },
    sticker: {
      recipient: 'Maya',
      platform: 'LINE',
      packName: 'Bubble Bear Vol. 1',
      message: 'A little pack of silly faces for every mood — enjoy!',
      from: 'Alex',
      link: 'https://example.com/sticker-pack'
    },
    wallpaper: {
      title: 'Enjoy Every Mile',
      subtitle: 'Good things take time',
      meta: '',
      contact: '',
      link: '',
      noText: false
    }
  };

  const TEMPLATE_META = {
    boarding: { name: 'Vintage Boarding Pass', short: 'Boarding Pass' },
    concert: { name: 'Live Concert Reveal', short: 'Concert Reveal' },
    hotel: { name: 'Weekend Getaway Voucher', short: 'Getaway Voucher' },
    birthday: { name: 'Folded Birthday Card', short: 'Birthday Card' },
    occasion: { name: 'All-Occasion Card', short: 'All-Occasion Card' },
    invitation: { name: 'Invitation Card', short: 'Invitation Card' },
    dinner: { name: 'Dinner Date / Afternoon Tea', short: 'Dinner Voucher' },
    spa: { name: 'Spa Day & Massage Pass', short: 'Spa Pass' },
    esim: { name: 'Personal eSIM QR Backup Card', short: 'eSIM Backup Card' },
    social: { name: 'Social Profile QR Card', short: 'Social QR Card' },
    giftcard: { name: 'Digital / Software Gift Card', short: 'Digital Gift Card' },
    sticker: { name: 'Sticker Pack Gift Card', short: 'Sticker Gift Card' },
    wallpaper: { name: 'Phone Wallpaper Card', short: 'Phone Wallpaper' }
  };
  /* 17 card Style presets: palette + pattern + frame (all inside Shadow DOM).
     The 5 airline-texture palettes are colour inspiration only — no airline names or logos. */
  const AIRLINE_STYLE_IDS = ['porcelain-blue', 'ivory-navy', 'pearl-burgundy', 'jade-gold', 'indigo-champagne'];
  const STYLE_COMBOS = {
    'porcelain-blue':   { name: 'Porcelain Blue',   palette: 'porcelain',   pattern: 'plain',     frame: 'classic' },
    'ivory-navy':       { name: 'Ivory Navy-Red',   palette: 'ivorynavy',   pattern: 'linen',     frame: 'classic' },
    'pearl-burgundy':   { name: 'Pearl Burgundy',   palette: 'pearlburgundy', pattern: 'dots',    frame: 'classic' },
    'jade-gold':        { name: 'Jade Gold',        palette: 'jadegold',    pattern: 'arch',      frame: 'classic' },
    'indigo-champagne': { name: 'Indigo Champagne', palette: 'indigo',      pattern: 'guilloche', frame: 'classic' },
    midnight:   { name: 'Midnight Ink',      palette: 'midnight',   pattern: 'guilloche', frame: 'classic' },
    ivory:      { name: 'Ivory Classic',     palette: 'ivory',      pattern: 'linen',     frame: 'classic' },
    rose:       { name: 'Rose Champagne',    palette: 'rose',       pattern: 'dots',      frame: 'postcard' },
    gold:       { name: 'Gilded Cream',      palette: 'gold',       pattern: 'stripes',   frame: 'classic' },
    sage:       { name: 'Sage Garden',       palette: 'sage',       pattern: 'arch',      frame: 'classic' },
    ocean:      { name: 'Dusk Ocean',        palette: 'ocean',      pattern: 'stripes',   frame: 'stub' },
    lavender:   { name: 'Soft Lavender',     palette: 'lavender',   pattern: 'dots',      frame: 'postcard' },
    terracotta: { name: 'Terracotta Sunset', palette: 'terracotta', pattern: 'arch',      frame: 'postcard' },
    forest:     { name: 'Velvet Forest',     palette: 'forest',     pattern: 'linen',     frame: 'classic' },
    espresso:   { name: 'Espresso Latte',    palette: 'espresso',   pattern: 'grid',      frame: 'stub' },
    coral:      { name: 'Coral Pop',         palette: 'coral',      pattern: 'confetti',  frame: 'editorial' },
    slate:      { name: 'Cool Slate',        palette: 'slate',      pattern: 'grid',      frame: 'editorial' }
  };
  /* 8 lock-screen styles exclusive to /phone-wallpaper/ (20 styles there in total) */
  const WALLPAPER_EXTRA = {
    aurora:           { name: 'Aurora',           palette: 'aurora',   pattern: 'plain', frame: 'none' },
    dune:             { name: 'Dune',             palette: 'dune',     pattern: 'arch',  frame: 'none' },
    'mono-editorial': { name: 'Mono Editorial',   palette: 'mono',     pattern: 'plain', frame: 'none' },
    'grid-notes':     { name: 'Grid Notes',       palette: 'gridnotes', pattern: 'grid', frame: 'none' },
    'sunset-glow':    { name: 'Sunset Glow',      palette: 'sunset',   pattern: 'confetti', frame: 'none' },
    'mint-glass':     { name: 'Mint Glass',       palette: 'mint',     pattern: 'dots',  frame: 'none' },
    'film-frame':     { name: 'Film Frame',       palette: 'film',     pattern: 'plain', frame: 'film' },
    'obsidian-gold':  { name: 'Obsidian Gold',    palette: 'obsidian', pattern: 'plain', frame: 'classic' }
  };
  const WALLPAPER_BASE_IDS = ['midnight', 'ivory', 'rose', 'gold', 'sage', 'ocean', 'lavender', 'terracotta', 'forest', 'espresso', 'coral', 'slate'];
  const WALLPAPER_STYLE_IDS = WALLPAPER_BASE_IDS.concat(Object.keys(WALLPAPER_EXTRA));
  Object.keys(WALLPAPER_EXTRA).forEach(k => { STYLE_COMBOS[k] = WALLPAPER_EXTRA[k]; });
  const STYLE_IDS = Object.keys(STYLE_COMBOS);
  /* 12 curated styles per normal card template (144 picks incl. the 5 airline-texture palettes); wallpaper keeps its 20 */
  const STYLE_PICKS = {
    boarding:   ['porcelain-blue', 'ivory-navy', 'pearl-burgundy', 'jade-gold', 'indigo-champagne', 'midnight', 'gold', 'ivory', 'ocean', 'forest', 'terracotta', 'sage'],
    concert:    ['midnight', 'ocean', 'coral', 'forest', 'rose', 'espresso', 'terracotta', 'porcelain-blue', 'ivory-navy', 'pearl-burgundy', 'jade-gold', 'indigo-champagne'],
    hotel:      ['ivory', 'sage', 'ocean', 'gold', 'forest', 'lavender', 'slate', 'porcelain-blue', 'ivory-navy', 'pearl-burgundy', 'jade-gold', 'indigo-champagne'],
    birthday:   ['coral', 'gold', 'rose', 'terracotta', 'lavender', 'ocean', 'ivory', 'porcelain-blue', 'ivory-navy', 'pearl-burgundy', 'jade-gold', 'indigo-champagne'],
    dinner:     ['midnight', 'gold', 'rose', 'forest', 'terracotta', 'espresso', 'ivory', 'porcelain-blue', 'ivory-navy', 'pearl-burgundy', 'jade-gold', 'indigo-champagne'],
    spa:        ['sage', 'ivory', 'lavender', 'rose', 'gold', 'ocean', 'slate', 'porcelain-blue', 'ivory-navy', 'pearl-burgundy', 'jade-gold', 'indigo-champagne'],
    esim:       ['porcelain-blue', 'ivory-navy', 'pearl-burgundy', 'jade-gold', 'indigo-champagne', 'midnight', 'ocean', 'slate', 'forest', 'gold', 'ivory', 'sage'],
    social:     ['coral', 'midnight', 'lavender', 'ocean', 'gold', 'rose', 'slate', 'porcelain-blue', 'ivory-navy', 'pearl-burgundy', 'jade-gold', 'indigo-champagne'],
    occasion:   ['ivory', 'sage', 'gold', 'rose', 'terracotta', 'slate', 'midnight', 'porcelain-blue', 'ivory-navy', 'pearl-burgundy', 'jade-gold', 'indigo-champagne'],
    invitation: ['ivory', 'gold', 'sage', 'midnight', 'rose', 'slate', 'lavender', 'porcelain-blue', 'ivory-navy', 'pearl-burgundy', 'jade-gold', 'indigo-champagne'],
    giftcard:   ['midnight', 'gold', 'slate', 'forest', 'espresso', 'ocean', 'ivory', 'porcelain-blue', 'ivory-navy', 'pearl-burgundy', 'jade-gold', 'indigo-champagne'],
    sticker:    ['coral', 'lavender', 'rose', 'gold', 'sage', 'terracotta', 'ocean', 'porcelain-blue', 'ivory-navy', 'pearl-burgundy', 'jade-gold', 'indigo-champagne']
  };
  function stylePicksForTpl(tpl) {
    if (tpl === 'wallpaper') return WALLPAPER_STYLE_IDS.slice();
    return STYLE_PICKS[tpl] || STYLE_IDS.slice();
  }

  /* Phone wallpaper screen sizes (portrait Width × Height) */
  const SCREEN_SIZES = {
    'iphone-pro':     { name: 'iPhone Pro',     w: 1179, h: 2556 },
    'iphone-pro-max': { name: 'iPhone Pro Max', w: 1320, h: 2868 },
    'android-fhd':    { name: 'Android FHD+',   w: 1080, h: 2400 },
    'android-qhd':    { name: 'Android QHD+',   w: 1440, h: 3120 },
    'classic-9-16':   { name: 'Classic 9:16',   w: 1080, h: 1920 },
    'ipad-tablet':    { name: 'iPad / Tablet',  w: 2048, h: 2732 }
  };
  const SCREEN_MIN = 320, SCREEN_MAX = 4096;

  /* Mystery Mode: the 4 surprise-ticket templates that can hide their reveal */
  const MYSTERY_TPLS = ['boarding', 'concert', 'hotel', 'dinner'];
  const MYSTERY_MASK = {
    boarding: { toCode: '???', toCity: '???' },
    concert:  { artist: '???', venue: '???', city: '???' },
    hotel:    { hotel: '???', location: '???' },
    dinner:   { venue: '???', cuisine: '???' }
  };
  /* short keys keep the #reveal= payload compact enough for a single QR code */
  const REVEAL_FIELDS = {
    boarding: { p: 'passenger', fc: 'fromCode', fy: 'fromCity', tc: 'toCode', ty: 'toCity', d: 'depDate', fl: 'flightNo', s: 'seat', g: 'gate', w: 'whisper', f: 'from' },
    concert:  { a: 'artist', v: 'venue', c: 'city', d: 'eventDate', t: 'eventTime', s: 'seat', m: 'message', f: 'from' },
    hotel:    { g: 'guest', h: 'hotel', l: 'location', ci: 'checkin', co: 'checkout', r: 'room', p: 'perks', m: 'message', f: 'from' },
    dinner:   { o: 'occasion', g: 'guest', v: 'venue', c: 'cuisine', d: 'date', t: 'time', tr: 'treats', m: 'message', f: 'from' }
  };
  /* v2 #reveal payload: single-letter template code + only fields that differ from the sample */
  const REVEAL_TPL_CODE = { boarding: 'b', concert: 'c', hotel: 'h', dinner: 'd' };
  const REVEAL_CODE_TPL = { b: 'boarding', c: 'concert', h: 'hotel', d: 'dinner' };

  const SCENES = ['auto', 'solid', 'gradient', 'paper', 'image'];
  const SCENE_NAMES = { auto: 'Auto (style)', solid: 'Solid', gradient: 'Gradient', paper: 'Paper', image: 'Image' };

  const STYLE_SETS = {
    boarding: ['retro', 'noir', 'pastel'],
    concert: ['vinyl', 'broadway', 'neon'],
    hotel: ['botanical', 'bistro', 'luxe'],
    birthday: ['confetti', 'pressed', 'retroserif'],
    occasion: ['letterpress', 'sage', 'editorial'],
    invitation: ['heirloom', 'arch', 'blacktie'],
    dinner: ['botanical', 'bistro', 'luxe'],
    spa: ['botanical', 'bistro', 'luxe'],
    esim: ['swiss', 'tech', 'passport'],
    social: ['swiss', 'tech', 'passport'],
    giftcard: ['metal', 'holo', 'cream'],
    sticker: ['kawaii', 'pop', 'note'],
    wallpaper: ['minimal', 'poster', 'script']
  };
  const STYLE_META = {
    retro: { name: 'Retro Airliner', note: 'Vintage ticket, warm stripes' },
    noir: { name: 'First Class Noir', note: 'Black & gold, sharp rules' },
    pastel: { name: 'Pastel Postcard', note: 'Soft pastel, dotted card' },
    vinyl: { name: 'Vinyl Night', note: 'Groovy grooves, dark stage' },
    broadway: { name: 'Broadway Gold', note: 'Playbill frame, gilded' },
    neon: { name: 'Festival Neon', note: 'Clash colours, glowing type' },
    botanical: { name: 'Botanical Linen', note: 'Linen, leaves & calm' },
    bistro: { name: 'Parisian Bistro', note: 'Cream awning, bold serif' },
    luxe: { name: 'Minimal Luxe', note: 'Quiet luxury, hairline rules' },
    confetti: { name: 'Confetti Joy', note: 'Bright dots, party mood' },
    pressed: { name: 'Pressed Botanical', note: 'Warm pressed flowers' },
    retroserif: { name: 'Retro Serif', note: 'Poster serif, halftone' },
    letterpress: { name: 'Cream Letterpress', note: 'Deep cream, deboss frame' },
    sage: { name: 'Sage Botanical', note: 'Garden sage, soft serif' },
    editorial: { name: 'Modern Editorial', note: 'Magazine white, big type' },
    heirloom: { name: 'Ivory Heirloom', note: 'Gold corners, classic ivory' },
    arch: { name: 'Botanical Arch', note: 'Garden arch, eucalyptus' },
    blacktie: { name: 'Midnight Black-Tie', note: 'Deco lines, evening black' },
    swiss: { name: 'Clean Swiss', note: 'White grid, bold accents' },
    tech: { name: 'Dark Tech', note: 'Dark grid, cyan glow' },
    passport: { name: 'Passport Stamp', note: 'Travel stamp, deep ink' },
    metal: { name: 'Sleek Dark Metal', note: 'Brushed steel sheen' },
    holo: { name: 'Holo Prism', note: 'Iridescent foil' },
    cream: { name: 'Warm Cream Card', note: 'Soft paper, simple type' },
    kawaii: { name: 'Kawaii Pastel', note: 'Bubblegum & sparkles' },
    pop: { name: 'Pop Bubble', note: 'Comic dots, bold pop' },
    note: { name: 'Minimal Note', note: 'Quiet note, ruled lines' },
    minimal: { name: 'Quiet Minimal', note: 'Clean sans, airy spacing' },
    poster: { name: 'Poster Serif', note: 'Bold editorial headline' },
    script: { name: 'Soft Script', note: 'Italic serif, gentle tone' }
  };
  const STYLE_DEFAULT = {};
  Object.keys(STYLE_SETS).forEach(t => { STYLE_DEFAULT[t] = STYLE_SETS[t][0]; });

  const PLATFORM_LABELS = {
    instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', threads: 'Threads',
    x: 'X', whatsapp: 'WhatsApp', linkedin: 'LinkedIn', custom: 'Custom Link'
  };

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  /* ---------- eSIM LPA smart parse: LPA:1$<SM-DP+>$<Matching ID> ----------
     Accepts a full LPA string with optional spaces, surrounding quotes and a
     leading https:// prefix, and returns the two clean parts. */
  function parseLpa(raw) {
    let s = String(raw == null ? '' : raw).trim();
    if (!s) return null;
    try { s = decodeURIComponent(s); } catch (e) { /* keep raw */ }
    s = s.replace(/[\u00a0\u2000-\u200b\ufeff]/g, ' ').replace(/\s+/g, '');
    s = s.replace(/^["'<>()\[\]]+|[\"'<>()\[\]]+$/g, '');
    s = s.replace(/^(?:https?:\/\/)+/i, '');
    const li = s.search(/lpa\s*:/i);
    if (li !== -1) s = s.slice(li);
    s = s.replace(/^lpa\s*:?\s*/i, '');
    if (!s) return null;
    const rawParts = s.split('$').map(p => p.replace(/^["'<>()\[\]]+|[\"'<>()\[\]]+$/g, '').replace(/^(?:https?:\/\/)+/i, '').trim());
    while (rawParts.length && rawParts[0] === '') rawParts.shift();
    let version = '1', smdp = '', matchingId = '';
    if (rawParts.length >= 3 && /^\d+$/.test(rawParts[0])) {
      version = rawParts[0]; smdp = rawParts[1] || ''; matchingId = rawParts.slice(2).join('$');
    } else if (rawParts.length >= 2) {
      smdp = rawParts[0] || ''; matchingId = rawParts.slice(1).join('$');
    }
    smdp = smdp.replace(/^https?:\/\//i, '').trim();
    matchingId = matchingId.trim();
    if (!smdp || !matchingId) return null;
    return { version: version, smdp: smdp, matchingId: matchingId, lpa: 'LPA:' + version + '$' + smdp + '$' + matchingId };
  }

  /* Soft theme mist behind the V5 mobile card stage — tuned per palette */
  const PALETTE_MIST = {
    porcelain:     { a: '#DAE8F7', b: '#F4F8FD', hi: 'rgba(255,255,255,.78)', glow: 'rgba(90,150,224,.30)', ink: '#102A46', soft: 'rgba(16,42,70,.56)', glass: 'rgba(255,255,255,.62)', border: 'rgba(16,42,70,.12)' },
    ivorynavy:     { a: '#EFE7D6', b: '#FAF5E9', hi: 'rgba(255,255,255,.78)', glow: 'rgba(190,150,90,.24)', ink: '#172F52', soft: 'rgba(23,47,82,.58)', glass: 'rgba(255,255,255,.62)', border: 'rgba(23,47,82,.14)' },
    pearlburgundy: { a: '#F3E7E3', b: '#FBF6F4', hi: 'rgba(255,255,255,.80)', glow: 'rgba(190,130,140,.24)', ink: '#4A1D2E', soft: 'rgba(74,29,46,.58)', glass: 'rgba(255,255,255,.64)', border: 'rgba(74,29,46,.14)' },
    jadegold:      { a: '#DDEBE0', b: '#F4F8F5', hi: 'rgba(255,255,255,.78)', glow: 'rgba(100,165,130,.26)', ink: '#103F34', soft: 'rgba(16,63,52,.58)', glass: 'rgba(255,255,255,.62)', border: 'rgba(16,63,52,.14)' },
    indigo:        { a: '#1D2B5C', b: '#0B122B', hi: 'rgba(255,255,255,.10)', glow: 'rgba(120,145,240,.34)', ink: '#F7F1E3', soft: 'rgba(247,241,227,.60)', glass: 'rgba(255,255,255,.12)', border: 'rgba(255,255,255,.20)' },
    midnight:      { a: '#18243C', b: '#0A0F1B', hi: 'rgba(255,255,255,.10)', glow: 'rgba(224,185,111,.20)', ink: '#F7EEDB', soft: 'rgba(247,238,219,.58)', glass: 'rgba(255,255,255,.10)', border: 'rgba(247,238,219,.20)' },
    ocean:         { a: '#13335E', b: '#07162E', hi: 'rgba(255,255,255,.10)', glow: 'rgba(120,170,240,.30)', ink: '#EEF3FB', soft: 'rgba(238,243,251,.58)', glass: 'rgba(255,255,255,.10)', border: 'rgba(238,243,251,.20)' },
    forest:        { a: '#143024', b: '#081710', hi: 'rgba(255,255,255,.10)', glow: 'rgba(120,180,130,.25)', ink: '#EEF5EC', soft: 'rgba(238,245,236,.58)', glass: 'rgba(255,255,255,.10)', border: 'rgba(238,245,236,.20)' },
    espresso:      { a: '#2C1E15', b: '#140D09', hi: 'rgba(255,255,255,.10)', glow: 'rgba(200,140,80,.25)', ink: '#F6ECDD', soft: 'rgba(246,236,221,.58)', glass: 'rgba(255,255,255,.10)', border: 'rgba(246,236,221,.20)' },
    slate:         { a: '#DCE3EA', b: '#F3F5F7', hi: 'rgba(255,255,255,.76)', glow: 'rgba(140,165,190,.28)', ink: '#1E252D', soft: 'rgba(30,37,45,.56)', glass: 'rgba(255,255,255,.62)', border: 'rgba(30,37,45,.14)' },
    gold:          { a: '#F3E4C2', b: '#FBF3DF', hi: 'rgba(255,255,255,.74)', glow: 'rgba(212,166,74,.28)', ink: '#33260F', soft: 'rgba(51,38,15,.58)', glass: 'rgba(255,255,255,.60)', border: 'rgba(51,38,15,.14)' },
    rose:          { a: '#F5DCD7', b: '#FCEDEA', hi: 'rgba(255,255,255,.76)', glow: 'rgba(214,155,166,.30)', ink: '#4A2531', soft: 'rgba(74,37,49,.58)', glass: 'rgba(255,255,255,.62)', border: 'rgba(74,37,49,.14)' },
    sage:          { a: '#E2EAD7', b: '#EEF2E6', hi: 'rgba(255,255,255,.76)', glow: 'rgba(150,180,130,.30)', ink: '#22301F', soft: 'rgba(34,48,31,.58)', glass: 'rgba(255,255,255,.62)', border: 'rgba(34,48,31,.14)' },
    lavender:      { a: '#E9E2F5', b: '#F4F0FA', hi: 'rgba(255,255,255,.76)', glow: 'rgba(180,155,230,.30)', ink: '#2E2542', soft: 'rgba(46,37,66,.58)', glass: 'rgba(255,255,255,.62)', border: 'rgba(46,37,66,.14)' },
    terracotta:    { a: '#F7DFCC', b: '#FDF1E7', hi: 'rgba(255,255,255,.76)', glow: 'rgba(224,146,96,.30)', ink: '#3A2015', soft: 'rgba(58,32,21,.58)', glass: 'rgba(255,255,255,.62)', border: 'rgba(58,32,21,.14)' },
    ivory:         { a: '#F4EAD4', b: '#FBF6E9', hi: 'rgba(255,255,255,.76)', glow: 'rgba(200,152,74,.24)', ink: '#2B2218', soft: 'rgba(43,34,24,.58)', glass: 'rgba(255,255,255,.62)', border: 'rgba(43,34,24,.14)' },
    coral:         { a: '#FFE0D6', b: '#FFF1EC', hi: 'rgba(255,255,255,.76)', glow: 'rgba(240,150,110,.30)', ink: '#3A1B14', soft: 'rgba(58,27,20,.58)', glass: 'rgba(255,255,255,.62)', border: 'rgba(58,27,20,.14)' },
    aurora:        { a: '#0A2438', b: '#04101C', hi: 'rgba(255,255,255,.08)', glow: 'rgba(127,240,200,.28)', ink: '#EEF8F5', soft: 'rgba(238,248,245,.58)', glass: 'rgba(255,255,255,.10)', border: 'rgba(238,248,245,.20)' },
    dune:          { a: '#EED7B9', b: '#F8ECDB', hi: 'rgba(255,255,255,.72)', glow: 'rgba(230,180,120,.30)', ink: '#3A2A17', soft: 'rgba(58,42,23,.58)', glass: 'rgba(255,255,255,.62)', border: 'rgba(58,42,23,.14)' },
    mono:          { a: '#ECE9E1', b: '#F7F5EF', hi: 'rgba(255,255,255,.76)', glow: 'rgba(160,160,150,.25)', ink: '#0B0B0B', soft: 'rgba(11,11,11,.56)', glass: 'rgba(255,255,255,.62)', border: 'rgba(11,11,11,.14)' },
    gridnotes:     { a: '#F3F4F0', b: '#FBFBF8', hi: 'rgba(255,255,255,.76)', glow: 'rgba(140,170,210,.28)', ink: '#232A33', soft: 'rgba(35,42,51,.56)', glass: 'rgba(255,255,255,.62)', border: 'rgba(35,42,51,.14)' },
    sunset:        { a: '#48203F', b: '#1A0C24', hi: 'rgba(255,255,255,.08)', glow: 'rgba(255,150,90,.30)', ink: '#FFF1E4', soft: 'rgba(255,241,228,.60)', glass: 'rgba(255,255,255,.10)', border: 'rgba(255,241,228,.20)' },
    mint:          { a: '#CDEEE4', b: '#E9F8F2', hi: 'rgba(255,255,255,.76)', glow: 'rgba(120,220,200,.30)', ink: '#0E3A33', soft: 'rgba(14,58,51,.58)', glass: 'rgba(255,255,255,.62)', border: 'rgba(14,58,51,.14)' },
    film:          { a: '#1A1A1E', b: '#0A0A0C', hi: 'rgba(255,255,255,.10)', glow: 'rgba(232,197,116,.20)', ink: '#F2EFE6', soft: 'rgba(242,239,230,.58)', glass: 'rgba(255,255,255,.10)', border: 'rgba(242,239,230,.20)' },
    obsidian:      { a: '#131316', b: '#050506', hi: 'rgba(255,255,255,.08)', glow: 'rgba(212,175,106,.18)', ink: '#F3EAD8', soft: 'rgba(243,234,216,.58)', glass: 'rgba(255,255,255,.10)', border: 'rgba(243,234,216,.20)' }
  };
  function applyV5Mist(palette) {
    const el = $('#mini-preview');
    if (!el) return;
    const m = PALETTE_MIST[palette] || PALETTE_MIST.porcelain;
    el.dataset.palette = palette || 'porcelain';
    el.style.setProperty('--v5-mist-a', m.a);
    el.style.setProperty('--v5-mist-b', m.b);
    el.style.setProperty('--v5-mist-hi', m.hi);
    el.style.setProperty('--v5-mist-glow', m.glow);
    el.style.setProperty('--v5-stage-ink', m.ink);
    el.style.setProperty('--v5-stage-soft', m.soft);
    el.style.setProperty('--v5-glass-bg', m.glass);
    el.style.setProperty('--v5-glass-border', m.border);
  }

  /* ---------- Draft storage (localStorage only, per template) ---------- */
  const LS = 'giftpass.v3.';
  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* storage unavailable */ } }
  function lsRemove(k) { try { window.localStorage.removeItem(k); } catch (e) { /* storage unavailable */ } }

  const state = {};
  const draftMystery = {};
  const styles = {};
  const uploads = { esim: null, sticker: null, scene: null };

  Object.keys(DEFAULTS).forEach(tpl => {
    state[tpl] = JSON.parse(JSON.stringify(DEFAULTS[tpl]));
    styles[tpl] = STYLE_DEFAULT[tpl];
    const raw = lsGet(LS + 'draft.' + tpl);
    if (raw) {
      try {
        const d = JSON.parse(raw);
        if (d && typeof d === 'object') {
          if (d.fields && typeof d.fields === 'object') {
            Object.keys(state[tpl]).forEach(k => {
              if (typeof d.fields[k] !== 'undefined' && d.fields[k] !== null) state[tpl][k] = d.fields[k];
            });
            /* Migrate legacy eSIM drafts that stored one LPA string */
            if (tpl === 'esim' && d.fields.lpa && (!state.esim.smdp || !state.esim.matchingId || state.esim.smdp === DEFAULTS.esim.smdp && state.esim.matchingId === DEFAULTS.esim.matchingId)) {
              const legacy = parseLpa(d.fields.lpa);
              if (legacy) { state.esim.smdp = legacy.smdp; state.esim.matchingId = legacy.matchingId; }
            }
          }
          if (d.style && STYLE_SETS[tpl].indexOf(d.style) !== -1) styles[tpl] = d.style;
          if (d.mystery && MYSTERY_TPLS.indexOf(tpl) !== -1) draftMystery[tpl] = true;
        }
      } catch (e) { /* ignore malformed draft */ }
    }
  });

  let styleId = (stylePicksForTpl(TPL) || ['midnight'])[0];   // one of the curated Style picks
  let scene = 'auto';           // backdrop scene: auto | solid | gradient | paper | image
  let presetSceneSrc = '';      // future hook: data-scene-src on #scene-block (lightweight WebP)
  let screenId = 'iphone-pro';  // wallpaper screen-size preset id (or 'custom')
  let screenW = 1179, screenH = 2556;
  let mysteryOn = false;        // Mystery Mode: mask reveal fields + QR with #reveal link
  let sharedApplied = false;
  mysteryOn = !!draftMystery[TPL] && MYSTERY_TPLS.indexOf(TPL) !== -1;

  /* ---------- Debounced draft save (400 ms) ---------- */
  const draftTimers = {};
  function saveDraft(tpl) {
    lsSet(LS + 'draft.' + tpl, JSON.stringify({ fields: state[tpl], style: styles[tpl], mystery: !!draftMystery[tpl] }));
  }
  function scheduleDraftSave(tpl) {
    if (draftTimers[tpl]) window.clearTimeout(draftTimers[tpl]);
    draftTimers[tpl] = window.setTimeout(() => { draftTimers[tpl] = 0; saveDraft(tpl); }, 400);
  }
  function flushDraftSave() {
    Object.keys(draftTimers).forEach(tpl => {
      if (draftTimers[tpl]) { window.clearTimeout(draftTimers[tpl]); draftTimers[tpl] = 0; saveDraft(tpl); }
    });
  }
  function saveSettings() {
    const o = {
      styleId: styleId, scene: (scene === 'image' ? 'auto' : scene),
      page: root.dataset.page || 'letter',
      layout: root.dataset.layout || 'single', view: root.dataset.view || 'card'
    };
    if (isWallpaper()) { o.screenId = screenId; o.screenW = screenW; o.screenH = screenH; }
    lsSet(LS + 'settings', JSON.stringify(o));
  }

  /* ---------- Shadow DOM card preview ---------- */
  const paperHost = $('#paper-host');
  let cardRoot = null;
  const card$ = sel => (cardRoot ? cardRoot.querySelector(sel) : null);
  const card$$ = sel => (cardRoot ? Array.from(cardRoot.querySelectorAll(sel)) : []);

  function sceneImageSrc() { return uploads.scene || presetSceneSrc || ''; }
  function effectiveScene() { return (scene === 'image' && !sceneImageSrc()) ? 'auto' : scene; }
  function isWallpaper() { return TPL === 'wallpaper'; }
  function clampScreen(v) { return Math.min(SCREEN_MAX, Math.max(SCREEN_MIN, Math.round(v))); }
  /* design canvas is always 720 wide; its height follows the target aspect */
  function cardHeight() {
    if (!isWallpaper()) return 440;
    const ratio = Math.min(3.2, Math.max(0.6, screenH / screenW));
    return Math.round(720 * ratio);
  }
  function wpK() { return Math.min(1.35, Math.max(0.72, cardHeight() / 1280)); }

  function syncHost() {
    if (!paperHost) return;
    const combo = STYLE_COMBOS[styleId] || STYLE_COMBOS.midnight;
    paperHost.dataset.palette = combo.palette;
    paperHost.dataset.pattern = combo.pattern;
    paperHost.dataset.frame = combo.frame;
    paperHost.dataset.template = TPL;
    paperHost.dataset.style = styles[TPL];
    paperHost.dataset.layout = root.dataset.layout || 'single';
    paperHost.dataset.page = root.dataset.page || 'letter';
    paperHost.dataset.view = root.dataset.view || 'card';
    paperHost.dataset.brandStrip = 'on';   // free exports (print/PDF/PNG/JPG) add the slim GiftPass strip; paid unlock turns it off
    paperHost.dataset.socialFormat = state.social.format === 'tent' ? 'tent' : 'card';
    paperHost.dataset.occasionFormat = state.occasion.format === 'flat' ? 'flat' : 'fold';
    paperHost.dataset.scene = effectiveScene();
    paperHost.dataset.mystery = (mysteryOn && MYSTERY_TPLS.indexOf(TPL) !== -1) ? 'on' : 'off';
    if (isWallpaper()) {
      paperHost.style.setProperty('--ticket-h', cardHeight() + 'px');
      paperHost.style.setProperty('--wp-k', wpK().toFixed(3));
      paperHost.style.setProperty('--sheet-ts', Math.min(728 / 720, 930 / cardHeight()).toFixed(4));
      paperHost.dataset.screen = screenId;
    } else {
      paperHost.style.removeProperty('--ticket-h');
      paperHost.style.removeProperty('--wp-k');
      paperHost.style.removeProperty('--sheet-ts');
    }
    const img = sceneImageSrc();
    if (effectiveScene() === 'image' && img) {
      paperHost.style.setProperty('--scene-img', 'url("' + img.replace(/"/g, '%22') + '")');
    } else {
      paperHost.style.removeProperty('--scene-img');
    }
    root.dataset.v5palette = combo.palette;
    applyV5Mist(combo.palette);
    queueMiniSync();
  }

  function mountCard() {
    const tplEl = $('#paper-template');
    if (!paperHost || !tplEl) return;
    cardRoot = paperHost.attachShadow({ mode: 'open' });
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/styles/card.css?v=' + VERSION;
    const content = document.importNode(tplEl.content, true);
    let attached = false;
    const attach = () => {
      if (attached) return;
      attached = true;
      cardRoot.appendChild(content);        // only after card.css is in: no unstyled flash → CLS 0
      paperHost.classList.add('is-ready');
      setupConcertClip();
      render();
      fitPreview();
    };
    link.addEventListener('load', attach);
    link.addEventListener('error', attach);
    cardRoot.appendChild(link);
  }

  /* ---------- Mobile sticky mini preview (live mirror of the card) ---------- */
  const miniHost = document.getElementById('mini-host');
  const miniStage = document.getElementById('mini-stage');
  const miniPreview = document.getElementById('mini-preview');
  let miniRoot = null, miniReady = false, miniBody = null, miniFrame = 0;
  function mobileView() { return window.matchMedia('(max-width: 1023px)').matches; }
  function initMiniPreview() {
    if (!miniHost || miniHost.shadowRoot) return;
    miniRoot = miniHost.attachShadow({ mode: 'open' });
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/styles/card.css?v=' + VERSION;
    miniBody = document.createElement('div');
    miniBody.className = 'mini-body';
    const attach = () => { miniReady = true; queueMiniSync(); };
    link.addEventListener('load', attach);
    link.addEventListener('error', attach);
    miniRoot.appendChild(link);
    miniRoot.appendChild(miniBody);
  }
  function miniScale() {
    if (!miniStage) return 0.3;
    const r = miniStage.getBoundingClientRect();
    const cs = getComputedStyle(miniStage);
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const availW = Math.max(120, r.width - padX - 8);
    const availH = Math.max(90, r.height - padY - 8);
    return Math.max(0.12, Math.min(availW / 720, availH / cardHeight(), 1));
  }
  function queueMiniSync() {
    if (miniFrame || !mobileView()) return;
    miniFrame = window.requestAnimationFrame(() => { miniFrame = 0; syncMiniPreview(); });
  }
  function syncMiniPreview() {
    if (!miniReady || !miniHost || !miniBody || !cardRoot) return;
    if (!mobileView()) return;
    if (root.dataset.mobileTab !== 'edit') return;
    if (miniPreview && miniPreview.classList.contains('is-collapsed')) return;
    const src = cardRoot.querySelector('.paper-scaler');
    if (!src) return;
    ['template', 'palette', 'pattern', 'frame', 'scene', 'style', 'socialFormat', 'occasionFormat', 'mystery', 'brandStrip'].forEach(k => {
      if (paperHost.dataset[k] !== undefined) miniHost.dataset[k] = paperHost.dataset[k];
    });
    miniHost.dataset.view = 'card';
    miniHost.dataset.layout = 'single';
    miniHost.dataset.page = 'letter';
    const scale = miniScale();
    miniHost.style.setProperty('--scale', scale.toFixed(4));
    miniHost.style.setProperty('--ticket-h', cardHeight() + 'px');
    if (isWallpaper()) miniHost.style.setProperty('--wp-k', wpK().toFixed(3));
    const sceneImg = paperHost.style.getPropertyValue('--scene-img');
    if (sceneImg) miniHost.style.setProperty('--scene-img', sceneImg);
    else miniHost.style.removeProperty('--scene-img');
    miniHost.style.width = Math.round(720 * scale) + 'px';
    miniHost.style.height = Math.round(cardHeight() * scale) + 'px';
    miniBody.replaceChildren(src.cloneNode(true));
  }

  /* ---------- Full-screen / landscape card zoom viewer (tap the card on phones) ---------- */
  const zoomOverlay = document.getElementById('card-zoom');
  const zoomStage = document.getElementById('zoom-stage');
  const zoomHost = document.getElementById('zoom-host');
  let zoomRoot = null, zoomReady = false, zoomBody = null, zoomOpen = false;
  function initZoomViewer() {
    if (!zoomOverlay || !zoomHost) return;
    zoomRoot = zoomHost.attachShadow({ mode: 'open' });
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/styles/card.css?v=' + VERSION;
    zoomBody = document.createElement('div');
    zoomBody.className = 'zoom-body';
    const attach = () => { zoomReady = true; if (zoomOpen) syncZoomViewer(); };
    link.addEventListener('load', attach);
    link.addEventListener('error', attach);
    zoomRoot.appendChild(link);
    zoomRoot.appendChild(zoomBody);

    const closeBtn = document.getElementById('zoom-close');
    if (closeBtn) closeBtn.addEventListener('click', closeZoomViewer);
    zoomOverlay.addEventListener('click', (e) => { if (e.target === zoomOverlay || e.target === zoomStage) closeZoomViewer(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && zoomOpen) { e.preventDefault(); closeZoomViewer(); } });
    if (paperHost) {
      paperHost.addEventListener('click', () => { if (mobileView() && !zoomOpen) openZoomViewer(); });
      paperHost.addEventListener('keydown', (e) => {
        if (!mobileView() || zoomOpen) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openZoomViewer(); }
      });
    }
    if (miniStage) {
      miniStage.addEventListener('click', () => {
        if (mobileView() && root.dataset.mobileTab === 'edit' && !zoomOpen) openZoomViewer();
      });
      miniStage.addEventListener('keydown', (e) => {
        if (!mobileView() || root.dataset.mobileTab !== 'edit' || zoomOpen) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openZoomViewer(); }
      });
    }
    window.addEventListener('resize', () => { if (zoomOpen) syncZoomViewer(); });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', () => { if (zoomOpen) syncZoomViewer(); });
  }
  function syncZoomViewer() {
    if (!zoomHost || !zoomReady || !cardRoot || !zoomStage) return;
    const src = cardRoot.querySelector('.paper-scaler');
    if (!src) return;
    ['template', 'palette', 'pattern', 'frame', 'scene', 'style', 'socialFormat', 'occasionFormat', 'mystery', 'brandStrip'].forEach(k => {
      if (paperHost.dataset[k] !== undefined) zoomHost.dataset[k] = paperHost.dataset[k];
    });
    zoomHost.dataset.view = 'card';
    zoomHost.dataset.layout = 'single';
    zoomHost.dataset.page = 'letter';
    const sceneImg = paperHost.style.getPropertyValue('--scene-img');
    if (sceneImg) zoomHost.style.setProperty('--scene-img', sceneImg); else zoomHost.style.removeProperty('--scene-img');
    const ch = cardHeight();
    const r = zoomStage.getBoundingClientRect();
    const availW = Math.max(120, r.width - 24);
    const availH = Math.max(120, r.height - 24);
    const portrait = window.innerHeight >= window.innerWidth;
    zoomHost.classList.toggle('is-rotated', portrait);
    let scale;
    if (portrait) scale = Math.min(availW / ch, availH / 720);
    else scale = Math.min(availW / 720, availH / ch);
    scale = Math.max(0.15, Math.min(scale, 1.6));
    zoomHost.style.setProperty('--scale', scale.toFixed(4));
    zoomHost.style.setProperty('--ticket-h', ch + 'px');
    if (isWallpaper()) zoomHost.style.setProperty('--wp-k', wpK().toFixed(3));
    zoomHost.style.width = Math.round(720 * scale) + 'px';
    zoomHost.style.height = Math.round(ch * scale) + 'px';
    zoomBody.replaceChildren(src.cloneNode(true));
  }
  function openZoomViewer() {
    if (!zoomOverlay) return;
    zoomOpen = true;
    zoomOverlay.hidden = false;
    document.body.style.overflow = 'hidden';
    window.requestAnimationFrame(() => {
      syncZoomViewer();
      const closeBtn = document.getElementById('zoom-close');
      if (closeBtn) closeBtn.focus();
    });
    window.__gpZoomOpen = true;
  }
  function closeZoomViewer() {
    if (!zoomOverlay || !zoomOpen) return;
    zoomOpen = false;
    zoomOverlay.hidden = true;
    document.body.style.overflow = '';
    window.__gpZoomOpen = false;
    if (mobileView() && root.dataset.mobileTab === 'edit' && miniStage && typeof miniStage.focus === 'function') miniStage.focus();
    else if (paperHost && typeof paperHost.focus === 'function') paperHost.focus();
  }

  /* ---------- Mobile editor extras: More options, style strip, Download sheet ---------- */
  function setupMobileEditorExtras() {
    const mq = window.matchMedia('(max-width: 1023px)');
    const more = $('#more-options'), moreToggle = $('#more-toggle'), moreBody = $('#more-body');
    const secDetails = $('#sec-details') ? $('#sec-details').closest('section.form-section') : null;
    const secStyle = $('#sec-style') ? $('#sec-style').closest('section.form-section') : null;
    const secScene = $('#sec-scene') ? $('#sec-scene').closest('section.form-section') : null;
    const secPaper = $('#sec-paper') ? $('#sec-paper').closest('section.form-section') : null;
    if (more && moreToggle && moreBody && secDetails && secScene && secPaper) {
      const applyLayout = () => {
        if (mq.matches) {
          more.hidden = false;
          /* V5 drawer: keep Style circles + fields in the first screen; card design,
             backdrop scene and paper/layout live in the collapsible More options. */
          if (secStyle && secStyle.parentNode !== moreBody) moreBody.appendChild(secStyle);
          if (secScene.parentNode !== moreBody) {
            moreBody.appendChild(secScene);
            moreBody.appendChild(secPaper);
          }
        } else {
          more.hidden = true;
          moreBody.hidden = true;
          more.classList.remove('is-open');
          moreToggle.setAttribute('aria-expanded', 'false');
          if (secStyle && secStyle.parentNode === moreBody) secDetails.parentNode.insertBefore(secStyle, secDetails);
          if (secScene.parentNode === moreBody) {
            secDetails.parentNode.insertBefore(secScene, secDetails);
            secDetails.parentNode.insertBefore(secPaper, secDetails.nextSibling);
          }
        }
      };
      moreToggle.addEventListener('click', () => {
        const open = moreBody.hidden;
        moreBody.hidden = !open;
        more.classList.toggle('is-open', open);
        moreToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        requestFit();
      });
      applyLayout();
      if (mq.addEventListener) mq.addEventListener('change', applyLayout);
      else if (mq.addListener) mq.addListener(applyLayout);
    }

    /* “Change style” horizontal strip on the mobile preview page */
    const track = $('#mobile-strip-track');
    if (track) {
      track.innerHTML = '';
      $$('.sty-opt').forEach(src => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'mstyle-opt'; b.dataset.styleId = src.dataset.styleId || '';
        b.setAttribute('aria-pressed', src.getAttribute('aria-pressed') || 'false');
        const sw = document.createElement('span');
        sw.className = 'sty-sw sty-sw-' + (src.dataset.styleId || '');
        sw.setAttribute('aria-hidden', 'true');
        const nm = document.createElement('span');
        nm.className = 'mstyle-name';
        const nameEl = src.querySelector('.sty-name');
        nm.textContent = nameEl ? nameEl.textContent : (src.title || '');
        b.appendChild(sw); b.appendChild(nm);
        b.addEventListener('click', () => chooseStyleId(b.dataset.styleId));
        track.appendChild(b);
      });
    }

    /* Download bottom sheet (mobile): PNG / JPG / Print PDF + the existing unlock entry */
    const sheet = $('#download-sheet');
    if (sheet) {
      const closeSheet = () => { if (!sheet.hidden) { sheet.hidden = true; document.body.style.overflow = ''; } };
      const openSheet = () => { sheet.hidden = false; document.body.style.overflow = 'hidden'; };
      const sheetPng = $('#sheet-png'), sheetJpg = $('#sheet-jpg'), sheetPrint = $('#sheet-print'), sheetUnlock = $('#sheet-unlock-btn');
      if (sheetPng) sheetPng.addEventListener('click', () => { closeSheet(); imageExport('png'); });
      if (sheetJpg) sheetJpg.addEventListener('click', () => { closeSheet(); imageExport('jpg'); });
      if (sheetPrint) sheetPrint.addEventListener('click', () => { closeSheet(); const pb = $('#print-btn'); if (pb) pb.click(); });
      if (sheetUnlock) sheetUnlock.addEventListener('click', () => { closeSheet(); const ub = $('#unlock-btn'); if (ub) ub.click(); });
      const sx = $('#sheet-close');
      if (sx) sx.addEventListener('click', closeSheet);
      sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) { e.preventDefault(); closeSheet(); } });
      const dl = $('#mobile-download-btn'), dl2 = $('#editor-download-btn');
      if (dl) dl.addEventListener('click', openSheet);
      if (dl2) dl2.addEventListener('click', openSheet);
      window.__gpDownloadSheet = { open: openSheet, close: closeSheet };
    }

    const shareMobile = $('#share-copy-mobile');
    if (shareMobile) shareMobile.addEventListener('click', () => { copyShareLink(); });
    const previewBtn = $('#mobile-preview-btn');
    if (previewBtn) previewBtn.addEventListener('click', () => setMobileTab('preview'));
    const miniShare = $('#mini-share-btn');
    if (miniShare) miniShare.addEventListener('click', () => { copyShareLink(); });
    const barShare = $('#mobile-share-btn');
    if (barShare) barShare.addEventListener('click', () => { copyShareLink(); });

    const designChip = $('#v5-design-chip');
    if (designChip) designChip.addEventListener('click', () => {
      const list = STYLE_SETS[TPL] || [];
      if (!list.length) return;
      const next = list[(list.indexOf(styles[TPL]) + 1) % list.length];
      chooseStyle(next);
    });

    const miniToggle = $('#mini-toggle');
    if (miniToggle && miniPreview) {
      miniToggle.addEventListener('click', () => {
        const collapsed = miniPreview.classList.toggle('is-collapsed');
        miniToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        const lab = miniToggle.querySelector('.mini-toggle-label');
        if (lab) lab.textContent = collapsed ? 'Show preview' : 'Hide preview';
        const v5Chev = $('#v5-collapse-btn');
        if (v5Chev) v5Chev.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        if (!collapsed) window.requestAnimationFrame(() => { syncMiniPreview(); });
        requestFit();
      });
      const v5Collapse = $('#v5-collapse-btn');
      if (v5Collapse) v5Collapse.addEventListener('click', () => { miniToggle.click(); });
    }
    if (miniStage && typeof ResizeObserver === 'function') {
      try { new ResizeObserver(() => { if (miniReady) queueMiniSync(); }).observe(miniStage); } catch (e) { /* ignore */ }
    }

    /* Keep the focused field clear of the sticky mini preview + bottom bar (visualViewport aware).
       Only a real soft-keyboard shrink (visualViewport < 72% of the layout viewport while an
       INPUT/TEXTAREA is focused) toggles body.is-kb-open; address-bar show/hide never does, so
       scrolling never bounces. No scrollIntoView runs on visualViewport scroll. */
    const form = $('#editor-form');
    let kbOpen = false;
    function ensureFocusVisible(el) {
      if (!el || !mq.matches || root.dataset.mobileTab !== 'edit') return;
      if (!form || !form.contains(el)) return;
      let top = 0;
      [$('.mobile-tabs'), miniPreview].forEach(node => {
        if (!node) return;
        const r = node.getBoundingClientRect();
        if (r.height > 0 && r.top < window.innerHeight * 0.6) top = Math.max(top, r.bottom);
      });
      const bar = $('#mobile-action-bar');
      const barRect = (bar && getComputedStyle(bar).display !== 'none') ? bar.getBoundingClientRect() : null;
      const bottomH = (barRect && barRect.height > 0) ? barRect.height : 0;
      const vv = window.visualViewport;
      const vh = vv ? vv.height : window.innerHeight;
      const r = el.getBoundingClientRect();
      const margin = 12;
      if (r.top < top + margin) window.scrollTo({ top: Math.max(0, window.scrollY + r.top - top - margin), behavior: 'instant' });
      else if (r.bottom > vh - bottomH - margin) window.scrollTo({ top: window.scrollY + r.bottom - (vh - bottomH - margin), behavior: 'instant' });
    }
    function updateKbState() {
      const vv = window.visualViewport;
      const a = document.activeElement;
      const typing = !!(a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && form && form.contains(a));
      const shrunk = !!(vv && vv.height < window.innerHeight * 0.72);
      const next = !!(mq.matches && typing && shrunk);
      if (next === kbOpen) return;
      kbOpen = next;
      document.body.classList.toggle('is-kb-open', next);
      if (next && a) window.requestAnimationFrame(() => ensureFocusVisible(a));
    }
    if (form) form.addEventListener('focusin', (e) => {
      const t = e.target;
      if (!t || !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      window.setTimeout(() => { updateKbState(); ensureFocusVisible(t); }, 260);
    });
    if (form) form.addEventListener('focusout', () => window.setTimeout(updateKbState, 120));
    if (window.visualViewport) window.visualViewport.addEventListener('resize', updateKbState);
    window.addEventListener('resize', () => { updateKbState(); if (miniReady) queueMiniSync(); });
  }

  /* ---------- Date / text helpers (no timezone drift) ---------- */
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
  function fmtDateShort(iso) {
    const d = parseISO(iso);
    return d ? `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}` : 'Date to come';
  }
  function fmtDateLong(iso) {
    const d = parseISO(iso);
    return d ? `${DAYS_SHORT[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}` : 'Date to come';
  }
  function safeHttpUrl(s) {
    const raw = String(s || '').trim();
    if (!raw) return null;
    try {
      const u = new URL(raw);
      if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
    } catch (e) { /* not a URL */ }
    return null;
  }
  function cleanFromName(s) {
    return String(s || '').trim().replace(/^[—–\-]+\s*/, '');
  }
  function fromLineOf(group) {
    const n = cleanFromName(state[group] && state[group].from);
    return n ? `From: ${n}` : '';
  }
  function urlDisplay(s) {
    const safe = safeHttpUrl(s);
    if (!safe) return '—';
    try {
      const u = new URL(safe);
      const path = u.pathname === '/' ? '' : u.pathname.replace(/\/$/, '');
      return (u.hostname.replace(/^www\./, '') + path + (u.search || '')).slice(0, 60);
    } catch (e) { return '—'; }
  }

  /* ---------- Derived display values ---------- */
  function derive() {
    const b = state.boarding, c = state.concert, h = state.hotel;
    const bd = parseISO(b.depDate);
    const cd = parseISO(c.eventDate);
    const ci = parseISO(h.checkin), co = parseISO(h.checkout);

    const boarding = {
      depDateMain: bd ? `${MONTHS[bd.getMonth()]} ${bd.getDate()}, ${bd.getFullYear()}` : 'Date to come',
      depDay: bd ? DAYS[bd.getDay()] : '',
      serial: (alnum(b.flightNo).slice(-4) || '0000').toUpperCase(),
      fromLine: fromLineOf('boarding')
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
      serial: cd ? `${String(cd.getMonth() + 1).padStart(2, '0')}${String(cd.getDate()).padStart(2, '0')}` : '0000',
      fromLine: fromLineOf('concert')
    };

    const birthday = {
      ageDisplay: String(state.birthday.age || '').trim() || '★',
      fromLine: fromLineOf('birthday')
    };

    const dinner = {
      dateLabel: fmtDateLong(state.dinner.date),
      timeLabel: fmtTime(state.dinner.time),
      fromLine: fromLineOf('dinner')
    };

    const spa = {
      expiryLabel: parseISO(state.spa.expiry) ? `Valid until ${fmtDateShort(state.spa.expiry)}` : 'No expiry date',
      fromLine: fromLineOf('spa')
    };

    const esimSmdp = String(state.esim.smdp || '').trim();
    const esimMatch = String(state.esim.matchingId || '').trim();
    const esimLpa = (esimSmdp && esimMatch) ? ('LPA:1$' + esimSmdp + '$' + esimMatch) : '';
    const esim = {
      kindLabel: state.esim.kind === 'calls' ? 'DATA + CALLS eSIM' : 'DATA-ONLY eSIM',
      lpaDisplay: esimLpa || 'No LPA code added',
      lpa: esimLpa,
      fromLine: fromLineOf('esim')
    };

    const social = {
      platformLabel: PLATFORM_LABELS[state.social.platform] || 'Custom Link',
      urlDisplay: urlDisplay(state.social.url)
    };

    const occasion = {
      dateLabel: fmtDateShort(state.occasion.date),
      fromLine: fromLineOf('occasion')
    };

    const invitation = {
      dateLabel: fmtDateLong(state.invitation.date),
      timeLabel: fmtTime(state.invitation.time),
      rsvpDisplay: urlDisplay(state.invitation.rsvp)
    };

    const gcRaw = String(state.giftcard.code || '').trim();
    const giftcard = {
      codeDisplay: gcRaw ? (state.giftcard.conceal ? gcRaw.replace(/[A-Za-z0-9]/g, '•') : gcRaw) : 'No code printed',
      linkDisplay: urlDisplay(state.giftcard.link),
      fromLine: fromLineOf('giftcard')
    };

    const sticker = {
      linkDisplay: urlDisplay(state.sticker.link),
      fromLine: fromLineOf('sticker')
    };

    return {
      boarding, concert,
      hotel: { dates: hotelDates, nights: nightsLabel, fromLine: fromLineOf('hotel') },
      birthday, dinner, spa, esim, social, occasion, invitation, giftcard, sticker
    };
  }

  function resolve(key, derived) {
    const parts = key.split('.');
    const group = parts[0], field = parts[1];
    if (group === TPL && mysteryOn && MYSTERY_MASK[TPL] && MYSTERY_MASK[TPL][field]) {
      return MYSTERY_MASK[TPL][field];        // Mystery Mode: hide the reveal content on the card
    }
    if (derived[group] && Object.prototype.hasOwnProperty.call(derived[group], field)) {
      const v = derived[group][field];
      return v === '' ? '—' : v;
    }
    const raw = state[group] && state[group][field] !== undefined ? String(state[group][field]).trim() : '';
    return raw || '—';
  }

  /* Mystery Mode: encode the real reveal fields into a zero-server #reveal URL.
     v2 payload: template code (b/c/h/d) + ONLY the fields that differ from the template's
     sample defaults (and are non-empty). This cuts the URL by 60–80 % for typical use, which
     keeps the QR matrix low-density enough for a phone camera to read. */
  function buildRevealUrl() {
    const fields = REVEAL_FIELDS[TPL] || {};
    const dflt = DEFAULTS[TPL] || {};
    const m = {};
    Object.keys(fields).forEach(k => {
      const v = state[TPL][fields[k]];
      if (v === undefined || v === null) return;
      const s = String(v).trim();
      if (s === '') return;
      if (String(dflt[fields[k]] === undefined ? '' : dflt[fields[k]]).trim() === s) return;
      m[k] = s;
    });
    const payload = { t: REVEAL_TPL_CODE[TPL] || TPL, m: m };
    const code = b64urlEncode(JSON.stringify(payload));
    return { url: window.location.origin + window.location.pathname + '#reveal=' + code, code: code };
  }
  function updateRevealStatus(text, cls) {
    const st = $('#reveal-status');
    if (!st) return;
    st.textContent = text || '';
    st.className = 'field-foot' + (cls ? ' ' + cls : '');
  }

  /* ---------- Deterministic decorative QR + barcode (memoised: rebuilt only
       when the payload string itself changes) ---------- */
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
  function renderDecorativeQR(el, seedText) {
    if (!el) return;
    const key = 'dq:' + seedText;
    if (el.dataset.renderKey === key) return;
    el.dataset.renderKey = key;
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
    let d = '';
    for (let y = 0; y < size; y++) {
      let x = 0;
      while (x < size) {
        if (mat[y][x]) {
          let w = 1;
          while (x + w < size && mat[y][x + w]) w++;
          d += `M${x + quiet} ${y + quiet}h${w}v1h-${w}z`;
          x += w;
        } else x++;
      }
    }
    el.innerHTML = `<svg viewBox="0 0 ${total} ${total}" role="img" aria-label="Decorative code — not scannable" shape-rendering="crispEdges" fill="currentColor"><path d="${d}"/></svg>`;
  }
  function renderBarcode(el, seedText) {
    if (!el) return;
    const key = 'bc:' + seedText;
    if (el.dataset.renderKey === key) return;
    el.dataset.renderKey = key;
    const rnd = mulberry32(hashString(seedText || 'giftpass'));
    let x = 0, d = '';
    while (x < 118) {
      const w = 1 + Math.floor(rnd() * 3);
      const gap = 1 + Math.floor(rnd() * 2);
      if (x + w > 119) break;
      d += `M${x} 0h${w}v26h-${w}z`;
      x += w + gap;
    }
    el.innerHTML = `<svg viewBox="0 0 120 26" preserveAspectRatio="none" aria-hidden="true" fill="currentColor"><path d="${d}"/></svg>`;
  }

  /* Real QR with payload memo: never redraws while the payload string is unchanged */
  function drawQRIfChanged(el, text) {
    if (!el) return false;
    const key = 'qr:' + text;
    if (el.dataset.renderKey === key) return true;
    el.dataset.renderKey = key;
    return drawQR(el, text);
  }
  function clearQR(el) {
    if (!el) return;
    if (el.dataset.renderKey !== '') { el.dataset.renderKey = ''; el.innerHTML = ''; }
  }

  /* ---------- Serrated edges on the concert ticket (clip-path polygon) ---------- */
  function setupConcertClip() {
    const el = card$('.ticket-concert');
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

  /* ---------- Empty-state helpers for local QR cards ---------- */
  function renderDynamicQR() {
    /* eSIM card: uploaded screenshot wins, otherwise a real QR assembled from SM-DP+ + Matching ID */
    const es = state.esim;
    const smdp = String(es.smdp || '').trim();
    const matchingId = String(es.matchingId || '').trim();
    const lpa = (smdp && matchingId) ? ('LPA:1$' + smdp + '$' + matchingId) : '';
    const up = uploads.esim;
    const esImg = card$('#esim-qr-img'), esQr = card$('#qr-esim'), esEmpty = card$('#esim-qr-empty'), esCap = card$('#esim-qr-cap');
    if (esImg && esQr && esEmpty) {
      if (esImg.hidden !== !up) esImg.hidden = !up;
      if (up) {
        if (esImg.dataset.src !== up) { esImg.src = up; esImg.dataset.src = up; }
        if (esQr.hidden !== true) { esQr.hidden = true; clearQR(esQr); }
        if (esEmpty.hidden !== true) esEmpty.hidden = true;
        if (esCap) setText(esCap, 'UPLOADED QR · STAYS ON THIS DEVICE');
      } else {
        if (esImg.dataset.src) { esImg.removeAttribute('src'); esImg.dataset.src = ''; }
        if (lpa) {
          const ok = drawQRIfChanged(esQr, lpa);
          if (esQr.hidden !== !ok) esQr.hidden = !ok;
          if (esEmpty.hidden !== ok) esEmpty.hidden = ok;
          if (esCap) setText(esCap, ok ? 'SCAN IN eSIM SETTINGS · GENERATED ON-DEVICE' : 'CODE TOO LONG FOR A SINGLE QR');
        } else {
          clearQR(esQr);
          if (esQr.hidden !== true) esQr.hidden = true;
          if (esEmpty.hidden !== false) esEmpty.hidden = false;
          if (esCap) setText(esCap, 'ADD SM-DP+ & MATCHING ID IN THE EDITOR');
        }
      }
    }

    /* Social profile QR */
    const sUrl = safeHttpUrl(state.social.url);
    card$$('.js-social-qr').forEach(el => {
      if (el.hidden !== !sUrl) el.hidden = !sUrl;
      if (sUrl) drawQRIfChanged(el, sUrl); else clearQR(el);
    });
    card$$('.js-social-empty').forEach(el => { if (el.hidden !== !!sUrl) el.hidden = !!sUrl; });

    /* Occasion optional link QR */
    const oLink = safeHttpUrl(state.occasion.link);
    card$$('.js-occasion-qr-wrap').forEach(w => { if (w.hidden !== !oLink) w.hidden = !oLink; });
    if (oLink) card$$('.js-occasion-qr').forEach(el => drawQRIfChanged(el, oLink));
    else card$$('.js-occasion-qr').forEach(clearQR);

    /* Invitation RSVP / map QR */
    const iLink = safeHttpUrl(state.invitation.rsvp);
    card$$('.js-inv-rsvp-wrap').forEach(w => { if (w.hidden !== !iLink) w.hidden = !iLink; });
    if (iLink) card$$('.js-invitation-qr').forEach(el => drawQRIfChanged(el, iLink));
    else card$$('.js-invitation-qr').forEach(clearQR);

    /* Gift card optional redemption link QR */
    const gLink = safeHttpUrl(state.giftcard.link);
    card$$('.js-gc-link-wrap').forEach(w => { if (w.hidden !== !gLink) w.hidden = !gLink; });
    if (gLink) card$$('.js-giftcard-qr').forEach(el => drawQRIfChanged(el, gLink));
    else card$$('.js-giftcard-qr').forEach(clearQR);

    /* Sticker pack optional link QR + local preview upload */
    const stLink = safeHttpUrl(state.sticker.link);
    card$$('.js-sticker-link-wrap').forEach(w => { if (w.hidden !== !stLink) w.hidden = !stLink; });
    if (stLink) card$$('.js-sticker-qr').forEach(el => drawQRIfChanged(el, stLink));
    else card$$('.js-sticker-qr').forEach(clearQR);
    const stImg = card$('#sticker-preview-img'), stDefault = card$('#sticker-art-default'), stUp = uploads.sticker;
    if (stImg && stDefault) {
      if (stImg.hidden !== !stUp) stImg.hidden = !stUp;
      if (stDefault.hidden !== !!stUp) stDefault.hidden = !!stUp;
      if (stUp) { if (stImg.dataset.src !== stUp) { stImg.src = stUp; stImg.dataset.src = stUp; } }
      else { if (stImg.dataset.src) { stImg.removeAttribute('src'); stImg.dataset.src = ''; } }
    }

    /* Wallpaper optional small QR link */
    const wpLink = safeHttpUrl(state.wallpaper.link);
    card$$('.js-wp-qr-wrap').forEach(w => { if (w.hidden !== !wpLink) w.hidden = !wpLink; });
    if (wpLink) card$$('.js-wp-qr').forEach(el => drawQRIfChanged(el, wpLink));
    else card$$('.js-wp-qr').forEach(clearQR);

    /* URL hints */
    updateUrlHint('#so-url-hint', state.social.url, 'That doesn’t look like a full http:// or https:// link — the QR stays hidden.');
    updateUrlHint('#oc-link-hint', state.occasion.link, 'Only a full http:// or https:// link becomes a QR code — this one is ignored, so no QR is shown.');
    updateUrlHint('#in-rsvp-hint', state.invitation.rsvp, 'Only a full http:// or https:// link becomes a QR code — this one is ignored, so no QR is shown.');
    updateUrlHint('#gc-link-hint', state.giftcard.link, 'Only a full http:// or https:// link becomes a QR code — this one is ignored, so no QR is shown.');
    updateUrlHint('#st-link-hint', state.sticker.link, 'Only a full http:// or https:// link becomes a QR code — this one is ignored, so no QR is shown.');
  }

  function setText(el, text) {
    if (!el) return;
    if (el.textContent !== text) el.textContent = text;
  }

  function updateUrlHint(sel, value, invalidMsg) {
    const el = $(sel);
    if (!el) return;
    if (!el.dataset.base) el.dataset.base = el.textContent;
    const raw = String(value || '').trim();
    if (raw && !safeHttpUrl(raw)) {
      setText(el, invalidMsg);
      el.classList.add('hint-error');
    } else {
      setText(el, el.dataset.base);
      el.classList.remove('hint-error');
    }
  }

  /* ---------- Render the live preview (rAF-coalesced, diffed DOM writes) ---------- */
  let renderQueued = false;
  function scheduleRender() {
    if (renderQueued) return;
    renderQueued = true;
    window.requestAnimationFrame(flushRender);
  }
  function flushRender() {
    renderQueued = false;
    render();
  }

  function render() {
    const d = derive();

    card$$('[data-bind]').forEach(el => {
      if (el.classList.contains('gc-code')) return;
      const v = resolve(el.dataset.bind, d);
      setText(el, v);
    });

    card$$('[data-from]').forEach(el => {
      const host = el.closest('.ticket');
      const ftpl = host ? host.dataset.ticket : TPL;
      const has = ftpl && state[ftpl] && Object.prototype.hasOwnProperty.call(state[ftpl], 'from') && cleanFromName(state[ftpl].from);
      if (el.hidden !== !has) el.hidden = !has;
    });

    const gcCode = card$('#gc-code');
    if (gcCode) {
      const t = d.giftcard.codeDisplay;
      if (gcCode.dataset.codeKey !== t) { gcCode.dataset.codeKey = t; renderGiftCode(gcCode, t); }
    }

    $$('[data-counter-for]').forEach(el => {
      const input = document.getElementById(el.dataset.counterFor);
      if (input) setText(el, `${input.value.length} / ${input.maxLength}`);
    });

    /* hotel perks */
    const perksEl = card$('#hotel-perks');
    const perksRow = card$('.th-perks-row');
    if (perksEl) {
      const perks = state.hotel.perks.split(/[,\n]/).map(s => s.trim()).filter(Boolean).slice(0, 7);
      const pk = perks.join('|');
      if (perksEl.dataset.itemKey !== pk) {
        perksEl.dataset.itemKey = pk;
        perksEl.innerHTML = '';
        perks.forEach(p => {
          const li = document.createElement('li');
          li.textContent = p;
          perksEl.appendChild(li);
        });
      }
      if (perksRow && perksRow.hidden !== !perks.length) perksRow.hidden = !perks.length;
    }

    /* dinner treats */
    const treatsEl = card$('#dinner-treats');
    const treatsRow = card$('.td-treats-row');
    if (treatsEl) {
      const items = state.dinner.treats.split(/[,\n]/).map(s => s.trim()).filter(Boolean).slice(0, 6);
      const tk = items.join('|');
      if (treatsEl.dataset.itemKey !== tk) {
        treatsEl.dataset.itemKey = tk;
        treatsEl.innerHTML = '';
        items.forEach(p => {
          const li = document.createElement('li');
          li.textContent = p;
          treatsEl.appendChild(li);
        });
      }
      if (treatsRow && treatsRow.hidden !== !items.length) treatsRow.hidden = !items.length;
    }

    /* decorative codes: payload depends only on their own ticket number / date,
       so editing names, whispers or messages never redraws them */
    renderBarcode(card$('#barcode-boarding'), 'boarding|' + d.boarding.serial + '|' + (state.boarding.flightNo || ''));
    renderBarcode(card$('#barcode-concert'), 'concert|' + d.concert.serial + '|' + (state.concert.artist || ''));

    /* Mystery Mode QR: a real scannable QR carrying the #reveal= link */
    const mystery = mysteryOn && MYSTERY_TPLS.indexOf(TPL) !== -1;
    const bQr = card$('#qr-boarding');
    const bCap = card$('.tkc-qr-cap');
    const mWrap = card$('.mystery-qr');
    if (bCap) setText(bCap, mystery ? 'SCAN TO REVEAL YOUR SURPRISE ✨' : 'DECORATIVE CODE · NOT SCANNABLE');
    if (mystery) {
      const rv = buildRevealUrl();
      const qrEl = TPL === 'boarding' ? bQr : card$('#qr-mystery');
      if (qrEl) {
        const ok = drawQRIfChanged(qrEl, rv.url);
        if (!ok) {
          clearQR(qrEl);
          updateRevealStatus('Reveal link is too long for the QR code — shorten the message.', 'is-error');
        }
      }
      if (mWrap && TPL !== 'boarding') mWrap.hidden = false;
      window.__gpReveal = rv;
    } else {
      if (bQr && TPL === 'boarding') renderDecorativeQR(bQr, 'boarding|' + (state.boarding.flightNo || '') + '|' + (state.boarding.depDate || ''));
      if (mWrap) { mWrap.hidden = true; const q = card$('#qr-mystery'); if (q) clearQR(q); }
      window.__gpReveal = null;
    }

    /* wallpaper optional lines: hidden unless the field has text */
    const wpMeta = card$('.js-wp-meta');
    if (wpMeta) { const mv = String(state.wallpaper.meta || '').trim(); if (wpMeta.hidden !== !mv) wpMeta.hidden = !mv; }
    const wpLost = card$('.js-wp-lost');
    if (wpLost) { const cv = String(state.wallpaper.contact || '').trim(); if (wpLost.hidden !== !cv) wpLost.hidden = !cv; }
    const wpTicket = card$('.ticket-wallpaper');
    if (wpTicket) wpTicket.classList.toggle('wp-notext', !!state.wallpaper.noText);

    renderDynamicQR();
    updatePresetChips();
    updateChrome();
    queueMiniSync();
  }

  function renderGiftCode(el, text) {
    el.innerHTML = '';
    const raw = String(text || '').trim();
    if (!raw || /^No code/i.test(raw)) {
      el.textContent = raw || 'No code printed';
      el.classList.add('is-empty');
      return;
    }
    el.classList.remove('is-empty');
    const groups = raw.split(/[\s-]+/).filter(Boolean);
    groups.forEach(g => {
      const s = document.createElement('span');
      s.className = 'gc-grp';
      s.textContent = g;
      el.appendChild(s);
    });
  }

  function updateChrome() {
    const combo = STYLE_COMBOS[styleId] || STYLE_COMBOS.midnight;
    const meta = TEMPLATE_META[TPL];
    const esTpl = $('#es-tpl');
    const esStyle = $('#es-style');
    if (meta) {
      if (esTpl) setText(esTpl, meta.name);
      if (esStyle) setText(esStyle, combo.name);
    }
    const v5Title = $('#v5-stage-title');
    if (v5Title && meta) setText(v5Title, meta.short);
    const v5Sub = $('#v5-stage-sub');
    if (v5Sub) setText(v5Sub, combo.name.toUpperCase() + ' · LIVE');
    const designChip = $('#v5-design-chip');
    if (designChip && STYLE_META[styles[TPL]]) {
      const dlabel = 'Switch card design — current: ' + STYLE_META[styles[TPL]].name;
      if (designChip.title !== dlabel) designChip.title = dlabel;
      if (designChip.getAttribute('aria-label') !== dlabel) designChip.setAttribute('aria-label', dlabel);
    }
    const sceneName = $('#scene-name');
    if (sceneName) setText(sceneName, SCENE_NAMES[effectiveScene()] || 'Auto (style)');

    const sizeLabel = card$('#sheet-size-label');
    if (sizeLabel) setText(sizeLabel, root.dataset.page === 'a4' ? 'A4 · 210 × 297 MM' : 'US LETTER · 8.5 × 11 IN');

    const layoutLabel = card$('#sheet-layout-label');
    if (layoutLabel) setText(layoutLabel, root.dataset.layout === 'envelope'
      ? 'CARD + FOLDING ENVELOPE · PRINT AT 100%'
      : 'SINGLE FRAMED CARD · PRINT AT 100%');

    const stageState = $('#stage-state');
    if (stageState) setText(stageState, 'LIVE PREVIEW · CLEAN');
  }

  /* ---------- Form hydration & events ---------- */
  function hydrateInputs() {
    $$('[data-model]').forEach(input => {
      const [g, f] = input.dataset.model.split('.');
      if (!state[g] || state[g][f] === undefined) return;
      const val = state[g][f];
      if (input.type === 'radio') input.checked = String(input.value) === String(val);
      else if (input.type === 'checkbox') input.checked = !!val;
      else input.value = val == null ? '' : String(val);
    });
  }

  function updatePageRule() {
    const rule = $('#page-rule');
    if (!rule) return;
    rule.textContent = root.dataset.page === 'a4'
      ? '@page { size: 210mm 297mm; margin: 0; }'
      : '@page { size: 8.5in 11in; margin: 0; }';
  }

  /* ---------- Style preset chips (only the 3 for this template) ---------- */
  function buildStyleChips() {
    const host = $('#style-groups');
    if (!host) return;
    /* The 3 design chips are pre-rendered in the HTML (build_pages.py) so the
       editor column never grows after first paint (CLS 0). One delegated
       listener handles clicks; the fallback below is only for empty hosts. */
    if (!host.querySelector('.style-chip')) {
      host.innerHTML = '';
      const g = document.createElement('div');
      g.className = 'style-group';
      g.dataset.styleGroup = TPL;
      (STYLE_SETS[TPL] || []).forEach(key => {
        const meta = STYLE_META[key];
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'style-chip';
        b.dataset.style = key;
        b.dataset.for = TPL;
        b.setAttribute('aria-pressed', 'false');
        const sw = document.createElement('span');
        sw.className = `style-swatch style-sw-${key}`;
        sw.setAttribute('aria-hidden', 'true');
        const cp = document.createElement('span');
        cp.className = 'style-copy';
        const nm = document.createElement('b'); nm.textContent = meta.name;
        const nt = document.createElement('small'); nt.textContent = meta.note;
        cp.appendChild(nm); cp.appendChild(nt);
        b.appendChild(sw); b.appendChild(cp);
        g.appendChild(b);
      });
      host.appendChild(g);
    }
    host.addEventListener('click', (e) => {
      const b = e.target && e.target.closest ? e.target.closest('.style-chip') : null;
      if (b && b.dataset.style) chooseStyle(b.dataset.style);
    });
  }

  function updateStyleChips() {
    $$('.style-chip').forEach(b => {
      const on = b.dataset.for === TPL && b.dataset.style === styles[TPL];
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function chooseStyle(key) {
    if (!STYLE_SETS[TPL] || STYLE_SETS[TPL].indexOf(key) === -1) return;
    styles[TPL] = key;
    root.dataset.style = key;
    syncHost();
    updateStyleChips();
    updateChrome();
    scheduleDraftSave(TPL);
    clearHashOnEdit();
  }

  function updatePresetChips() {
    $$('.preset-chip').forEach(btn => {
      const [g, f] = btn.dataset.target.split('.');
      const on = state[g] && String(state[g][f]) === btn.dataset.value;
      if (btn.classList.contains('is-active') !== !!on) btn.classList.toggle('is-active', !!on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  /* ---------- Fit the preview (Card view hugs the card; Print sheet fits the page) ---------- */
  let fitQueued = false;
  let firstFit = true;
  function requestFit() {
    if (fitQueued) return;
    fitQueued = true;
    window.requestAnimationFrame(() => { fitQueued = false; fitPreview(); });
  }
  function fitPreview() {
    const stage = $('#preview');
    if (!stage || !paperHost) return;
    const isMobile = window.matchMedia('(max-width: 1023px)').matches;
    if (isMobile && root.dataset.mobileTab !== 'preview') return;   // pane hidden
    if (stage.clientWidth === 0) return;
    const cs = getComputedStyle(stage);
    const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const availW = Math.max(160, stage.clientWidth - padX);
    const view = root.dataset.view === 'sheet' ? 'sheet' : 'card';
    const page = root.dataset.page === 'a4' ? 'a4' : 'letter';
    const paperW = page === 'a4' ? 793.7 : 816, paperH = page === 'a4' ? 1122.52 : 1056;
    const ticketH = cardHeight();

    const topbar = $('#topbar'), tabs = $('.mobile-tabs'), head = $('.stage-head'), bar = $('.export-bar'),
      note = $('.planned-note'), status = $('.export-status'), tip = $('.stage-tip'),
      banner = $('#share-banner'), shareBox = $('#share-box'), actions = $('.mobile-preview-actions');
    let availH;
    if (isMobile) {
      /* Card first + Download below: reserve the real on-screen chrome so the whole card
         and the primary Download button fit in the first screen without scrolling. */
      const chrome = (topbar ? topbar.offsetHeight : 0) + (tabs ? tabs.offsetHeight : 0) +
        padY + (head ? head.offsetHeight + 8 : 0) + (actions ? actions.offsetHeight + 10 : 0) + 48;
      availH = Math.max(160, window.innerHeight - chrome);
    } else {
      const topChrome = topbar ? topbar.offsetHeight : 0;
      const stageChrome = padY + (head ? head.offsetHeight + 8 : 38) + (bar ? bar.offsetHeight + 8 : 46) +
        (note ? note.offsetHeight + 4 : 0) + (status ? status.offsetHeight + 4 : 16) +
        (tip ? tip.offsetHeight + 12 : 26) +
        (banner && !banner.hidden ? banner.offsetHeight + 8 : 0) +
        (shareBox && !shareBox.hidden ? shareBox.offsetHeight + 8 : 0);
      availH = Math.max(160, window.innerHeight - topChrome - stageChrome - 8);
    }

    let scale;
    if (view === 'card') {
      scale = Math.min(availW / 720, availH / ticketH);
      scale = Math.max(0.2, Math.min(scale, 1.15));
    } else {
      scale = Math.min(availW / paperW, availH / paperH);
      scale = Math.max(0.22, Math.min(scale, 0.92));
    }
    /* First desktop paint: adopt the pre-paint reservation from the head snippet
       so the host box is identical to what was already laid out (CLS stays 0). */
    if (firstFit) {
      const res = parseFloat(document.documentElement.style.getPropertyValue('--gp-host-h')) || 0;
      if (!isMobile && view === 'card' && res > 80) scale = Math.min(1.15, Math.max(0.2, res / ticketH));
      firstFit = false;
    }
    paperHost.style.setProperty('--scale', scale.toFixed(4));
    /* reserve the exact box synchronously so the page below never jumps (CLS 0) */
    const reserveH = Math.round((view === 'card' ? ticketH : paperH) * scale) + 'px';
    if (paperHost.style.height !== reserveH) paperHost.style.height = reserveH;
  }

  /* ---------- Local file uploads (FileReader → data URL, never uploaded) ---------- */
  function setupUpload(inputId, clearId, statusId, key, baseStatus) {
    const input = document.getElementById(inputId);
    const clear = document.getElementById(clearId);
    const status = document.getElementById(statusId);
    if (!input) return;
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      if (!file) return;
      if (file.type && !/^image\//.test(file.type)) {
        if (status) status.textContent = 'Please choose an image file (PNG, JPG, SVG…).';
        input.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        uploads[key] = String(reader.result);
        if (status) status.textContent = `${file.name} — loaded locally, never uploaded, not saved.`;
        if (clear) clear.hidden = false;
        render();
        fitPreview();
      };
      reader.onerror = () => { if (status) status.textContent = 'Could not read that image — try another file.'; };
      reader.readAsDataURL(file);
    });
    if (clear) clear.addEventListener('click', () => {
      uploads[key] = null;
      input.value = '';
      if (status) status.textContent = baseStatus;
      clear.hidden = true;
      render();
      fitPreview();
    });
  }
  function syncUploadUI() {
    const esClear = $('#es-upload-clear'), stClear = $('#st-upload-clear');
    const esStatus = $('#es-upload-status'), stStatus = $('#st-upload-status');
    if (esStatus) esStatus.textContent = uploads.esim ? 'Uploaded image is used on the card and is not saved.' : 'No image chosen (the SM-DP+ Address + Matching ID above are used).';
    if (esClear) esClear.hidden = !uploads.esim;
    if (stStatus) stStatus.textContent = uploads.sticker ? 'Uploaded image is shown on the card and is not saved.' : 'No image chosen (a built-in sticker illustration is shown).';
    if (stClear) stClear.hidden = !uploads.sticker;
  }

  /* ---------- eSIM smart dual fields: auto-split LPA, auto-assemble + live QR ---------- */
  function setupEsimSmartFields() {
    if (TPL !== 'esim') return;
    const smdpEl = $('#es-smdp'), matchEl = $('#es-match'), statusEl = $('#lpa-status');
    if (!smdpEl || !matchEl) return;
    function statusForManual() {
      if (!statusEl) return;
      const s = smdpEl.value.trim(), m = matchEl.value.trim();
      if (s && m) statusEl.textContent = 'LPA:1$' + s + '$' + m + ' — assembled from both boxes; QR updates live.';
      else if (s || m) statusEl.textContent = 'Add both SM-DP+ Address and Matching ID to draw the QR code.';
      else statusEl.textContent = 'Paste a full LPA:1$… string into either box to auto-fill both.';
    }
    function applySplit(parsed) {
      if (!parsed) return false;
      if (smdpEl.value !== parsed.smdp) smdpEl.value = parsed.smdp;
      if (matchEl.value !== parsed.matchingId) matchEl.value = parsed.matchingId;
      state.esim.smdp = parsed.smdp;
      state.esim.matchingId = parsed.matchingId;
      if (statusEl) statusEl.textContent = 'LPA:' + parsed.version + '$ split into SM-DP+ Address and Matching ID — QR updated live.';
      scheduleDraftSave('esim');
      clearHashOnEdit();
      scheduleRender();
      return true;
    }
    [smdpEl, matchEl].forEach(el => {
      el.addEventListener('paste', (e) => {
        const cd = e.clipboardData || window.clipboardData;
        const text = cd ? cd.getData('text') : '';
        const parsed = parseLpa(text);
        if (parsed) {
          e.preventDefault();
          applySplit(parsed);
          return;
        }
        window.setTimeout(() => {
          const p2 = parseLpa(el.value);
          if (p2) applySplit(p2); else statusForManual();
        }, 0);
      });
      el.addEventListener('input', () => {
        const v = el.value;
        if (/\$/.test(v) || /^\s*(?:https?:\/\/)?\s*lpa\s*:/i.test(v)) {
          const parsed = parseLpa(v);
          if (parsed) { applySplit(parsed); return; }
        }
        statusForManual();
      });
    });
    statusForManual();
  }

  /* ---------- Settings (theme / paper / layout / view) ---------- */
  function applySettings(s, keepStyle) {
    if (s) {
      if (!keepStyle && STYLE_IDS.indexOf(s.styleId) !== -1 && stylePicksForTpl(TPL).indexOf(s.styleId) !== -1) styleId = s.styleId;
      if (SCENES.indexOf(s.scene) !== -1 && s.scene !== 'image') scene = s.scene;
      if (['letter', 'a4'].indexOf(s.page) !== -1) root.dataset.page = s.page;
      if (['single', 'envelope'].indexOf(s.layout) !== -1) root.dataset.layout = s.layout;
      if (['card', 'sheet'].indexOf(s.view) !== -1) root.dataset.view = s.view;
      if (isWallpaper()) {
        if (SCREEN_SIZES[s.screenId]) { screenId = s.screenId; screenW = SCREEN_SIZES[screenId].w; screenH = SCREEN_SIZES[screenId].h; }
        else if (s.screenW >= SCREEN_MIN && s.screenW <= SCREEN_MAX && s.screenH >= SCREEN_MIN && s.screenH <= SCREEN_MAX) {
          screenId = 'custom'; screenW = clampScreen(s.screenW); screenH = clampScreen(s.screenH);
        }
      }
    }
    if (scene === 'image' && !sceneImageSrc()) scene = 'auto';
    const pg = root.dataset.page || 'letter', ly = root.dataset.layout || 'single', vw = root.dataset.view || 'card';
    updateStylePicker();
    updateSceneUI();
    updateScreenUI();
    $$('input[name="pagesize"]').forEach(r => { r.checked = r.value === pg; });
    $$('input[name="layout"]').forEach(r => { r.checked = r.value === ly; });
    $$('.view-btn').forEach(b => {
      const on = b.dataset.view === vw;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    updatePageRule();
  }

  function updateStylePicker() {
    $$('.sty-opt').forEach(b => {
      const on = b.dataset.styleId === styleId;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $$('.mstyle-opt').forEach(b => {
      const on = b.dataset.styleId === styleId;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function updateSceneUI() {
    const eff = effectiveScene();
    $$('.scene-chip').forEach(b => {
      const on = b.dataset.scene === eff;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const clear = $('#scene-upload-clear');
    if (clear) clear.hidden = !uploads.scene;
  }

  function updateScreenUI() {
    if (!isWallpaper()) return;
    $$('.size-chip[data-size]').forEach(b => {
      const on = b.dataset.size === screenId;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const cw = $('#screen-w'), ch = $('#screen-h');
    if (cw && document.activeElement !== cw) cw.value = String(screenW);
    if (ch && document.activeElement !== ch) ch.value = String(screenH);
    const reading = $('#size-reading');
    if (reading) setText(reading, `${screenW} × ${screenH} · ${screenW < screenH ? 'Portrait' : 'Landscape'}`);
    const hint = $('#portrait-hint');
    if (hint) hint.hidden = screenW <= screenH;
    const ratio = Math.min(3.2, Math.max(0.6, screenH / screenW));
    $$('.ratio-chip').forEach(b => {
      const on = screenId === 'custom' && Math.abs(screenW / screenH - (+b.dataset.w / +b.dataset.h)) < 0.002;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    updatePpi();
  }

  function updatePpi() {
    const diag = $('#screen-diag'), out = $('#ppi-reading');
    if (!out) return;
    const d = parseFloat(diag && diag.value);
    if (d && d >= 3 && d <= 20) {
      const ppi = Math.sqrt(screenW * screenW + screenH * screenH) / d;
      setText(out, `≈ ${Math.round(ppi)} PPI on ${d} in — for reference only; export stays ${screenW} × ${screenH} px.`);
    } else {
      setText(out, 'Add the screen diagonal to estimate PPI (for reference only).');
    }
  }

  function setScreenPreset(id) {
    const sz = SCREEN_SIZES[id];
    if (!sz) return;
    screenId = id; screenW = sz.w; screenH = sz.h;
    syncHost(); updateScreenUI(); fitPreview(); saveSettings(); clearHashOnEdit();
  }

  function setScreenCustom(w, h, note) {
    if (!(w >= SCREEN_MIN && w <= SCREEN_MAX && h >= SCREEN_MIN && h <= SCREEN_MAX)) {
      const st = $('#size-status');
      if (st) st.textContent = `Width and Height must each be between ${SCREEN_MIN} and ${SCREEN_MAX} px.`;
      return;
    }
    screenId = 'custom'; screenW = clampScreen(w); screenH = clampScreen(h);
    syncHost(); updateScreenUI(); fitPreview(); saveSettings(); clearHashOnEdit();
    if (note) { const st = $('#size-status'); if (st) st.textContent = note; }
  }

  function chooseStyleId(id) {
    if (STYLE_IDS.indexOf(id) === -1) return;
    styleId = id;
    syncHost();
    updateStylePicker();
    updateChrome();
    saveSettings();
    clearHashOnEdit();
  }

  function setView(view) {
    const v = view === 'sheet' ? 'sheet' : 'card';
    root.dataset.view = v;
    syncHost();
    applySettings(null, true);
    saveSettings();
    fitPreview();
  }

  /* ---------- Mobile Edit / Preview tabs ---------- */
  function setMobileTab(tab) {
    const t = tab === 'preview' ? 'preview' : 'edit';
    root.dataset.mobileTab = t;
    $$('.mobile-tab').forEach(b => {
      const on = b.dataset.tab === t;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (t === 'preview') {
      window.scrollTo(0, 0);
      requestFit();
      window.setTimeout(fitPreview, 80);
    } else {
      window.scrollTo(0, 0);
      window.requestAnimationFrame(() => { queueMiniSync(); });
    }
  }

  /* ---------- #hash share links (non-secret fields only) ---------- */
  const SENSITIVE = { esim: ['lpa', 'smdp', 'matchingId'], giftcard: ['code'] };
  const SHARE_PRIVACY_MSG = 'For your privacy, codes & images are not included in share links';

  function b64urlEncode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64urlDecode(s) {
    const pad = s.length % 4 ? '='.repeat(4 - s.length % 4) : '';
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function buildSharePayload() {
    const sensitive = SENSITIVE[TPL] || [];
    const f = {};
    Object.keys(DEFAULTS[TPL]).forEach(k => {
      if (sensitive.indexOf(k) !== -1) return;       // never: eSIM LPA string / gift-card code
      f[k] = state[TPL][k];
    });
    const masked = (mysteryOn && MYSTERY_MASK[TPL]) ? MYSTERY_MASK[TPL] : null;
    if (masked) Object.keys(masked).forEach(k => { if (k in f) f[k] = masked[k]; });  // #data link keeps the secret
    const out = { v: 3, t: TPL, s: styles[TPL], sy: styleId, sc: (scene === 'image' ? 'auto' : effectiveScene()), f: f };
    if (masked) out.my = 1;
    if (isWallpaper()) out.sz = { w: screenW, h: screenH };
    // uploaded images (eSIM screenshot, sticker preview, backdrop scene) never live in `state`
    return out;
  }

  function readShareHash() {
    const m = /[#&]data=([A-Za-z0-9_-]+)/.exec(window.location.hash || '');
    if (!m) return false;
    try {
      const obj = JSON.parse(b64urlDecode(m[1]));
      if (!obj || obj.v !== 3 || obj.t !== TPL || !obj.f || typeof obj.f !== 'object') return false;
      const sensitive = SENSITIVE[TPL] || [];
      Object.keys(DEFAULTS[TPL]).forEach(k => {
        if (sensitive.indexOf(k) !== -1) {
          state[TPL][k] = '';                          // received link: never accept codes from a URL
          return;
        }
        const v = obj.f[k];
        if (typeof v === 'string' && v.length <= 400) state[TPL][k] = v;
        else if (typeof v === 'boolean') state[TPL][k] = v;
      });
      if (STYLE_SETS[TPL].indexOf(obj.s) !== -1) styles[TPL] = obj.s;
      if (stylePicksForTpl(TPL).indexOf(obj.sy) !== -1) styleId = obj.sy;
      if (SCENES.indexOf(obj.sc) !== -1 && obj.sc !== 'image') scene = obj.sc;
      if (obj.my && MYSTERY_TPLS.indexOf(TPL) !== -1) mysteryOn = true;
      if (isWallpaper() && obj.sz && obj.sz.w >= SCREEN_MIN && obj.sz.w <= SCREEN_MAX && obj.sz.h >= SCREEN_MIN && obj.sz.h <= SCREEN_MAX) {
        screenW = clampScreen(obj.sz.w); screenH = clampScreen(obj.sz.h); screenId = 'custom';
      }
      sharedApplied = true;
      return true;
    } catch (e) { return false; }
  }

  function clearHashOnEdit() {
    if (sharedApplied) sharedApplied = false;
    const banner = $('#share-banner');
    if (banner && !banner.hidden) banner.hidden = true;
    if (/[#&]data=/.test(window.location.hash || '')) {
      try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) { /* file:// */ }
    }
    const box = $('#share-box');
    if (box && !box.hidden) box.hidden = true;
    const st = $('#export-status');
    if (st && st.dataset.shareStatus === '1') { st.textContent = ''; st.className = 'export-status'; st.dataset.shareStatus = ''; }
  }

  function setStatus(text, cls) {
    const st = $('#export-status');
    if (!st) return;
    st.textContent = text || '';
    st.className = 'export-status' + (cls ? ' ' + cls : '');
    st.dataset.shareStatus = '';
  }

  async function copyShareLink() {
    const payload = buildSharePayload();
    const code = b64urlEncode(JSON.stringify(payload));
    const url = window.location.origin + window.location.pathname + '#data=' + code;
    try { window.history.replaceState(null, '', '#data=' + code); } catch (e) { /* ignore */ }
    const box = $('#share-box'), out = $('#share-output');
    if (box) box.hidden = false;
    if (out) { out.value = url; }
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(url); copied = true; }
    } catch (e) { copied = false; }
    if (!copied && out) {
      try { out.focus(); out.select(); copied = document.execCommand('copy'); out.setSelectionRange(0, 0); out.blur(); } catch (e2) { copied = false; }
    }
    const hasSecretFields = !!(SENSITIVE[TPL] && SENSITIVE[TPL].length) || TPL === 'sticker';
    let msg = copied ? 'Share link copied ✓' : 'Share link ready below — copy it from the box.';
    if (hasSecretFields) msg += ' ' + SHARE_PRIVACY_MSG + '.';
    setStatus(msg, 'is-ok');
    const st = $('#export-status');
    if (st) st.dataset.shareStatus = '1';
    fitPreview();
    window.__gpLastShare = { payload: payload, url: url, encoded: code };
    return url;
  }

  /* ---------- Export (export.js is imported on first click only) ---------- */
  let exportModPromise = null;
  function loadExport() {
    if (!exportModPromise) exportModPromise = import('/export.js?v=' + VERSION);
    return exportModPromise;
  }
  function buildExportCtx(kind) {
    // .ticket-scaler holds the ticket AND (free tier) the watermark overlay
    const scaler = cardRoot ? cardRoot.querySelector('.ticket-scaler') : null;
    const xml = new XMLSerializer();
    return {
      kind: kind,
      cardXML: scaler ? xml.serializeToString(scaler) : '',
      hostData: {
        palette: paperHost.dataset.palette, pattern: paperHost.dataset.pattern, frame: paperHost.dataset.frame,
        scene: paperHost.dataset.scene, sceneImage: paperHost.style.getPropertyValue('--scene-img') || '',
        template: paperHost.dataset.template, style: paperHost.dataset.style,
        socialFormat: paperHost.dataset.socialFormat, occasionFormat: paperHost.dataset.occasionFormat
      },
      width: 720, height: cardHeight(),
      targetWidth: isWallpaper() ? screenW : 720,
      targetHeight: isWallpaper() ? screenH : 440,
      filename: 'giftpass-' + TPL.replace(/[^a-z0-9]+/gi, '-')
    };
  }
  function fallbackMsg(kind) {
    const K = kind === 'jpg' ? 'JPG' : 'PNG';
    return `${K} export isn't available for this card in this browser — use Print / Save as PDF or take a screenshot instead.`;
  }
  async function imageExport(kind) {
    const btns = ['#download-png', '#download-jpg'].map(s => $(s)).filter(Boolean);
    btns.forEach(b => { b.disabled = true; });
    setStatus(kind === 'png' ? 'Rendering PNG…' : 'Rendering JPG…', '');
    window.__gpLastExport = null;
    try {
      const mod = await loadExport();
      const res = await mod.runExport(kind, buildExportCtx(kind), { setStatus: setStatus });
      if (res && res.ok) {
        if (res.gateMessage) {
          setStatus(`${res.gateMessage} Saved the free 1× ${kind.toUpperCase()} with the brand strip instead.`, 'is-error');
        } else {
          const tag = res.brandStrip ? '1× free · brand strip' : '3× HD · no strip';
          setStatus(`${kind.toUpperCase()} downloaded · ${res.width} × ${res.height} px · ${tag} · ${Math.max(1, Math.round(res.bytes / 1024))} KB`, 'is-ok');
        }
      } else if (res && res.gateDenied) {
        setStatus(res.message || 'Clean export needs a quick online check of your unlock — please try again.', 'is-error');
      } else {
        setStatus(fallbackMsg(kind), 'is-error');
      }
    } catch (err) {
      console.warn('GiftPass export failed:', err);
      setStatus(fallbackMsg(kind), 'is-error');
      window.__gpLastExport = { ok: false, kind: kind, error: String((err && err.message) || err) };
    } finally {
      btns.forEach(b => { b.disabled = false; });
    }
  }

  /* ---------- Receiver side: #reveal= link opens the tap-to-reveal surprise ---------- */
  function initRevealView() {
    const m = /[#&]reveal=([A-Za-z0-9_-]+)/.exec(window.location.hash || '');
    const view = $('#reveal-view');
    if (!m || !view) return;
    let obj = null;
    try { obj = JSON.parse(b64urlDecode(m[1])); } catch (e) { obj = null; }
    if (!obj || !obj.m || typeof obj.m !== 'object') return;
    const legacy = obj.v === 1;
    if (!legacy && obj.v !== undefined && obj.v !== 2) return;
    let tpl = null;
    if (typeof obj.t === 'string' && REVEAL_CODE_TPL[obj.t]) tpl = REVEAL_CODE_TPL[obj.t];
    else if (MYSTERY_TPLS.indexOf(obj.t) !== -1) tpl = obj.t;
    if (!tpl) return;
    /* map the compact short keys back to full field names (accept full keys too).
       v2 stores only what differs from the sample defaults, so fill the rest from them. */
    const f = legacy ? {} : Object.assign({}, DEFAULTS[tpl]);
    const map = REVEAL_FIELDS[tpl] || {};
    Object.keys(map).forEach(k => { if (obj.m[k] !== undefined) f[map[k]] = obj.m[k]; });
    Object.keys(obj.m).forEach(k => { if (map[k] === undefined && (legacy || f[k] === undefined)) f[k] = obj.m[k]; });
    const str = v => String(v == null ? '' : v).trim();
    const rv = document.getElementById('reveal-view');
    rv.hidden = false;
    document.body.classList.add('reveal-lock');

    const T = {
      boarding: {
        name: 'Boarding Pass', kicker: 'A SURPRISE TRIP',
        head: () => (str(f.toCity) || 'Surprise destination') + (chost(f.toCode) ? ' (' + chost(f.toCode) + ')' : ''),
        sub: () => [str(f.fromCity), chost(f.fromCode) ? '(' + chost(f.fromCode) + ')' : ''].filter(Boolean).join(' ') ? 'From ' + str(f.fromCity) + ' (' + chost(f.fromCode) + ')' : '',
        msg: () => str(f.whisper), from: () => str(f.from),
        rows: () => [['Passenger', str(f.passenger)], ['Date', fmtDateLong(f.depDate)], ['Flight', str(f.flightNo)], ['Seat', str(f.seat)], ['Gate', str(f.gate)]]
      },
      concert: {
        name: 'Concert Reveal', kicker: 'YOU ARE GOING TO SEE',
        head: () => str(f.artist) || 'A live surprise',
        sub: () => [str(f.venue), str(f.city)].filter(Boolean).join(' · '),
        msg: () => str(f.message), from: () => str(f.from),
        rows: () => [['Date', fmtDateLong(f.eventDate)], ['Time', fmtTime(f.eventTime)], ['Seat', str(f.seat)]]
      },
      hotel: {
        name: 'Getaway Voucher', kicker: 'A LITTLE ESCAPE',
        head: () => str(f.hotel) || 'A surprise stay',
        sub: () => str(f.location),
        msg: () => str(f.message), from: () => str(f.from),
        rows: () => [['Guest', str(f.guest)], ['Check-in', fmtDateShort(f.checkin)], ['Check-out', fmtDateShort(f.checkout)], ['Room', str(f.room)], ['Perks', str(f.perks)]]
      },
      dinner: {
        name: 'Dinner Voucher', kicker: 'DINNER IS ON',
        head: () => str(f.venue) || 'A surprise table',
        sub: () => str(f.cuisine),
        msg: () => str(f.message), from: () => str(f.from),
        rows: () => [['Occasion', str(f.occasion)], ['Guest', str(f.guest)], ['Date', fmtDateLong(f.date)], ['Time', fmtTime(f.time)], ['Treats', str(f.treats)]]
      }
    };
    function chost(v) { return str(v).toUpperCase().replace(/[^A-Z0-9?]/g, '').slice(0, 4); }
    const T_ = T[tpl];
    const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    set('reveal-tpl', T_.name + ' · ' + T_.kicker);
    set('reveal-headline', T_.head());
    set('reveal-sub', T_.sub());
    const msg = T_.msg();
    const msgEl = document.getElementById('reveal-msg');
    if (msgEl) { msgEl.textContent = msg ? '“' + msg + '”' : ''; msgEl.hidden = !msg; }
    const from = T_.from();
    set('reveal-from', from ? '— ' + from : '');
    const dl = document.getElementById('reveal-details');
    if (dl) {
      dl.innerHTML = '';
      T_.rows().filter(r => r[1] && r[1] !== '—').forEach(r => {
        const dt = document.createElement('dt'); dt.textContent = r[0];
        const dd = document.createElement('dd'); dd.textContent = r[1];
        dl.appendChild(dt); dl.appendChild(dd);
      });
    }
    const openBtn = document.getElementById('reveal-open');
    const card = document.getElementById('reveal-card');
    if (openBtn) openBtn.addEventListener('click', () => {
      openBtn.classList.add('is-open');
      openBtn.setAttribute('aria-expanded', 'true');
      window.setTimeout(() => {
        if (card) {
          card.hidden = false;
          openBtn.hidden = true;
          const h = document.getElementById('reveal-headline');
          if (h && typeof h.focus === 'function') h.focus();
        }
      }, 380);
    });
    window.__gpRevealSeen = { tpl: tpl, fields: f };
  }

  /* ---------- Init ---------- */
  function init() {
    mountCard();
    initMiniPreview();
    setupMobileEditorExtras();
    initZoomViewer();

    const sceneSlot = $('#scene-block');
    if (sceneSlot && sceneSlot.dataset.sceneSrc) presetSceneSrc = sceneSlot.dataset.sceneSrc;
    let saved = null;
    try { saved = JSON.parse(lsGet(LS + 'settings') || 'null'); } catch (e) { saved = null; }
    const hadShared = readShareHash();
    applySettings(saved, hadShared);
    syncHost();

    buildStyleChips();
    hydrateInputs();
    updateStyleChips();
    syncUploadUI();
    updateScreenUI();

    $$('.sty-opt').forEach(b => b.addEventListener('click', () => chooseStyleId(b.dataset.styleId)));

    $$('.scene-chip').forEach(b => b.addEventListener('click', () => {
      const v = b.dataset.scene;
      if (SCENES.indexOf(v) === -1) return;
      if (v === 'image' && !sceneImageSrc()) {
        const st = $('#scene-upload-status');
        if (st) st.textContent = 'Choose a scene image below first — or pick a built-in scene.';
        return;
      }
      scene = v;
      syncHost(); updateSceneUI(); updateChrome(); saveSettings(); clearHashOnEdit();
    }));

    $$('input[name="pagesize"]').forEach(r => r.addEventListener('change', () => {
      if (!r.checked) return;
      root.dataset.page = r.value;
      syncHost(); saveSettings(); updateChrome(); fitPreview(); clearHashOnEdit();
    }));

    $$('input[name="layout"]').forEach(r => r.addEventListener('change', () => {
      if (!r.checked) return;
      root.dataset.layout = r.value;
      syncHost(); saveSettings(); updateChrome(); fitPreview(); clearHashOnEdit();
    }));

    $$('.view-btn').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));

    /* ONE input listener for the whole form (no input+change double firing) */
    const form = $('#editor-form');
    if (form) {
      form.addEventListener('input', (e) => {
        const t = e.target;
        if (!t || !t.dataset || !t.dataset.model) return;
        if (t.type === 'radio' && !t.checked) return;
        const [g, f] = t.dataset.model.split('.');
        if (!state[g]) return;
        if (t.type === 'checkbox') state[g][f] = !!t.checked;
        else state[g][f] = t.value;
        if (g === TPL) { scheduleDraftSave(g); clearHashOnEdit(); }
        scheduleRender();
      });
    }

    $$('.preset-chip').forEach(btn => btn.addEventListener('click', () => {
      const [g, f] = btn.dataset.target.split('.');
      if (!state[g]) return;
      state[g][f] = btn.dataset.value;
      $$(`[data-model="${btn.dataset.target}"]`).forEach(inp => { inp.value = btn.dataset.value; });
      if (g === TPL) { scheduleDraftSave(g); clearHashOnEdit(); }
      scheduleRender();
    }));

    const sceneInput = $('#scene-upload'), sceneClear = $('#scene-upload-clear'), sceneStatus = $('#scene-upload-status');
    if (sceneInput) {
      sceneInput.addEventListener('change', () => {
        const file = sceneInput.files && sceneInput.files[0];
        if (!file) return;
        if (file.type && !/^image\//.test(file.type)) {
          if (sceneStatus) sceneStatus.textContent = 'Please choose an image file (WebP, PNG or JPG).';
          sceneInput.value = '';
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          uploads.scene = String(reader.result);
          scene = 'image';
          if (sceneStatus) sceneStatus.textContent = `${file.name} — loaded locally, never uploaded, not saved.`;
          syncHost(); updateSceneUI(); updateChrome();
        };
        reader.onerror = () => { if (sceneStatus) sceneStatus.textContent = 'Could not read that image — try another file.'; };
        reader.readAsDataURL(file);
      });
      if (sceneClear) sceneClear.addEventListener('click', () => {
        uploads.scene = null;
        sceneInput.value = '';
        if (sceneStatus) sceneStatus.textContent = 'No image chosen (built-in scenes only).';
        if (scene === 'image') scene = presetSceneSrc ? 'image' : 'auto';
        syncHost(); updateSceneUI(); updateChrome();
      });
    }

    /* ---- Screen Size controls (wallpaper page only) ---- */
    $$('.size-chip[data-size]').forEach(b => b.addEventListener('click', () => setScreenPreset(b.dataset.size)));
    $$('.ratio-chip').forEach(b => b.addEventListener('click', () => {
      setScreenCustom(+b.dataset.w, +b.dataset.h, `Aspect ${b.dataset.ratio} — set to ${b.dataset.w} × ${b.dataset.h} px.`);
    }));
    const swapBtn = $('#swap-wh');
    const customToggle = $('#custom-toggle'), customPanel = $('#custom-size');
    if (customToggle && customPanel) {
      customToggle.addEventListener('click', () => {
        const open = !customPanel.classList.contains('is-open');
        customPanel.classList.toggle('is-open', open);
        customToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    }
    if (swapBtn) swapBtn.addEventListener('click', () => {
      if (!isWallpaper()) return;
      const w = screenW; screenW = screenH; screenH = w;
      screenId = 'custom';
      syncHost(); updateScreenUI(); fitPreview(); saveSettings(); clearHashOnEdit();
      const st = $('#size-status'); if (st) st.textContent = `Swapped to ${screenW} × ${screenH} px (portrait Width × Height).`;
    });
    const wInput = $('#screen-w'), hInput = $('#screen-h');
    function parseWxH(str) {
      const m = String(str || '').match(/\d{2,4}/g);
      if (!m || m.length < 2) return null;
      return { w: +m[0], h: +m[1] };
    }
    [wInput, hInput].forEach(inp => {
      if (!inp) return;
      inp.addEventListener('input', () => {
        const w = parseInt(wInput.value, 10), h = parseInt(hInput.value, 10);
        if (w >= 1 && h >= 1) setScreenCustom(w, h);
      });
      inp.addEventListener('paste', () => {
        window.setTimeout(() => {
          const parsed = parseWxH(inp.value);
          if (parsed) {
            let w = parsed.w, h = parsed.h, swapped = false;
            if (w > h) { const t = w; w = h; h = t; swapped = true; }   // tolerant: long side first -> portrait
            setScreenCustom(w, h, swapped ? `Detected long-side-first ${parsed.w} × ${parsed.h} — switched to portrait ${w} × ${h} px.` : null);
          }
        }, 0);
      });
      inp.addEventListener('change', () => {
        const w = parseInt(wInput.value, 10), h = parseInt(hInput.value, 10);
        const cw = clampScreen(Number.isFinite(w) ? w : screenW), ch = clampScreen(Number.isFinite(h) ? h : screenH);
        if (cw !== w || ch !== h) {
          screenId = 'custom'; screenW = cw; screenH = ch;
          syncHost(); updateScreenUI(); fitPreview(); saveSettings(); clearHashOnEdit();
          const st = $('#size-status'); if (st) st.textContent = `Width and Height are limited to ${SCREEN_MIN}–${SCREEN_MAX} px — set to ${cw} × ${ch} px.`;
          return;
        }
      });
    });
    const useMyBtn = $('#use-my-screen');
    if (useMyBtn) useMyBtn.addEventListener('click', () => {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(window.screen.width * dpr), h = Math.round(window.screen.height * dpr);
      if (!w || !h) return;
      let fw = w, fh = h;
      if (fw > fh) { const t = fw; fw = fh; fh = t; }
      setScreenCustom(fw, fh, `Detected ${fw} × ${fh} px (${window.screen.width} × ${window.screen.height} CSS px × ${dpr.toFixed(2)} DPR).`);
    });
    const diagInput = $('#screen-diag');
    if (diagInput) diagInput.addEventListener('input', updatePpi);

    /* ---- Mystery Mode ---- */
    const mysteryToggle = $('#mystery-toggle');
    if (mysteryToggle) {
      mysteryToggle.checked = mysteryOn;
      mysteryToggle.addEventListener('change', () => {
        mysteryOn = !!mysteryToggle.checked;
        draftMystery[TPL] = mysteryOn;
        syncHost();
        clearHashOnEdit();
        scheduleDraftSave(TPL);
        scheduleRender();
        const st = $('#size-status');
        if (mysteryOn) updateRevealStatus('Mystery Mode on — the destination shows as “???” and the QR opens the reveal link.');
        else updateRevealStatus('Mystery Mode off — the card shows the real details again.');
        fitPreview();
      });
    }
    const copyRevealBtn = $('#copy-reveal');
    if (copyRevealBtn) copyRevealBtn.addEventListener('click', async () => {
      if (!mysteryOn) {
        mysteryOn = true;
        if (mysteryToggle) mysteryToggle.checked = true;
        draftMystery[TPL] = true;
        syncHost(); scheduleDraftSave(TPL); render();
      }
      const rv = buildRevealUrl();
      let copied = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(rv.url); copied = true; }
      } catch (e) { copied = false; }
      updateRevealStatus((copied ? 'Reveal link copied ✓ · ' : 'Reveal link ready: ') + rv.code.slice(0, 12) + '… (' + rv.url.length + ' chars, stored in the QR only)');
      window.__gpLastReveal = rv;
    });

    setupEsimSmartFields();
    setupUpload('es-upload', 'es-upload-clear', 'es-upload-status', 'esim', 'No image chosen (the SM-DP+ Address + Matching ID above are used).');
    setupUpload('st-upload', 'st-upload-clear', 'st-upload-status', 'sticker', 'No image chosen (a built-in sticker illustration is shown).');

    const resetBtn = $('#reset-sample');
    if (resetBtn) resetBtn.addEventListener('click', () => {
      state[TPL] = JSON.parse(JSON.stringify(DEFAULTS[TPL]));
      styles[TPL] = STYLE_DEFAULT[TPL];
      if (TPL === 'esim') uploads.esim = null;
      if (TPL === 'sticker') uploads.sticker = null;
      if (draftTimers[TPL]) { window.clearTimeout(draftTimers[TPL]); draftTimers[TPL] = 0; }
      lsRemove(LS + 'draft.' + TPL);
      hydrateInputs();
      root.dataset.style = styles[TPL];
      syncHost(); updateStyleChips(); syncUploadUI(); clearHashOnEdit(); render(); fitPreview();
      resetBtn.textContent = 'Sample text restored ✓';
      window.setTimeout(() => { resetBtn.textContent = "Restore this template's sample text"; }, 1600);
    });

    const clearBtn = $('#clear-drafts');
    if (clearBtn) clearBtn.addEventListener('click', () => {
      Object.keys(draftTimers).forEach(k => { if (draftTimers[k]) { window.clearTimeout(draftTimers[k]); draftTimers[k] = 0; } });
      Object.keys(DEFAULTS).forEach(tpl => {
        lsRemove(LS + 'draft.' + tpl);
        state[tpl] = JSON.parse(JSON.stringify(DEFAULTS[tpl]));
        styles[tpl] = STYLE_DEFAULT[tpl];
      });
      uploads.esim = null; uploads.sticker = null; uploads.scene = null;
      lsRemove(LS + 'settings');
      styleId = stylePicksForTpl(TPL)[0];
      scene = 'auto';
      screenId = 'iphone-pro'; screenW = 1179; screenH = 2556;
      mysteryOn = false;
      Object.keys(draftMystery).forEach(k => { draftMystery[k] = false; });
      if (mysteryToggle) mysteryToggle.checked = false;
      root.dataset.page = 'letter';
      root.dataset.layout = 'single';
      root.dataset.view = 'card';
      syncHost();
      applySettings(null, true);
      hydrateInputs();
      root.dataset.style = styles[TPL];
      syncHost(); updateStyleChips(); syncUploadUI(); clearHashOnEdit(); render(); fitPreview();
      const old = clearBtn.textContent;
      clearBtn.textContent = 'All drafts cleared ✓';
      window.setTimeout(() => { clearBtn.textContent = old; }, 1600);
    });

    /* Export buttons — every one lazily imports export.js on click */
    const printBtn = $('#print-btn');
    if (printBtn) printBtn.addEventListener('click', async () => {
      try {
        const mod = await loadExport();
        await mod.runExport('print', null, { setStatus: setStatus });
      } catch (err) {
        console.warn('GiftPass print failed:', err);
        window.print();
      }
    });
    const pngBtn = $('#download-png');
    if (pngBtn) pngBtn.addEventListener('click', () => imageExport('png'));
    const jpgBtn = $('#download-jpg');
    if (jpgBtn) jpgBtn.addEventListener('click', () => imageExport('jpg'));

    const shareBtn = $('#share-copy');
    if (shareBtn) shareBtn.addEventListener('click', () => { copyShareLink(); });

    /* “Remove watermark · $2.99 one-time” — only ever shown next to the export
       steps. entitlement.js is the single entry point; with checkout not
       connected it returns the honest launch-soon message (no fake charge). */
    const payModal = $('#pay-modal');
    let payLastFocus = null;
    let entMod = null;
    async function loadEnt() { if (!entMod) entMod = await import('/entitlement.js?v=' + VERSION); return entMod; }
    function openPayModal() {
      if (!payModal) return;
      payLastFocus = document.activeElement;
      payModal.hidden = false;
      document.body.style.overflow = 'hidden';
      const closeBtn = $('#pay-close');
      if (closeBtn) closeBtn.focus();
    }
    function closePayModal() {
      if (!payModal || payModal.hidden) return;
      payModal.hidden = true;
      document.body.style.overflow = '';
      if (payLastFocus && typeof payLastFocus.focus === 'function') payLastFocus.focus();
    }
    if (payModal) {
      const px = $('#pay-x'), pclose = $('#pay-close');
      if (px) px.addEventListener('click', closePayModal);
      if (pclose) pclose.addEventListener('click', closePayModal);
      payModal.addEventListener('click', e => { if (e.target === payModal) closePayModal(); });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && !payModal.hidden) { e.preventDefault(); closePayModal(); } });
    }

    /* Restore-code flow: GET /verify?token=…&app=giftpass through entitlement.js */
    const payRestoreInput = $('#pay-restore-input'), payRestoreBtn = $('#pay-restore-btn'), payRestoreMsg = $('#pay-restore-msg');
    async function doPayRestore() {
      if (!payRestoreInput || !payRestoreMsg) return;
      const code = payRestoreInput.value.trim();
      if (!code) { payRestoreMsg.textContent = 'Paste your restore code first.'; payRestoreMsg.classList.add('is-error'); return; }
      if (payRestoreBtn) payRestoreBtn.disabled = true;
      payRestoreMsg.classList.remove('is-error');
      payRestoreMsg.textContent = 'Checking your restore code…';
      let res;
      try { const ent = await loadEnt(); res = await ent.restoreWithCode(code); }
      catch (err) { res = { ok: false, message: 'Verification failed — please try again.' }; }
      if (payRestoreBtn) payRestoreBtn.disabled = false;
      if (res && res.ok) {
        payRestoreMsg.textContent = 'Restored — clean HD export is unlocked on this browser.';
        await syncUnlockUi();
        setStatus('Unlock restored — clean HD export enabled ✓', 'is-ok');
        window.setTimeout(closePayModal, 900);
      } else {
        payRestoreMsg.textContent = (res && res.message) || 'That restore code could not be verified.';
        payRestoreMsg.classList.add('is-error');
      }
    }
    if (payRestoreBtn) payRestoreBtn.addEventListener('click', doPayRestore);
    if (payRestoreInput) payRestoreInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doPayRestore(); } });

    const UNLOCK_LABEL = 'Remove watermark · $2.99 one-time';
    async function syncUnlockUi() {
      const ent = await loadEnt();
      const paid = ent.hasEntitlement();
      const ub = $('#unlock-btn');
      if (ub) {
        ub.dataset.unlocked = paid ? '1' : '';
        ub.textContent = paid ? 'Unlocked · Copy restore code' : UNLOCK_LABEL;
        ub.setAttribute('aria-label', paid ? 'Unlocked. Copy your restore code' : UNLOCK_LABEL);
      }
      const sub = $('#sheet-unlock-btn');
      if (sub) {
        const subLbl = sub.querySelector('.su-main-text');
        const label = paid ? 'Unlocked · Copy restore code' : UNLOCK_LABEL;
        if (subLbl) subLbl.textContent = label; else sub.textContent = label;
        const subNote = sub.querySelector('.su-sub');
        if (subNote) subNote.textContent = paid
          ? 'Unlocked on this device — your restore code works on any device'
          : 'No strip · 3× HD PNG + print-ready PDF · one-time unlock, restore code for any device';
      }
      window.__gpUnlocked = paid;
      return paid;
    }
    const unlockBtn = $('#unlock-btn');
    if (unlockBtn) unlockBtn.addEventListener('click', async () => {
      try {
        const ent = await loadEnt();
        if (ent.hasEntitlement()) {
          const code = ent.getRestoreCode();
          let copied = false;
          try { if (navigator.clipboard && navigator.clipboard.writeText && code) { await navigator.clipboard.writeText(code); copied = true; } } catch (err) { copied = false; }
          setStatus(copied ? 'Restore code copied — save it somewhere safe. Paste it under “Already paid? Restore with code” on another device.' : 'Copy blocked by the browser — open the browser console and read localStorage key giftpass.entitlement.v1.', copied ? 'is-ok' : '');
          return;
        }
        const res = ent.requestUnlockCheckout();
        const msgEl = $('#pay-desc');
        if (msgEl && res && res.message) msgEl.textContent = res.message;
        window.__gpUnlock = res;
      } catch (err) {
        console.warn('GiftPass entitlement module failed:', err);
      }
      openPayModal();
    });
    syncUnlockUi();
    loadEnt().then((ent) => ent.consumeReturnSession()).then((res) => {
      if (!res) return;
      window.__gpUnlockReturn = res;
      if (res.ok) { syncUnlockUi(); setStatus('Payment confirmed — clean HD export unlocked ✓', 'is-ok'); }
      else setStatus(res.message || 'We could not verify that payment.', 'is-error');
    }).catch(() => {});

    /* Mobile tabs */
    $$('.mobile-tab').forEach(b => {
      b.addEventListener('click', () => setMobileTab(b.dataset.tab));
      b.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const next = b.dataset.tab === 'edit' ? 'preview' : 'edit';
        setMobileTab(next);
        const nb = $(next === 'edit' ? '#tab-edit' : '#tab-preview');
        if (nb) nb.focus();
      });
    });
    if (hadShared) {
      const banner = $('#share-banner');
      if (banner) banner.hidden = false;
    }

    initRevealView();

    window.addEventListener('beforeprint', updatePageRule);
    window.addEventListener('pagehide', flushDraftSave);
    window.addEventListener('beforeunload', flushDraftSave);

    updatePageRule();
    render();
    fitPreview();

    window.addEventListener('resize', requestFit);

    /* Debug / test surface */
    window.__gp = {
      version: VERSION,
      template: TPL,
      getState: () => JSON.parse(JSON.stringify(state[TPL])),
      getStyle: () => styles[TPL],
      getStyleId: () => styleId,
      getScene: () => effectiveScene(),
      getScreen: () => ({ id: screenId, w: screenW, h: screenH, cardH: cardHeight() }),
      getMystery: () => mysteryOn,
      getLpa: () => {
        if (TPL !== 'esim') return '';
        const s = String(state.esim.smdp || '').trim(), m = String(state.esim.matchingId || '').trim();
        return (s && m) ? ('LPA:1$' + s + '$' + m) : '';
      },
      setStatus: setStatus
    };
    try {
      performance.mark('gp:ready');
      window.__gpReadyAt = Math.round(performance.now());
    } catch (e) { /* ignore */ }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
