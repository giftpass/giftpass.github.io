# GiftPass v2 — Surprise Print Studio

A 100% browser-only studio for printable **surprise gift cards, invitations and local QR cards**. Twelve original templates, four global colour themes, three card-style presets per category (36 looks), a built-in zero-dependency QR encoder, local-only image uploads, and per-template drafts kept in the browser. Zero servers, zero uploads, zero dependencies, zero external requests.

- Production target: **https://giftpass.github.io/** (v2 is developed in `/workspace/work/giftpass-v2/`, **not pushed** until reviewed)
- Baseline: `/workspace/work/giftpass-deploy/` @ `07f8e3c` (v1, 3 templates)
- Status: v2 locally accepted — **75/75 Playwright checks passed**

## Templates (12)

| # | Template | Notes |
| --- | --- | --- |
| 1 | Vintage Gold Boarding Pass | passenger, route, date, flight, seat, gate, whisper, `From` |
| 2 | Live Concert Reveal Ticket | artist, venue, date/time, seat, dedication, `From` |
| 3 | Weekend Getaway / Hotel Voucher | guest, hotel, dates (auto nights), room, perk chips, note, `From` |
| 4 | **Folded Birthday Card** | cover greeting, age badge, recipient, cover subtitle, inside message, `From`; dashed `FOLD HERE · SCORE & FOLD` line |
| 5 | **Dinner Date / Afternoon Tea Voucher** | occasion title, guest, restaurant, cuisine, date + time, "On the menu · gifted" chips, message, `From` |
| 6 | **Spa Day & Massage Pass** | guest, treatment, duration, location, valid-until date, note, `From` |
| 7 | **Personal eSIM QR Backup Card** | `DATA-ONLY eSIM` / `DATA + CALLS` badge, Card label, Coverage, Data Plan, Validity, APN / Notes, LPA string or uploaded QR screenshot, optional `From`; prints `PERSONAL ESIM BACKUP CARD · NOT A CARRIER INVOICE` |
| 8 | **Social Profile QR Card** | platform picker (Instagram / TikTok / YouTube / Threads / X / WhatsApp / LinkedIn / Custom), display name, handle, bio, full `http(s)` profile link → real QR; Wallet / Business Card or **Mini Table Tent** (fold line, mirrored back face) |
| 9 | **All-Occasion Card** | badge presets Thank You / Congratulations / Happy Anniversary / Just Because / Congrats Grad / Get Well Soon / Welcome Home / With Love, title, message, date, `From`, optional QR link (hidden when empty), folded or flat format |
| 10 | **Invitation Card** | occasion presets Wedding / Birthday Party / Baby Shower / Dinner Party / Housewarming / Save the Date, title, hosts, date + time, venue + address, dress code / notes, optional RSVP / map QR |
| 11 | **Digital / Software Gift Card** | type presets Software Gift / Subscription / Game Key / Activation Code, recipient, service name (free text, no brand logos), value, segmented monospace `XXXX-XXXX-…` activation code / license key + peek-proof conceal toggle (empty code still prints), instructions, message, `From`, optional redemption QR; prints `PERSONAL GIFT PRESENTATION CARD · NOT ISSUED BY ANY BRAND` |
| 12 | **Sticker Pack Gift Card** | recipient, chat platform (free text + LINE / Telegram / WeChat / KakaoTalk / WhatsApp / Custom suggestions, no logos), pack name, optional local preview upload (FileReader data URL, never uploaded), optional claim/store QR, message, `From`; prints `Personal Gift Card · Not Issued by Any Messaging App` |

### `From` (giver) field

All 10 gift templates (boarding pass, concert, hotel, birthday, dinner, spa, eSIM, all-occasion, digital gift, sticker) have a dedicated **From** input saved in that template's draft. The card renders an elegant italic `From: <name>` line (an input like `— Jordan` is normalised to `From: Jordan`); emptying the field hides the line (and the birthday signature rule) completely.

### Card style presets (3 per category, 36 total)

| Category | Presets |
| --- | --- |
| Boarding Pass | Retro Airliner · First Class Noir · Pastel Postcard |
| Concert / Event | Vinyl Night · Broadway Gold · Festival Neon |
| Hotel / Spa / Dinner | Botanical Linen · Parisian Bistro · Minimal Luxe |
| Birthday Card | Confetti Joy · Pressed Botanical · Retro Serif |
| All-Occasion Card | Cream Letterpress · Sage Botanical · Modern Editorial |
| Invitation Card | Ivory Heirloom · Botanical Arch · Midnight Black-Tie |
| eSIM QR / Social QR | Clean Swiss · Dark Tech · Passport Stamp |
| Digital Gift Card | Sleek Dark Metal · Holo Prism · Warm Cream Card |
| Sticker Pack Card | Kawaii Pastel · Pop Bubble · Minimal Note |

Style presets are **pure CSS** — custom properties + CSS-gradient textures, typography and shape (no images, no base64, no extra JS). The 4 global palettes (Midnight Gold / Ivory Cream / Classic Navy / Rose Champagne) remain in the "Pick a palette" section and tint every preset's accent. Contrast was verified for all 144 template × style × theme combinations (ink ≥ 4.5, accent ≥ 3.0, soft ink ≥ 3.5).

## Local QR codes — zero network

