# GiftPass — Surprise Ticket Studio

A 100% browser-only generator for printable **surprise gift tickets**: a vintage gold boarding pass, a live concert / event reveal ticket, and a weekend getaway / hotel voucher. Zero servers, zero uploads, zero dependencies, zero external requests.

- Target production URL: **https://giftpass.github.io/**
- Local folder: `/workspace/work/giftpass-mvp/`
- Status: MVP prototype ready to deploy; checkout is **not** connected yet (see “Payment switch” below).

## What’s inside

| Path | Purpose |
| --- | --- |
| `index.html` | Single-page app: form, live preview, printable sheet, modal, visible FAQ, meta + JSON-LD |
| `styles/app.css` | Design system, 4 ticket themes, 3 ticket layouts, envelope SVG styling, responsive + `@media print` |
| `styles/fonts.css` | Clean `@font-face` rules (1.6 KB) pointing at `assets/fonts/*.woff2` with `font-display: swap` (Playfair Display, Jost, Cormorant Garamond, Special Elite — all SIL OFL); first-screen fonts preloaded in `index.html` |
| `app.js` | Vanilla JS: live binding, date formatting, deterministic decorative QR/barcode, theme/template/paper/layout switching, watermark toggle, modal, print, sheet fitting |
| `assets/fonts/` | Original `.woff2` files + OFL licence texts |
| `assets/favicon.svg`, `assets/og-card.png` | Favicon + 1200×630 social card |
| `robots.txt`, `sitemap.xml` | Basic SEO files for `giftpass.github.io` |
| `tests/qa.py` | Local Playwright acceptance test (desktop 1440×900, mobile 390×844, 12 template/theme combos, print media, 12 PDFs) |
| `tests/review_shots.py` | Screenshot sweep used during visual review |

## Features

- **Three original templates** (switch instantly, each keeps its own copy):
  1. **Vintage Gold Boarding Pass** — passenger, from/to airport codes + cities, date, flight/keepsake no., seat, gate, whisper, perforated tear line with punched notches, decorative QR (explicitly marked *not scannable*), barcode, `← TEAR →`.
  2. **Live Concert / Event Reveal Ticket** — artist/event, venue, city, date & time, seat, dedication; serrated die-cut top/bottom edges, starburst “SURPRISE!” seal, vertical stub.
  3. **Weekend Getaway / Hotel Voucher** — guest, hotel, location, check-in/out (auto night count + cross-year date formatting), room, perk chips, note, embossed “GIFT VOUCHER · WITH LOVE” seal.
- **Legal guardrail on every ticket:** `SURPRISE GIFT VOUCHER · NOT FOR TRAVEL / ENTRY` is printed in a bordered micro-badge on all three designs, and the stub code is captioned `DECORATIVE CODE · NOT SCANNABLE`.
- **Four themes:** Midnight Gold, Ivory Cream, Classic Navy, Rose Champagne (ticket + envelope palette both switch).
- **Live preview:** every keystroke updates the ticket; date inputs produce formatted copy (weekday, 12-hour time, night count, serial numbers).
- **Print layouts:** US Letter & A4; *Single large ticket* (with crop marks) or *Envelope sheet* (ticket + foldable envelope template with dashed cut outline and dotted score lines, sized so the 504 px ticket fits the 510 px centre panel).
- **Privacy promise:** `100% Private · Zero uploads · Works offline` badge in the header; fonts self-hosted; no analytics, no accounts, no storage.
- **Watermark & unlock:** preview shows a restrained diagonal `PREVIEW · GIFTPASS` watermark; `Demo: Toggle Watermark` switch previews the clean version; `Unlock Clean HD PDF — $7.99 One-Time` opens an honest MVP modal (explains that the live store will use Stripe / Lemon Squeezy; no payment is taken now).
- **Print output:** `Print / Save as PDF` yields exactly one page, sharp and **watermark-free** in this prototype (form, top bar, footer, modal and watermark are all excluded in `@media print`).
- **SEO:** `<title>` 59 chars, meta description 129 chars, canonical, OG/Twitter tags, `WebApplication` + `FAQPage` JSON-LD, 4 visible FAQ items matching the JSON-LD verbatim, one `h1`, sitemap + robots.

