/* ==========================================================================
   GiftPass v3 — export.js
   Loaded ONLY on demand (dynamic import from app.js when the visitor clicks
   Print / Download PNG / Download JPG). Zero dependencies, zero network.
   - Renders the current card (with its Shadow-DOM card.css) through an SVG
     <foreignObject> → <canvas> → PNG / JPG download.
   - Free tier  : 1× resolution, plus a slim 22px brand strip at the bottom
                  (≈5 % of the 440px card) in the template's own palette:
                  “Made with GiftPass · giftpass.github.io”.
   - Paid tier  : 3× HD PNG / JPG and vector PDF (text layer) with NO strip —
                  only when entitlement.js reports canExportClean() true
                  (a verified one-time $2.99 unlock; checkout not connected yet).
   - If rasterisation fails the caller gets { ok:false } and shows an honest
     "use Print / Save as PDF or take a screenshot" fallback — never a lie.
   ========================================================================== */
import { canExportClean, verifyBeforeCleanExport } from './entitlement.js?v=20261225v1';

const VERSION = '20261225v1';
const CARD_H = 440;      // default card height (wallpaper = 1280)
const CARD_W = 720;

/* Phone wallpaper: palette (style) → real 9:16 art file (same mapping as card.css) */
const WALLPAPER_ART = {
  midnight: '07-cyber-rain.webp', ivory: '17-morning-latte.webp', rose: '03-kyoto-sakura.webp',
  gold: '19-santorini-arch.webp', sage: '06-botanical-mist.webp', ocean: '09-coastal-lighthouse.webp',
  lavender: '15-cloud-horizon.webp', terracotta: '04-terracotta-arches.webp', forest: '12-nordic-cabin.webp',
  espresso: '14-autumn-path.webp', coral: '10-pastel-balloons.webp', slate: '18-deep-jellyfish.webp',
  aurora: '01-aurora-peaks.webp', dune: '05-starry-dunes.webp', mono: '16-retro-astronaut.webp',
  gridnotes: '08-cozy-cat-window.webp', sunset: '02-sunset-waves.webp', mint: '11-monet-lilies.webp',
  film: '20-sky-whale.webp', obsidian: '13-obsidian-gold.webp'
};
const wpArtCache = {};
async function wallpaperArtDataUrl(palette) {
  const file = WALLPAPER_ART[palette];
  if (!file) return '';
  if (wpArtCache[file]) return wpArtCache[file];
  const res = await fetch('/wallpapers/' + file);
  if (!res.ok) throw new Error('wallpaper art HTTP ' + res.status);
  const buf = new Uint8Array(await res.arrayBuffer());
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) bin += String.fromCharCode.apply(null, buf.subarray(i, i + chunk));
  wpArtCache[file] = 'data:image/webp;base64,' + btoa(bin);
  return wpArtCache[file];
}

const FONTS = [
  ['Playfair Display', 'normal', '400 900', 'PlayfairDisplay-700-sub.woff2'],
  ['Playfair Display', 'italic', '400 900', 'PlayfairDisplay-Italic-Variable.woff2'],
  ['Jost', 'normal', '400 500', 'Jost-400-sub.woff2'],
  ['Jost', 'normal', '600 700', 'Jost-600-sub.woff2'],
  ['Jost', 'italic', '400 700', 'Jost-italic-500-sub.woff2'],
  ['Cormorant Garamond', 'normal', '300 700', 'Cormorant-normal-600-sub.woff2'],
  ['Cormorant Garamond', 'italic', '300 700', 'Cormorant-italic-600-sub.woff2'],
  ['Special Elite', 'normal', '400', 'SpecialElite-Regular.woff2']
];

let cssPromise = null;
let fontCssPromise = null;

function transformCss(css, wrapW, wrapH, stripH, stripFont) {
  let out = css.replace(/:host\(([^)]*)\)/g, '.gp-x$1').replace(/:host\b/g, '.gp-x');
  out += '\n.gp-x{width:' + wrapW + 'px;height:' + wrapH + 'px;position:relative;overflow:hidden;background:transparent;}\n'
       + '.gp-x .ticket-scaler{filter:none;}\n'
       + '.gp-x .gp-strip{position:absolute;left:0;right:0;bottom:0;height:' + stripH + 'px;display:flex;align-items:center;justify-content:center;'
       + 'background:var(--t-bg2,#0c1322);color:var(--t-accent,#c9a35c);border-top:1px solid var(--t-line,rgba(201,163,92,.4));'
       + "font-family:var(--font-ui,'Jost',sans-serif);font-weight:600;font-size:" + stripFont + 'px;letter-spacing:.26em;line-height:1;'
       + 'text-transform:uppercase;white-space:nowrap;}\n';
  return out;
}

