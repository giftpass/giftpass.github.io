/* ==========================================================================
   GiftPass v3 — unlock-return.js (home page only)
   Handles the Stripe Payment Link "After payment" redirect:
     https://giftpass.github.io/?session_id={CHECKOUT_SESSION_ID}
   entitlement.js asks the Cloudflare Worker (GET /verify?session_id=…&app=giftpass),
   stores the signed restore token in localStorage and cleans the URL. A small toast
   confirms the unlock; template studios pick the stored unlock up on load.
   ========================================================================== */
import { consumeReturnSession } from '/entitlement.js?v=20261224v3p';

function showToast(msg, ok) {
  if (!msg) return;
  const el = document.createElement('div');
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.textContent = msg;
  el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);max-width:calc(100vw - 32px);' +
    'padding:14px 18px;border-radius:12px;font:600 14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;' +
    'z-index:220;box-shadow:0 10px 30px rgba(0,0,0,.35);text-align:center;color:#fff;' +
    (ok ? 'background:#1f6b46;' : 'background:#8e2f25;');
  document.body.appendChild(el);
  setTimeout(() => { el.remove(); }, 10000);
}

export function handleReturn() {
  return consumeReturnSession().then((res) => {
    if (!res) return null;
    window.__gpUnlockReturn = res;
    showToast(res.ok
      ? 'Payment confirmed — clean HD export unlocked ✓ Your restore code is saved in this browser.'
      : (res.message || 'We could not verify that payment.'), !!(res && res.ok));
    return res;
  }).catch(() => null);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', handleReturn);
else handleReturn();
