/* ==========================================================================
   GiftPass v3 — entitlement.js (single payment / unlock entry point)
   --------------------------------------------------------------------------
   Business model
     • Free tier  : ad-supported; preview, Print / Save as PDF, PNG and JPG
                    export all work and carry a gentle watermark.
     • Paid tier  : one-time $2.99 (no subscription, no time limit) removes the
                    watermark and unlocks HD PDF and PNG export.
     • Button copy: "Remove watermark · $2.99 one-time" (only next to the
                    export steps, never in the top bar).

   Checkout (Creem.io / Stripe + signed unlock code verified by a Cloudflare
   Worker) is NOT connected yet. Until it is, requestUnlockCheckout() returns
   the honest launch-soon notice and canExportClean() is false, so every
   export keeps its watermark. No payment is ever faked or taken here.
   ========================================================================== */

export const PRODUCT_ID = 'giftpass-watermark-removal';
export const PRICE_USD = 2.99;
export const PRICE_LABEL = 'Remove watermark · $2.99 one-time';
export const LAUNCH_SOON_MESSAGE = 'Payment checkout launching soon — watermark preview is free right now';

/* Stripe Payment Link pre-wired but NOT live: keep CHECKOUT_CONNECTED = false until the
   Cloudflare Worker payment callback + signature verification (which issues/verifies the
   unlock code) is deployed. Otherwise a customer could pay $2.99 and never get auto-unlock.
   Flip CHECKOUT_CONNECTED to true only after the Worker is live and VERIFY_ENDPOINT is set. */
export const CHECKOUT_CONNECTED = false;
export const CHECKOUT_URL = 'https://buy.stripe.com/8x28wR6304cW5J1byYefC02';
export const VERIFY_ENDPOINT = '';                       // e.g. https://giftpass-license.<acct>.workers.dev/verify
export const STORAGE_KEY = 'giftpass.entitlement.v1';

/* ---------------- stored unlock record (written only after server verify) ---------------- */
export function readEntitlement() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    return data && typeof data === 'object' ? data : null;
  } catch (e) { return null; }
}

export function saveEntitlement(record) {
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(record)); } catch (e) { /* storage unavailable */ }
}

export function clearEntitlement() {
  try { window.localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
}

/** True when this browser holds a verified unlock (and it has not expired). */
export function hasEntitlement(now = Date.now()) {
  const rec = readEntitlement();
  if (!rec || rec.valid !== true) return false;
  if (rec.expiresAt && Date.parse(rec.expiresAt) < now) return false;
  return true;
}

/**
 * Single gate used by export.js before Print / PNG / JPG.
 * Free tier (no verified unlock): watermark ON.
 * Paid tier (verified $2.99 unlock): watermark removed, HD PDF + PNG.
 */
export function canExportClean() {
  return CHECKOUT_CONNECTED && hasEntitlement();
}

/** Price / copy metadata for UI. */
export function pricing() {
  return { priceUsd: PRICE_USD, label: PRICE_LABEL, connected: CHECKOUT_CONNECTED, launchSoonMessage: LAUNCH_SOON_MESSAGE };
}

/**
 * Called when the visitor clicks "Remove watermark · $2.99 one-time".
 * With checkout not connected this NEVER charges or unlocks — it only tells
 * the UI to show the honest launch-soon dialog.
 */
export function requestUnlockCheckout() {
  if (!CHECKOUT_CONNECTED || !CHECKOUT_URL) {
    return { status: 'launching-soon', connected: false, priceUsd: PRICE_USD, label: PRICE_LABEL, message: LAUNCH_SOON_MESSAGE };
  }
  return { status: 'checkout-open', connected: true, priceUsd: PRICE_USD, label: PRICE_LABEL, url: CHECKOUT_URL, message: 'Opening secure checkout…' };
}

/** Future hook: open the Creem / Stripe checkout page (no-op until connected). */
export function startCheckout() {
  if (!CHECKOUT_CONNECTED || !CHECKOUT_URL) return false;
  window.location.href = CHECKOUT_URL;
  return true;
}

/**
 * Verify a signed unlock code against the Cloudflare Worker
 * (POST {code, product} → {valid:true, expiresAt:null}). Placeholder until
 * VERIFY_ENDPOINT is configured; never trusts a client-only code.
 */
export async function verifyUnlockCode(code, { fetchImpl = (typeof fetch === 'function' ? fetch : null) } = {}) {
  const clean = String(code || '').trim();
  if (!clean) return { ok: false, configured: !!VERIFY_ENDPOINT, reason: 'empty-code' };
  if (!VERIFY_ENDPOINT || !fetchImpl) return { ok: false, configured: false, reason: 'checkout-not-connected' };
  try {
    const res = await fetchImpl(VERIFY_ENDPOINT, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: clean, product: PRODUCT_ID })
    });
    if (!res.ok) return { ok: false, configured: true, reason: 'http-' + res.status };
    const data = await res.json();
    if (data && data.valid === true) {
      saveEntitlement({ valid: true, code: clean, product: PRODUCT_ID, expiresAt: data.expiresAt || null, verifiedAt: new Date().toISOString() });
      return { ok: true, configured: true };
    }
    return { ok: false, configured: true, reason: 'invalid-code' };
  } catch (e) {
    return { ok: false, configured: true, reason: 'network-error' };
  }
}

export async function redeemUnlockCode(code, opts) {
  const r = await verifyUnlockCode(code, opts);
  if (r.ok) saveEntitlement({ valid: true, code: String(code || '').trim(), product: PRODUCT_ID, expiresAt: null, verifiedAt: new Date().toISOString() });
  return r;
}