## Run locally

```bash
cd /workspace/work/giftpass-mvp
python3 -m http.server 8080      # then open http://localhost:8080/
```

Serve over `http://` (not `file://`) when checking the console: the `<link rel=preload crossorigin>` font hints are CORS fetches, which Chromium blocks on `file://` (the CSS `@font-face` files still load there, but the preload logs a console error). On the live `https://giftpass.github.io/` they load cleanly.

## Acceptance test

```bash
# In this sandbox headless Chromium needs the bundled libraries on LD_LIBRARY_PATH:
export LD_LIBRARY_PATH=/workspace/playwright-libs/usr/lib/x86_64-linux-gnu:/workspace/playwright-libs/lib/x86_64-linux-gnu
# run against a local http server so the font preload behaves like production:
python3 -m http.server 8765 --bind 127.0.0.1 &
GP_URL=http://127.0.0.1:8765/index.html python3 tests/qa.py
```

Latest run: **58/58 checks passed** — covering:

- Self-hosted fonts: `styles/fonts.css` is 1.6 KB (was 357 KB base64), `@font-face` → `assets/fonts/*.woff2` with `font-display: swap`, 4 first-screen fonts preloaded in `index.html`, no `data:font` in any stylesheet, all 4 first-screen faces `loaded` in `document.fonts`.

- 1440×900 & 390×844: 0 console errors/warnings, 0 page errors, 0 external network requests, 0 horizontal overflow.
- All 12 template × theme combinations (desktop + mobile): correct legal line, correct fields shown, ticket content fits (`scrollHeight`/`bounding boxes`), no clipped bound text.
- Live editing on all three templates (incl. cross-year hotel date math), sample-text restore, watermark toggle both ways, US Letter ↔ A4, single ↔ envelope layout, unlock modal (open, Escape, CTA turns watermark off).
- Max-length stress copy in every field of every template — still fits, nothing clipped.
- Print-media emulation for all 12 template × layout × paper combinations: controls hidden, watermark hidden, exactly one page, all content inside the sheet.
- PDF export of all 12 combinations + the sample: 1 page, correct page box (612×792 pt Letter / ~595×842 pt A4), legal text recoverable as vector text, no watermark text, no text blocks outside the page.
- Deliverables (real screenshots + real PDF):
  - `/workspace/downloads/giftpass-mvp-1440.png` (2880×1800 @2x)
  - `/workspace/downloads/giftpass-mvp-390.png` (780×1688 @2x)
  - `/workspace/downloads/giftpass-sample-boarding-pass.pdf` (US Letter, 1 page, vector text)

## Deploy to giftpass.github.io

1. Create repository **`giftpass/giftpass.github.io`** (org `giftpass`, branch `main`) and push everything in this folder (no build step; `.build/` is not needed).
2. Repo **Settings → Pages**: Source “Deploy from a branch” → `main` → `/ (root)`.
3. Verify `https://giftpass.github.io/` loads with zero console errors; check `/robots.txt`, `/sitemap.xml`, `/assets/og-card.png`.
4. Submit `https://giftpass.github.io/sitemap.xml` in Google Search Console & Bing Webmaster Tools; request indexing for `/`; optionally test with the Rich Results Test (`WebApplication` + `FAQPage`).

## Payment switch (when going live)

This prototype is deliberately honest: no fake checkout, no fake receipt. In the live version:

1. Wire `.js-unlock` buttons (`#unlock-top`, `#unlock-float`, `#unlock-side`) to a Stripe Payment Link / Lemon Squeezy checkout for **$7.99 one-time** instead of `openModal()`.
2. After purchase/receipt, set a local flag and call `setWatermark(false)` so the clean output is unlocked; flip the prototype note in the modal.
3. To gate printing instead of giving clean print away: in `@media print`, change `.ticket-watermark { display: none !important; }` so it respects `html[data-watermark="on"]` again (mirror the on-screen rule).
4. Update the FAQ + `FAQPage` JSON-LD answer about the $7.99 unlock once real checkout details are known.