`app.js` contains a compact built-in QR encoder (byte mode, ECC level M, versions 1–16, Reed–Solomon over GF(256), all 8 masks with penalty scoring). Every QR on the page is generated from it as an inline `<svg>` (vector, sharp in PDF):

- **eSIM**: the `LPA:1$…` string → QR (or an uploaded QR screenshot shown instead).
- **Social profile**: validated `http://` / `https://` URL → QR. Only safe http(s) links become a QR (checked with `new URL`); anything else (`javascript:`, `data:`, bare domains) shows a placeholder + hint and never renders a QR.
- **Occasion / Invitation / Gift card / Sticker**: optional links; the QR block is hidden whenever the field is empty.
- All tested QR images were decoded back with OpenCV `QRCodeDetector`.

**No network request is ever made** for QR generation, uploads (`FileReader.readAsDataURL`) or fonts.

## Privacy & drafts

- Header badge remains `100% Private · Zero uploads · Works offline`.
- Per-template drafts: `localStorage` key `giftpass.v2.draft.<template>` stores that template's fields + chosen style (independent per template, survives reload). Global theme / paper size / layout are stored in `giftpass.v2.settings`.
- Uploaded images (eSIM screenshot, sticker preview) stay **in memory only** and are never written to storage or sent anywhere.
- "Clear saved drafts" link in the sidebar wipes all `giftpass.v2.*` keys and restores defaults.
- FAQ (visible + JSON-LD, 6 Q&As verbatim) explains local storage drafts, eSIM card limits, local QR generation and printing.

## SEO

- `<title>` 59 chars: `GiftPass — Printable Gift Passes, Birthday Cards & QR Cards`
- Meta description 152 chars, covering gift passes, birthday cards, invitations, dinner & spa vouchers, eSIM, social and gift-card QR cards.
- H1: `Printable Surprise Gift Passes, Birthday Cards, Invitations & QR Cards`
- `WebApplication` + `FAQPage` JSON-LD updated (12 templates, 36 style presets, local QR, per-template drafts).
- Self-hosted woFF2 fonts kept unchanged: `styles/fonts.css` 1.3 KB with `font-display: swap`, 4 preloaded `assets/fonts/*.woff2`, no base64 fonts.

## Files

| Path | Purpose |
| --- | --- |
| `index.html` | App shell, 12 template forms, style chip container, live preview sheets, modal, FAQ |
| `app.js` | QR encoder, state, per-template drafts, styles, uploads, rendering, print fitting |
| `styles/app.css` | v1 design system + legacy templates (unchanged baseline) |
| `styles/v2.css` | v2 additions: 9 new templates, 36 style presets, editor UI widgets |
| `assets/fonts/` | Original `.woff2` files + OFL licences (unchanged) |
| `tests/qa.py` | Full local Playwright acceptance (75 checks) |
| `tests/smoke.py`, `tests/probe_*.py`, `tests/style_shots.py` | Dev probes / review screenshots |

## Run & test

```bash
export LD_LIBRARY_PATH=/workspace/playwright-libs/usr/lib/x86_64-linux-gnu:/workspace/playwright-libs/lib/x86_64-linux-gnu
cd /workspace/work/giftpass-v2
python3 tests/qa.py          # starts its own local http server; 75/75 checks
```

`tests/qa.py` covers (75 checks, 75/75 pass):

- SEO/meta/h1/JSON-LD/FAQ parity, privacy badge, fonts (lean `fonts.css`, `swap`, 4 preloads, faces loaded).
- 12 templates × 4 themes (48 combos) and 36 style presets: legal strip, fields, distinct look, no overflow / clipped text.
- Contrast across 144 template × style × theme combos.
- `From` input on all 10 gift templates: label, `From: <name>` output, hidden when empty, draft persistence.
- Live editing all 12 templates (date/time formatting, chips, conceal toggle, QR visibility).
- Unsafe / incomplete links never produce a QR; all QR types decoded with OpenCV to the exact payload.
- eSIM & sticker local uploads (data URL, no request), clear upload restores fallback.
- Draft independence per template, reload persistence, clear-drafts, restore sample (fields + style).
- Watermark toggle, envelope layout, A4, unlock modal.
- Max-length stress copy in every field of all 12 templates.
- Print media: 12 templates × 2 layouts × 2 paper sizes (48 combos) fit one page with controls + watermark hidden.
- PDF export: 12 templates single Letter + 12 templates envelope A4 → 24 PDFs, each 1 page, correct page box, vector text, legal line present, no watermark, nothing off-page.
- Desktop 1440×900 and mobile 390×844: 0 console errors/warnings, 0 page errors, 0 external requests; mobile 144 combos (12 × 3 styles × 4 themes) fit.

Deliverable screenshots:

- `/workspace/downloads/giftpass-v2-1440.png` (default view: Boarding Pass · Midnight Gold · Retro Airliner)
- `/workspace/downloads/giftpass-v2-birthday-card-1440.png`
- `/workspace/downloads/giftpass-v2-esim-card-1440.png`
- `/workspace/downloads/giftpass-v2-social-card-1440.png`
- `/workspace/downloads/giftpass-v2-390.png`

## Deploy (when approved)

No build step. Push this folder to `giftpass/giftpass.github.io` (replacing v1), then verify on the live origin: 0 console errors, `/robots.txt`, `/sitemap.xml`, `/assets/og-card.png` (unchanged), and a quick Rich Results check for `WebApplication` + `FAQPage`.
