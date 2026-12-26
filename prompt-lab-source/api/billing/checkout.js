import {
  buildStripeConfig,
  clientErrorMessage,
  corsRejectionResponse,
  createCheckout,
  jsonResponse,
  optionsResponse,
  parseJsonBody,
} from '../_lib/stripeBilling.js';
import { assertProductionConfig } from '../_lib/assertProductionConfig.js';
import { ClerkAuthError, verifyClerkRequest } from '../_lib/verifyClerkToken.js';
import { createRateLimiter } from '../_lib/rateLimiter.js';
import { createNodeCompatibleHandler } from '../_lib/nodeHandler.js';
import { isExternalFetchTimeout, isFeatureEnabled } from '../_lib/runtimeSafety.js';

// Stripe replays one session per plan for ten minutes (checkoutIdempotencyKey),
// but every click still costs several Stripe calls. This bounds the clicks.
export const CHECKOUT_LIMIT = Object.freeze({ limit: 10, windowSeconds: 600 });
let checkoutLimiter = null;

// Terminal response for billing-off deployments: clients must treat this as
// a final state and stop retrying. There is no checkout URL to hand back, so
// the payload keeps its existing `error` shape and adds the terminal flags.
function billingDisabledResponse(request, message) {
  return jsonResponse({
    error: message,
    billingDisabled: true,
    retryable: false,
  }, 200, {}, request);
}

// Purchases alone are paused: entitlement lookup and the portal still work, so
// the client must keep purchase management available.
function checkoutDisabledResponse(request) {
  return jsonResponse({
    error: 'Purchases are temporarily unavailable.',
    checkoutDisabled: true,
    retryable: false,
  }, 200, {}, request);
}

function readSource(value) {
  return typeof value === 'string'
    ? value.trim().replace(/[^a-zA-Z0-9._:-]+/g, '-').slice(0, 64)
    : '';
}

async function checkoutHandler(request) {
  if (request.method === 'OPTIONS') return optionsResponse(request);
  const corsRejection = corsRejectionResponse(request);
  if (corsRejection) return corsRejection;
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, {}, request);
  }

  if (!isFeatureEnabled('BILLING_ENABLED')) {
    return billingDisabledResponse(request, 'Billing is disabled.');
  }

  try {
    assertProductionConfig({ clerk: true, stripe: true });
  } catch {
    return billingDisabledResponse(request, 'Billing is not configured.');
  }

  try {
    // Never accept a purchase while its webhook cannot be verified and stored.
    assertProductionConfig({ webhook: true, durableStore: true });
  } catch {
    return checkoutDisabledResponse(request);
  }

  let auth;
  try {
    auth = await verifyClerkRequest(request);
  } catch (error) {
    const status = error instanceof ClerkAuthError ? error.status : 401;
    return jsonResponse({ error: error.message || 'A valid Clerk session is required.' }, status, {}, request);
  }

  checkoutLimiter ||= createRateLimiter({ scope: 'checkout' });
  const hit = await checkoutLimiter(`user:${auth.clerkUserId}`, CHECKOUT_LIMIT);
  if (hit.limited) {
    return jsonResponse({
      error: hit.unavailable
        ? 'Checkout is unavailable for a moment. Try again shortly.'
        : 'Too many checkout attempts. Try again in a few minutes.',
      retryable: true,
    }, hit.unavailable ? 503 : 429, { 'Retry-After': String(hit.retryAfterSeconds) }, request);
  }

  const body = await parseJsonBody(request);
  const period = body?.period === 'annual' ? 'annual' : 'monthly';

  try {
    const config = buildStripeConfig();
    const result = await createCheckout(config, {
      period,
      source: readSource(body?.source) || 'app',
      email: auth.clerkEmail,
      clerkUserId: auth.clerkUserId,
    });

    if (!result.checkoutUrl) {
      return jsonResponse({ error: 'Stripe did not return a checkout URL.' }, 502, {}, request);
    }

    return jsonResponse({
      ok: true,
      url: result.checkoutUrl,
      period: result.period,
      priceId: result.priceId,
      checkoutSessionId: result.checkoutSessionId,
      customerId: result.customerId,
    }, 200, {}, request);
  } catch (error) {
    if (error?.code === 'already_subscribed') {
      return jsonResponse({
        error: error.message,
        code: 'already_subscribed',
        subscriptionStatus: error.subscriptionStatus || '',
        portalAvailable: true,
        retryable: false,
      }, 409, {}, request);
    }
    if (error?.code === 'checkout_in_progress') {
      return jsonResponse({
        error: error.message,
        code: 'checkout_in_progress',
        retryable: true,
      }, 409, {}, request);
    }
    return jsonResponse(
      { error: clientErrorMessage(error, 'Could not create checkout.') },
      isExternalFetchTimeout(error) ? 504 : 500,
      {},
      request,
    );
  }
}

export default createNodeCompatibleHandler(checkoutHandler);