function fetchCss() {
  if (!cssPromise) {
    cssPromise = fetch('/styles/card.css?v=' + VERSION)
      .then(r => { if (!r.ok) throw new Error('card.css HTTP ' + r.status); return r.text(); });
  }
  return cssPromise;
}

function fetchFontCss() {
  if (!fontCssPromise) {
    fontCssPromise = (async () => {
      const rules = [];
      await Promise.all(FONTS.map(async ([family, style, weight, file]) => {
        try {
          const res = await fetch('/assets/fonts/' + file);
          if (!res.ok) return;
          const buf = new Uint8Array(await res.arrayBuffer());
          let bin = '';
          const chunk = 0x8000;
          for (let i = 0; i < buf.length; i += chunk) {
            bin += String.fromCharCode.apply(null, buf.subarray(i, i + chunk));
          }
          const b64 = btoa(bin);
          rules.push(`@font-face{font-family:'${family}';font-style:${style};font-weight:${weight};font-display:block;src:url(data:font/woff2;base64,${b64}) format('woff2')}`);
        } catch (e) { /* a missing face just falls back */ }
      }));
      return rules.join('\n');
    })();
  }
  return fontCssPromise;
}

function escAttr(v) {
  return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function buildSvg(ctx, rawCss, fontCss, clean) {
  // clean: verified $2.99 unlock (checked with the Worker right before this export) -> HD, no strip
  const cardW = ctx.width || CARD_W;
  const cardH = ctx.height || CARD_H;
  /* free: 1× = the wallpaper's native target width (e.g. 1179 px) or 720 px for cards;
     paid: 3× design canvas (HD, no strip) */
  const scale = clean ? 3 : Math.max(0.25, (ctx.targetWidth || cardW) / cardW);
  const stripH = clean ? 0 : Math.round(cardH * 0.05 / 0.95);   // ≈5 % of the exported height
  const stripFont = Math.max(8, Math.round((stripH || 22) * 0.34));
  const wrapH = clean ? cardH : cardH + stripH;
  const h = ctx.hostData || {};
  const isWallpaper = h.template === 'wallpaper';
  const attrs = [
    'data-palette="' + escAttr(h.palette || 'midnight') + '"',
    'data-pattern="' + escAttr(h.pattern || 'guilloche') + '"',
    'data-frame="' + escAttr(h.frame || 'classic') + '"',
    'data-scene="' + escAttr(h.scene || 'auto') + '"',
    'data-template="' + escAttr(h.template || 'boarding') + '"',
    'data-style="' + escAttr(h.style || 'retro') + '"',
    'data-social-format="' + escAttr(h.socialFormat || 'card') + '"',
    'data-occasion-format="' + escAttr(h.occasionFormat || 'fold') + '"',
    'data-layout="single"',
    'data-page="letter"',
    'data-view="' + (isWallpaper ? 'card' : 'sheet') + '"',
    'data-brand-strip="' + (clean ? 'off' : 'on') + '"'
  ].join(' ');
  const strip = clean ? '' : '<div class="gp-strip" aria-hidden="true">Made with GiftPass · giftpass.github.io</div>';
  const sceneCss = (h.scene === 'image' && h.sceneImage && /^url\(["']?data:/.test(h.sceneImage)) ? '.gp-x{--scene-img:' + h.sceneImage + ';}' : '';
  const artCss = (isWallpaper && h.wallpaperArt)
    ? '.gp-x[data-template="wallpaper"] .tk-bg{background:url(' + JSON.stringify(h.wallpaperArt) + ') center/cover no-repeat !important;}'
    : '';
  /* Wallpaper: render the card itself at 1:1 (720 × cardH) in card view so the 9:16 art
     fills the export canvas; --wp-k mirrors the live preview typography scale. */
  const wpCss = isWallpaper ? '.gp-x[data-template="wallpaper"]{--scale:1;--ticket-h:' + cardH + 'px;--wp-k:' + Math.min(1.35, Math.max(0.72, cardH / 1280)).toFixed(3) + ';}' : '';
  const allCss = fontCss + '\n' + transformCss(rawCss, cardW, wrapH, stripH, stripFont) + sceneCss + artCss + wpCss;
  const xhtml = '<div xmlns="http://www.w3.org/1999/xhtml" class="gp-x" ' + attrs + '><style><![CDATA[\n' + allCss + '\n]]></style>' + ctx.cardXML + strip + '</div>';
  const outW = Math.round(cardW * scale), outH = Math.round(wrapH * scale);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + outW + '" height="' + outH +
    '" viewBox="0 0 ' + cardW + ' ' + wrapH + '"><foreignObject x="0" y="0" width="' + cardW + '" height="' + wrapH + '">' + xhtml + '</foreignObject></svg>';
  return { svg, clean, scale, width: outW, height: outH, wrapH };
}

function loadSvgImage(svg) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('SVG foreignObject rasterisation failed'));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}

function nextFrame() {
  return new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
}

export async function runExport(kind, ctx, hooks = {}) {
  const setStatus = typeof hooks.setStatus === 'function' ? hooks.setStatus : () => {};

  // A clean export (3× HD, no strip) is only granted after the Worker confirms the stored
  // restore code (blocks hand-edited localStorage on the free tier).
  let clean = canExportClean();
  let gateMessage = '';
  if (clean) {
    const gate = await verifyBeforeCleanExport();
    if (gate.ok) {
      clean = true;
    } else if (gate.fallbackFree) {
      clean = false;
      gateMessage = gate.message;
      setStatus(gate.message, 'is-error');
    } else {
      const denied = { ok: false, kind: kind, error: gate.error || 'verify_failed', gateDenied: true, cleared: !!gate.cleared, clean: false, message: gate.message };
      setStatus(gate.message, 'is-error');
      window.__gpLastExport = denied;
      return denied;
    }
  }

  if (kind === 'print') {
    const host = document.getElementById('paper-host');
    // Free print/PDF shows the slim brand strip; a verified unlock hides it.
    if (host) host.dataset.brandStrip = clean ? 'off' : 'on';
    setStatus('', '');
    try { window.print(); } catch (e) { /* user cancelled */ }
    window.__gpLastExport = { ok: true, kind: 'print', clean: clean, brandStrip: !clean };
    return window.__gpLastExport;
  }

  if (kind !== 'png' && kind !== 'jpg') {
    const bad = { ok: false, kind: kind, error: 'unsupported-kind' };
    window.__gpLastExport = bad;
    return bad;
  }

  try {
    setStatus(kind === 'png' ? 'Rendering PNG…' : 'Rendering JPG…', '');
    await nextFrame();                       // let the status text paint first
    if (!ctx || !ctx.cardXML) throw new Error('missing card markup');
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    if (ctx.hostData && ctx.hostData.template === 'wallpaper' && !ctx.hostData.wallpaperArt) {
      try { ctx.hostData.wallpaperArt = await wallpaperArtDataUrl(ctx.hostData.palette); } catch (e) { /* palette fallback */ }
    }

    const [rawCss, fontCss] = await Promise.all([fetchCss(), fetchFontCss()]);
    const built = buildSvg(ctx, rawCss, fontCss, clean);
    const img = await loadSvgImage(built.svg);

    const canvas = document.createElement('canvas');
    canvas.width = built.width;
    canvas.height = built.height;
    const c2d = canvas.getContext('2d');
    if (!c2d) throw new Error('no 2d context');
    if (kind === 'jpg') { c2d.fillStyle = '#ffffff'; c2d.fillRect(0, 0, canvas.width, canvas.height); }
    c2d.imageSmoothingEnabled = true;
    c2d.imageSmoothingQuality = 'high';
    c2d.drawImage(img, 0, 0, canvas.width, canvas.height);

    /* blank-canvas guard: refuse to hand over an empty image */
    const px = c2d.getImageData(0, 0, canvas.width, canvas.height).data;
    let min = 255, max = 0, opaque = 0;
    for (let i = 0; i < px.length; i += 4 * 97) {
      const v = px[i];
      if (v < min) min = v;
      if (v > max) max = v;
      if (px[i + 3] > 0) opaque++;
    }
    if (kind === 'jpg' ? (max - min < 8) : (opaque < 40)) throw new Error('blank raster');

    const mime = kind === 'jpg' ? 'image/jpeg' : 'image/png';
    const blob = await new Promise(r => canvas.toBlob(r, mime, 0.92));
    if (!blob) throw new Error('canvas encode failed');

    const name = (ctx.filename || 'giftpass') + (kind === 'jpg' ? '.jpg' : '.png');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 8000);

    const result = {
      ok: true, kind: kind, width: canvas.width, height: canvas.height,
      scale: built.scale, clean: built.clean, brandStrip: !built.clean, wrapH: built.wrapH,
      bytes: blob.size, name: name, gateMessage: gateMessage
    };
    window.__gpLastExport = result;
    return result;
  } catch (err) {
    const fail = { ok: false, kind: kind, error: String((err && err.message) || err) };
    window.__gpLastExport = fail;
    return fail;
  }
}
