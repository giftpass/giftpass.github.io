/* ==========================================================================
   GiftPass v3 — entitlement.js (single payment / unlock entry point)
   --------------------------------------------------------------------------
   Business model
     • Free tier  : ad-supported; preview, Print / Save as PDF, PNG and JPG
                    export all work and carry a gentle watermark.
     • Paid tier  : one-time $2.99 (no subscription, no time limit) removes the
                    watermark and unlocks HD PDF and PNG export.

   Checkout is LIVE (2026-12-24): the Stripe Payment Link's "After payment"
   redirect returns to https://giftpass.github.io/?session_id={CHECKOUT_SESSION_ID}.
   This module verifies the session through the Cloudflare Worker
   (GET /verify?session_id=…&app=giftpass) and stores the signed 'v1.…' restore
   token in localStorage['giftpass.entitlement.v1']. A pasted restore code is
   re-verified with GET /verify?token=…&app=giftpass, so the same token works on
   another device or after clearing site data. No secret lives in the client.
   ========================================================================== */

export const PRODUCT_ID = 'giftpass-watermark-removal';
export const APP_ID = 'giftpass';
export const PRICE_USD = 2.99;
export const PRICE_LABEL = 'Remove watermark · $2.99 one-time';
export const LAUNCH_SOON_MESSAGE = 'Payment checkout launching soon — watermark preview is free right now';

export const CHECKOUT_CONNECTED = true;
export const CHECKOUT_URL = 'https://buy.stripe.com/8x28wR6304cW5J1byYefC02';
export const VERIFY_ENDPOINT = 'https://jz-unlock-worker.zrctos.workers.dev/verify';
export const STORAGE_KEY = 'giftpass.entitlement.v1';

const SESSION_RE = /^cs_(live|test)_[A-Za-z0-9]+$/;
const TOKEN_RE = /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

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

/** The stored restore code (the signed 'v1.…' token), or '' when not unlocked. */
export function getRestoreCode() {
  const rec = readEntitlement();
  const t = rec && typeof rec.token === 'string' ? rec.token : '';
  return TOKEN_RE.test(t) ? t : '';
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
  return { priceUsd: PRICE_USD, label: PRICE_LABEL, connected: CHECKOUT_CONNECTED, checkoutUrl: CHECKOUT_URL, launchSoonMessage: LAUNCH_SOON_MESSAGE };
}

/**
 * Called when the visitor clicks "Remove watermark · $2.99 one-time".
 * With checkout live this returns the secure Stripe checkout URL the dialog
 * sends the buyer to; nothing is charged or unlocked by this call itself.
 */
export function requestUnlockCheckout() {
  if (!CHECKOUT_CONNECTED || !CHECKOUT_URL) {
    return { status: 'launching-soon', connected: false, priceUsd: PRICE_USD, label: PRICE_LABEL, message: LAUNCH_SOON_MESSAGE };
  }
  return { status: 'checkout-open', connected: true, priceUsd: PRICE_USD, label: PRICE_LABEL, url: CHECKOUT_URL, message: 'Secure Stripe checkout — one-time $2.99. After payment you’ll return here and unlock automatically.' };
}

/** Open the Stripe Payment Link (only when connected). */
export function startCheckout() {
  if (!CHECKOUT_CONNECTED || !CHECKOUT_URL) return false;
  window.location.href = CHECKOUT_URL;
  return true;
}

/** Turn a Worker error response into a clear, honest sentence for the dialog. */
function describeError(error, status) {
  switch (error) {
    case 'session_not_found':
      return 'We couldn’t find that checkout session. If you were charged, paste your restore code under “Already paid? Restore with code”.';
    case 'payment_not_completed':
      return 'This checkout hasn’t been paid yet. Finish the payment on Stripe, then reload this page.';
    case 'currency_mismatch':
    case 'amount_too_low':
      return 'That payment doesn’t match the $2.99 unlock.';
    case 'stripe_lookup_failed':
    case 'stripe_unreachable':
    case 'stripe_bad_response':
      return 'We couldn’t reach Stripe to confirm the payment just now. Please try again in a moment.';
    case 'stripe_key_not_configured':
    case 'hmac_secret_not_configured':
      return 'Unlock verification is temporarily unavailable. Please try again later.';
    case 'invalid_token':
      return 'That restore code isn’t valid. Check that you pasted the whole code (it starts with v1.).';
    case 'token_app_mismatch':
      return 'That restore code belongs to a different product, not GiftPass.';
    default:
      return status ? `Verification failed (HTTP ${status}). Please try again.` : 'Verification failed. Please try again.';
  }
}

async function workerVerify(params, { fetchImpl = (typeof fetch === 'function' ? fetch : null) } = {}) {
  if (!VERIFY_ENDPOINT || !fetchImpl) return { ok: false, error: 'not_configured' };
  const qs = new URLSearchParams({ ...params, app: APP_ID });
  let res;
  try {
    const init = { method: 'GET', headers: { Accept: 'application/json' } };
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') init.signal = AbortSignal.timeout(8000);
    res = await fetchImpl(`${VERIFY_ENDPOINT}?${qs.toString()}`, init);
  } catch (e) {
    return { ok: false, error: 'network_error' };
  }
  let data = null;
  try { data = await res.json(); } catch (e) { /* non-JSON */ }
  if (res.ok && data && data.ok === true) return { ok: true, data };
  return { ok: false, status: res.status, error: (data && data.error) || 'http_error' };
}

