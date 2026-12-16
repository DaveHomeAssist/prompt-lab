const PRODUCTION_APP_URL = 'https://promptlab.tools/app/';

function requiredEnv(env, name) {
  const value = String(env?.[name] || '').trim();
  if (!value) throw new Error(`${name} must be configured for the production Free-account smoke.`);
  return value;
}

function productionAppUrl(value) {
  const url = new URL(value || PRODUCTION_APP_URL);
  if (url.origin !== 'https://promptlab.tools' || url.pathname !== '/app/') {
    throw new Error('PROMPT_LAB_PRODUCTION_URL must be exactly https://promptlab.tools/app/.');
  }
  return url;
}

export function readProductionFreeSmokeConfig(env = process.env) {
  const appUrl = productionAppUrl(env.PROMPT_LAB_PRODUCTION_URL);
  const clerkUserId = requiredEnv(env, 'PROMPTLAB_QA_FREE_USER_ID');
  if (!/^user_[A-Za-z0-9]+$/.test(clerkUserId)) {
    throw new Error('PROMPTLAB_QA_FREE_USER_ID must be a Clerk user ID for the dedicated Free QA account.');
  }

  return {
    appUrl,
    clerkSecretKey: requiredEnv(env, 'CLERK_SECRET_KEY'),
    clerkUserId,
  };
}

export function forbiddenRequestCategory(rawUrl) {
  const url = new URL(rawUrl);
  const host = url.hostname.toLowerCase();
  const path = url.pathname.toLowerCase();

  if (host === 'api.anthropic.com' || host.endsWith('.anthropic.com')) return 'provider';
  if (host === 'stripe.com' || host.endsWith('.stripe.com') || host.endsWith('.stripe.network')) return 'Stripe';
  if (/\/api\/billing\/(checkout|portal)(?:\/|$)/.test(path)) return 'billing';
  if (/\/api\/(proxy|telemetry)(?:\/|$)/.test(path)) return path.includes('telemetry') ? 'telemetry' : 'provider proxy';
  if (
    host.includes('telemetry')
    || host.includes('google-analytics')
    || host.includes('googletagmanager')
    || host.includes('posthog')
    || host.includes('sentry')
    || host.includes('vercel-insights')
    // /_vercel/insights is Vercel Web Analytics, restored Dec 14 2026; allowed.
    || path.includes('/_vercel/speed-insights')
  ) return 'telemetry';

  return null;
}

// Production account sync (VITE_PL_ACCOUNT_SYNC=on since 2026-12-16) stores the
// signed-in Library in Supabase. The signed-in smoke specs share one QA account
// and seed browser-local fixtures with exact Library counts, so a sync pull
// would restore prompts that earlier specs uploaded, and a sync push would add
// this run's fixtures to the account. Keep those specs device-local, as the
// screenflow spec already intends ("including cloud sync"). Aborted sync calls
// look like a network outage to the app, which keeps the local Library.
export function isAccountSyncRequest(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { return false; }
  const host = url.hostname.toLowerCase();
  const path = url.pathname.toLowerCase();
  if (host.endsWith('.supabase.co') && path.startsWith('/rest/v1/')) return true;
  return url.origin === 'https://promptlab.tools' && path.startsWith('/api/sync/');
}

export function isProductionLicenseResponse(rawUrl, productionOrigin) {
  const url = new URL(rawUrl);
  return url.origin === productionOrigin && url.pathname === '/api/billing/license';
}
