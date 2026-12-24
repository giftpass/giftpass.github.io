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
    const quiet = 2, total = qr.size + quiet * 2;
    let rects = '';
    for (let r = 0; r < qr.size; r++) {
      const row = qr.modules[r];
      let c = 0;
      while (c < qr.size) {
        if (row[c]) {
          let w = 1;
          while (c + w < qr.size && row[c + w]) w++;
          rects += `<rect x="${c + quiet}" y="${r + quiet}" width="${w}" height="1"/>`;
          c += w;
        } else c++;
      }
    }
    el.innerHTML = `<svg viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true" data-qr-version="${qr.version}">${rects}</svg>`;
    return true;
  }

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
      venue: 'Beacon Theatre', city: 'New York, NY',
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
      lpa: 'LPA:1$rsp.example.com$MATCHING-ID-DEMO',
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
    sticker: { name: 'Sticker Pack Gift Card', short: 'Sticker Gift Card' }
  };
  const THEME_META = {
    midnight: 'Midnight Gold',
    ivory: 'Ivory Cream',
    navy: 'Classic Navy',
    rose: 'Rose Champagne'
  };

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
    sticker: ['kawaii', 'pop', 'note']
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
    note: { name: 'Minimal Note', note: 'Quiet note, ruled lines' }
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

  /* ---------- Draft storage (localStorage only, per template) ---------- */
  const LS = 'giftpass.v2.';
  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* storage unavailable */ } }
  function lsRemove(k) { try { window.localStorage.removeItem(k); } catch (e) { /* storage unavailable */ } }

  const state = {};
  const styles = {};
  const uploads = { esim: null, sticker: null };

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
          }
          if (d.style && STYLE_SETS[tpl].indexOf(d.style) !== -1) styles[tpl] = d.style;
        }
      } catch (e) { /* ignore malformed draft */ }
    }
  });

  let watermarkOn = true;

  function saveDraft(tpl) {
    lsSet(LS + 'draft.' + tpl, JSON.stringify({ fields: state[tpl], style: styles[tpl] }));
  }
  function saveSettings() {
    lsSet(LS + 'settings', JSON.stringify({ theme: root.dataset.theme, page: root.dataset.page, layout: root.dataset.layout }));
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

    const esim = {
      kindLabel: state.esim.kind === 'calls' ? 'DATA + CALLS eSIM' : 'DATA-ONLY eSIM',
      lpaDisplay: String(state.esim.lpa || '').trim() || 'No LPA code added',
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
    if (derived[group] && Object.prototype.hasOwnProperty.call(derived[group], field)) {
      const v = derived[group][field];
      return v === '' ? '—' : v;
    }
    const raw = state[group] && state[group][field] !== undefined ? String(state[group][field]).trim() : '';
    return raw || '—';
  }

  /* ---------- Deterministic decorative QR + barcode (boarding/concert) ---------- */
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

  /* ---------- Empty-state helpers for local QR cards ---------- */
  function renderDynamicQR() {
    /* eSIM card: uploaded screenshot wins, otherwise a real QR from the LPA string */
    const es = state.esim;
    const lpa = String(es.lpa || '').trim();
    const up = uploads.esim;
    const esImg = $('#esim-qr-img'), esQr = $('#qr-esim'), esEmpty = $('#esim-qr-empty'), esCap = $('#esim-qr-cap');
    if (esImg && esQr && esEmpty) {
      esImg.hidden = !up;
      if (up) {
        if (esImg.dataset.src !== up) { esImg.src = up; esImg.dataset.src = up; }
        esQr.hidden = true; esEmpty.hidden = true;
        if (esCap) esCap.textContent = 'UPLOADED QR · STAYS ON THIS DEVICE';
      } else {
        esImg.removeAttribute('src'); esImg.dataset.src = '';
        if (lpa) {
          const ok = drawQR(esQr, lpa);
          esQr.hidden = !ok;
          esEmpty.hidden = ok;
          if (esCap) esCap.textContent = ok ? 'SCAN IN eSIM SETTINGS · GENERATED ON-DEVICE' : 'CODE TOO LONG FOR A SINGLE QR';
        } else {
          esQr.hidden = true; esQr.innerHTML = '';
          esEmpty.hidden = false;
          if (esCap) esCap.textContent = 'ADD A CODE OR SCREENSHOT IN THE EDITOR';
        }
      }
    }

    /* Social profile QR */
    const sUrl = safeHttpUrl(state.social.url);
    $$('.js-social-qr').forEach(el => {
      el.hidden = !sUrl;
      if (sUrl) drawQR(el, sUrl); else el.innerHTML = '';
    });
    $$('.js-social-empty').forEach(el => { el.hidden = !!sUrl; });

    /* Occasion optional link QR */
    const oLink = safeHttpUrl(state.occasion.link);
    $$('.js-occasion-qr-wrap').forEach(w => { w.hidden = !oLink; });
    if (oLink) $$('.js-occasion-qr').forEach(el => drawQR(el, oLink));

    /* Invitation RSVP / map QR */
    const iLink = safeHttpUrl(state.invitation.rsvp);
    $$('.js-inv-rsvp-wrap').forEach(w => { w.hidden = !iLink; });
    if (iLink) $$('.js-invitation-qr').forEach(el => drawQR(el, iLink));

    /* Gift card optional redemption link QR */
    const gLink = safeHttpUrl(state.giftcard.link);
    $$('.js-gc-link-wrap').forEach(w => { w.hidden = !gLink; });
    if (gLink) $$('.js-giftcard-qr').forEach(el => drawQR(el, gLink));

    /* Sticker pack optional link QR + local preview upload */
    const stLink = safeHttpUrl(state.sticker.link);
    $$('.js-sticker-link-wrap').forEach(w => { w.hidden = !stLink; });
    if (stLink) $$('.js-sticker-qr').forEach(el => drawQR(el, stLink));
    const stImg = $('#sticker-preview-img'), stDefault = $('#sticker-art-default'), stUp = uploads.sticker;
    if (stImg && stDefault) {
      stImg.hidden = !stUp; stDefault.hidden = !!stUp;
      if (stUp) { if (stImg.dataset.src !== stUp) { stImg.src = stUp; stImg.dataset.src = stUp; } }
      else { stImg.removeAttribute('src'); stImg.dataset.src = ''; }
    }

    /* URL hints */
    updateUrlHint('#so-url-hint', state.social.url, 'That doesn’t look like a full http:// or https:// link — the QR stays hidden.');
    updateUrlHint('#oc-link-hint', state.occasion.link, 'Only a full http:// or https:// link becomes a QR code — this one is ignored, so no QR is shown.');
    updateUrlHint('#in-rsvp-hint', state.invitation.rsvp, 'Only a full http:// or https:// link becomes a QR code — this one is ignored, so no QR is shown.');
    updateUrlHint('#gc-link-hint', state.giftcard.link, 'Only a full http:// or https:// link becomes a QR code — this one is ignored, so no QR is shown.');
    updateUrlHint('#st-link-hint', state.sticker.link, 'Only a full http:// or https:// link becomes a QR code — this one is ignored, so no QR is shown.');
  }

  function updateUrlHint(sel, value, invalidMsg) {
    const el = $(sel);
    if (!el) return;
    if (!el.dataset.base) el.dataset.base = el.textContent;
    const raw = String(value || '').trim();
    if (raw && !safeHttpUrl(raw)) {
      el.textContent = invalidMsg;
      el.classList.add('hint-error');
    } else {
      el.textContent = el.dataset.base;
      el.classList.remove('hint-error');
    }
  }

  /* ---------- Render the live preview ---------- */
  function render() {
    const d = derive();

    $$('[data-bind]').forEach(el => {
      if (el.classList.contains('gc-code')) return;
      el.textContent = resolve(el.dataset.bind, d);
    });

    $$('[data-from]').forEach(el => {
      const host = el.closest('.ticket');
      const ftpl = host ? host.dataset.ticket : root.dataset.template;
      const has = ftpl && state[ftpl] && Object.prototype.hasOwnProperty.call(state[ftpl], 'from') && cleanFromName(state[ftpl].from);
      el.hidden = !has;
    });

    const gcCode = $('#gc-code');
    if (gcCode) renderGiftCode(gcCode, d.giftcard.codeDisplay);

    $$('[data-counter-for]').forEach(el => {
      const input = document.getElementById(el.dataset.counterFor);
      if (input) el.textContent = `${input.value.length} / ${input.maxLength}`;
    });

    /* hotel perks */
    const perksEl = $('#hotel-perks');
    const perksRow = $('.th-perks-row');
    if (perksEl) {
      const perks = state.hotel.perks.split(/[,\n]/).map(s => s.trim()).filter(Boolean).slice(0, 7);
      perksEl.innerHTML = '';
      if (perks.length) {
        if (perksRow) perksRow.hidden = false;
        perks.forEach(p => {
          const li = document.createElement('li');
          li.textContent = p;
          perksEl.appendChild(li);
        });
      } else if (perksRow) perksRow.hidden = true;
    }

    /* dinner treats */
    const treatsEl = $('#dinner-treats');
    const treatsRow = $('.td-treats-row');
    if (treatsEl) {
      const items = state.dinner.treats.split(/[,\n]/).map(s => s.trim()).filter(Boolean).slice(0, 6);
      treatsEl.innerHTML = '';
      if (items.length) {
        if (treatsRow) treatsRow.hidden = false;
        items.forEach(p => {
          const li = document.createElement('li');
          li.textContent = p;
          treatsEl.appendChild(li);
        });
      } else if (treatsRow) treatsRow.hidden = true;
    }

    renderDecorativeQR($('#qr-boarding'), JSON.stringify(state.boarding));
    renderBarcode($('#barcode-boarding'), JSON.stringify(state.boarding) + d.boarding.serial);
    renderBarcode($('#barcode-concert'), JSON.stringify(state.concert) + d.concert.serial);

    renderDynamicQR();
    updatePresetChips();
    updateChrome();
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
    const tpl = root.dataset.template;
    const theme = root.dataset.theme;
    const page = root.dataset.page;
    const layout = root.dataset.layout;

    root.dataset.socialFormat = state.social.format === 'tent' ? 'tent' : 'card';
    root.dataset.occasionFormat = state.occasion.format === 'flat' ? 'flat' : 'fold';

    const summary = $('#editor-summary');
    if (summary && TEMPLATE_META[tpl]) {
      const st = STYLE_META[styles[tpl]];
      summary.textContent = `${TEMPLATE_META[tpl].name} · ${THEME_META[theme]}${st ? ' · ' + st.name : ''}`;
    }

    const sizeLabel = $('#sheet-size-label');
    if (sizeLabel) sizeLabel.textContent = page === 'a4' ? 'A4 · 210 × 297 MM' : 'US LETTER · 8.5 × 11 IN';

    const layoutLabel = $('#sheet-layout-label');
    if (layoutLabel) layoutLabel.textContent = layout === 'envelope'
      ? 'CARD + FOLDING ENVELOPE · PRINT AT 100%'
      : 'SINGLE FRAMED CARD · PRINT AT 100%';

    const stageState = $('#stage-state');
    if (stageState) stageState.textContent = watermarkOn ? 'PREVIEW · WATERMARK ON' : 'CLEAN PREVIEW · WATERMARK OFF';

    const swState = $('#wm-switch-state');
    if (swState) swState.textContent = watermarkOn ? 'ON' : 'OFF';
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

  /* ---------- Style preset chips ---------- */
  function buildStyleChips() {
    const host = $('#style-groups');
    if (!host) return;
    host.innerHTML = '';
    Object.keys(STYLE_SETS).forEach(tpl => {
      const g = document.createElement('div');
      g.className = 'style-group';
      g.dataset.styleGroup = tpl;
      g.hidden = tpl !== root.dataset.template;
      STYLE_SETS[tpl].forEach(key => {
        const meta = STYLE_META[key];
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'style-chip';
        b.dataset.style = key;
        b.dataset.for = tpl;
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
        b.addEventListener('click', () => chooseStyle(key));
        g.appendChild(b);
      });
      host.appendChild(g);
    });
  }

  function updateStyleChips() {
    const tpl = root.dataset.template;
    $$('.style-group').forEach(g => { g.hidden = g.dataset.styleGroup !== tpl; });
    $$('.style-chip').forEach(b => {
      const on = b.dataset.for === tpl && b.dataset.style === styles[tpl];
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function chooseStyle(key) {
    const tpl = root.dataset.template;
    if (!STYLE_SETS[tpl] || STYLE_SETS[tpl].indexOf(key) === -1) return;
    styles[tpl] = key;
    root.dataset.style = key;
    saveDraft(tpl);
    updateStyleChips();
    render();
  }

  function updatePresetChips() {
    $$('.preset-chip').forEach(btn => {
      const [g, f] = btn.dataset.target.split('.');
      const on = state[g] && String(state[g][f]) === btn.dataset.value;
      btn.classList.toggle('is-active', !!on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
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
    });
  }
  function syncUploadUI() {
    const esClear = $('#es-upload-clear'), stClear = $('#st-upload-clear');
    const esStatus = $('#es-upload-status'), stStatus = $('#st-upload-status');
    if (esStatus) esStatus.textContent = uploads.esim ? 'Uploaded image is used on the card and is not saved.' : 'No image chosen (the LPA string above is used).';
    if (esClear) esClear.hidden = !uploads.esim;
    if (stStatus) stStatus.textContent = uploads.sticker ? 'Uploaded image is shown on the card and is not saved.' : 'No image chosen (a built-in sticker illustration is shown).';
    if (stClear) stClear.hidden = !uploads.sticker;
  }

  function activateTemplate(tpl) {
    root.dataset.template = tpl;
    root.dataset.style = styles[tpl] || STYLE_DEFAULT[tpl];
    $$('.template-fields').forEach(fs => { fs.hidden = fs.dataset.fields !== tpl; });
    updateStyleChips();
    render();
    fitPreview();
  }

  function applySettings(s) {
    if (s) {
      if (['midnight', 'ivory', 'navy', 'rose'].indexOf(s.theme) !== -1) root.dataset.theme = s.theme;
      if (['letter', 'a4'].indexOf(s.page) !== -1) root.dataset.page = s.page;
      if (['single', 'envelope'].indexOf(s.layout) !== -1) root.dataset.layout = s.layout;
    }
    const th = root.dataset.theme, pg = root.dataset.page, ly = root.dataset.layout;
    $$('input[name="theme"]').forEach(r => { r.checked = r.value === th; });
    $$('input[name="pagesize"]').forEach(r => { r.checked = r.value === pg; });
    $$('input[name="layout"]').forEach(r => { r.checked = r.value === ly; });
    updatePageRule();
  }

  /* ---------- Init ---------- */
  function init() {
    const savedSettingsRaw = lsGet(LS + 'settings');
    if (savedSettingsRaw) {
      try {
        const s = JSON.parse(savedSettingsRaw);
        applySettings(s);
      } catch (e) { applySettings(null); }
    } else {
      applySettings(null);
    }

    buildStyleChips();
    hydrateInputs();
    setupConcertClip();
    root.dataset.style = styles[root.dataset.template] || STYLE_DEFAULT[root.dataset.template];
    updateStyleChips();
    syncUploadUI();

    $$('input[name="template"]').forEach(r => r.addEventListener('change', () => {
      if (!r.checked) return;
      activateTemplate(r.value);
      requestAnimationFrame(fitPreview);
    }));

    $$('input[name="theme"]').forEach(r => r.addEventListener('change', () => {
      if (!r.checked) return;
      root.dataset.theme = r.value;
      saveSettings();
      render();
    }));

    $$('input[name="pagesize"]').forEach(r => r.addEventListener('change', () => {
      if (!r.checked) return;
      root.dataset.page = r.value;
      saveSettings();
      updatePageRule();
      render();
      requestAnimationFrame(fitPreview);
    }));

    $$('input[name="layout"]').forEach(r => r.addEventListener('change', () => {
      if (!r.checked) return;
      root.dataset.layout = r.value;
      saveSettings();
      render();
      requestAnimationFrame(fitPreview);
    }));

    const form = $('#editor-form');
    if (form) {
      const onModel = e => {
        const t = e.target;
        if (!t || !t.dataset || !t.dataset.model) return;
        if (t.type === 'radio' && !t.checked) return;
        const [g, f] = t.dataset.model.split('.');
        if (!state[g]) return;
        if (t.type === 'checkbox') state[g][f] = !!t.checked;
        else state[g][f] = t.value;
        if (g === root.dataset.template) saveDraft(g);
        render();
        requestAnimationFrame(fitPreview);
      };
      form.addEventListener('input', onModel);
      form.addEventListener('change', onModel);
    }

    $$('.preset-chip').forEach(btn => btn.addEventListener('click', () => {
      const [g, f] = btn.dataset.target.split('.');
      if (!state[g]) return;
      state[g][f] = btn.dataset.value;
      $$(`[data-model="${btn.dataset.target}"]`).forEach(inp => { inp.value = btn.dataset.value; });
      if (g === root.dataset.template) saveDraft(g);
      render();
    }));

    setupUpload('es-upload', 'es-upload-clear', 'es-upload-status', 'esim', 'No image chosen (the LPA string above is used).');
    setupUpload('st-upload', 'st-upload-clear', 'st-upload-status', 'sticker', 'No image chosen (a built-in sticker illustration is shown).');

    const wmToggle = $('#watermark-toggle');
    if (wmToggle) wmToggle.addEventListener('change', () => setWatermark(!wmToggle.checked));

    const resetBtn = $('#reset-sample');
    if (resetBtn) resetBtn.addEventListener('click', () => {
      const tpl = root.dataset.template;
      state[tpl] = JSON.parse(JSON.stringify(DEFAULTS[tpl]));
      styles[tpl] = STYLE_DEFAULT[tpl];
      if (tpl === 'esim') uploads.esim = null;
      if (tpl === 'sticker') uploads.sticker = null;
      lsRemove(LS + 'draft.' + tpl);
      hydrateInputs();
      root.dataset.style = styles[tpl];
      updateStyleChips();
      syncUploadUI();
      render();
      resetBtn.textContent = 'Sample text restored ✓';
      window.setTimeout(() => { resetBtn.textContent = "Restore this template's sample text"; }, 1600);
    });

    const clearBtn = $('#clear-drafts');
    if (clearBtn) clearBtn.addEventListener('click', () => {
      Object.keys(DEFAULTS).forEach(tpl => {
        lsRemove(LS + 'draft.' + tpl);
        state[tpl] = JSON.parse(JSON.stringify(DEFAULTS[tpl]));
        styles[tpl] = STYLE_DEFAULT[tpl];
      });
      uploads.esim = null; uploads.sticker = null;
      lsRemove(LS + 'settings');
      root.dataset.theme = 'midnight';
      root.dataset.page = 'letter';
      root.dataset.layout = 'single';
      applySettings(null);
      hydrateInputs();
      root.dataset.style = styles[root.dataset.template];
      updateStyleChips();
      syncUploadUI();
      render();
      requestAnimationFrame(fitPreview);
      const old = clearBtn.textContent;
      clearBtn.textContent = 'All drafts cleared ✓';
      window.setTimeout(() => { clearBtn.textContent = old; }, 1600);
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