/** Verify a Stripe Checkout Session (?session_id=cs_…) with the Worker and store the token. */
export async function verifySession(sessionId, opts = {}) {
  const sid = String(sessionId || '').trim();
  if (!SESSION_RE.test(sid)) return { ok: false, error: 'invalid_session_id', message: 'This payment link is missing a valid checkout session id.' };
  const r = await workerVerify({ session_id: sid }, opts);
  if (!r.ok) return { ok: false, error: r.error, status: r.status, message: describeError(r.error, r.status) };
  const token = r.data.token;
  if (!TOKEN_RE.test(String(token || ''))) return { ok: false, error: 'invalid_token', message: 'Stripe confirmed the payment but the unlock code was malformed. Please contact support.' };
  saveEntitlement({ valid: true, token, sid, product: PRODUCT_ID, expiresAt: null, verifiedAt: new Date().toISOString() });
  return { ok: true, token };
}

/** Verify a pasted restore code ('v1.…' token) with the Worker and store it when it checks out. */
export async function restoreWithCode(code, opts = {}) {
  const clean = String(code || '').trim().replace(/\s+/g, '');
  if (!clean) return { ok: false, error: 'empty_code', message: 'Paste your restore code first.' };
  if (!TOKEN_RE.test(clean)) return { ok: false, error: 'invalid_token', message: describeError('invalid_token') };
  const r = await workerVerify({ token: clean }, opts);
  if (!r.ok) return { ok: false, error: r.error, status: r.status, message: describeError(r.error, r.status) };
  saveEntitlement({ valid: true, token: clean, sid: r.data.sid || null, iat: r.data.iat || null, product: PRODUCT_ID, expiresAt: null, verifiedAt: new Date().toISOString() });
  return { ok: true, sid: r.data.sid || null, iat: r.data.iat || null };
}

/**
 * Server-side re-verification before a clean (no-strip / 3× HD) export.
 * Called right before a clean export when the local record says "unlocked": the stored 'v1.…'
 * token is re-checked with GET /verify?token=…&app=giftpass&mode=export, so a hand-edited
 * localStorage value (or a token the Worker did not sign) can never produce a clean export.
 *   ok:true                          → clean export allowed
 *   401/403 invalid / tampered token → local record cleared, clean export refused
 *   429 restore_limit_exceeded       → fallbackFree:true (caller falls back to the free 1× export)
 *   network / timeout                → refused; ask the buyer to connect once and retry
 */
export async function verifyBeforeCleanExport(opts = {}) {
  const token = getRestoreCode();
  if (!token) {
    clearEntitlement();
    return {
      ok: false, status: 401, error: 'invalid_token', cleared: true, fallbackFree: false,
      message: 'Your saved unlock code isn’t valid. Paste a valid restore code under “Already paid? Restore with code” or unlock again.',
    };
  }
  const r = await workerVerify({ token, mode: 'export' }, opts);
  if (r.ok) return { ok: true, sid: r.data.sid || null, iat: r.data.iat || null };
  if (r.status === 401 || r.status === 403) {
    clearEntitlement();
    return {
      ok: false, status: r.status, error: r.error, cleared: true, fallbackFree: false,
      message: `${describeError(r.error, r.status)} The saved unlock code was removed from this browser — paste a valid restore code or unlock again.`,
    };
  }
  if (r.status === 429 || r.error === 'restore_limit_exceeded') {
    return {
      ok: false, status: 429, error: 'restore_limit_exceeded', cleared: false, fallbackFree: true,
      message: 'This restore code reached the device limit. Please email vvotzs@gmail.com with your receipt for help.',
    };
  }
  if (r.error === 'network_error' || r.error === 'not_configured') {
    return {
      ok: false, error: r.error, cleared: false, fallbackFree: false,
      message: 'Please connect to the internet once so we can verify your purchase before exporting the clean HD version, then try again.',
    };
  }
  return { ok: false, status: r.status, error: r.error, cleared: false, fallbackFree: false, message: describeError(r.error, r.status) };
}

/**
 * On page load: if the URL carries ?session_id=cs_… (Stripe 'After payment'
 * redirect), verify it with the Worker, store the token and clean the URL.
 * Returns null when there is no session_id to handle.
 */
export async function consumeReturnSession(opts = {}) {
  let sid = null;
  try { sid = new URLSearchParams(window.location.search).get('session_id'); } catch (e) { return null; }
  if (!sid) return null;
  const result = await verifySession(sid, opts);
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('session_id');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  } catch (e) { /* file:// */ }
  return result;
}

/** Back-compat alias: verify a restore code (now a signed v1.… token, not a e-mail code). */
export async function verifyUnlockCode(code, opts) {
  const r = await restoreWithCode(code, opts);
  return r.ok ? { ok: true, configured: true } : { ok: false, configured: true, reason: r.error, message: r.message };
}

export async function redeemUnlockCode(code, opts) { return verifyUnlockCode(code, opts); }
