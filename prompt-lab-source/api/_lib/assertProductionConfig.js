function readStringEnv(name, env = process.env) {
  const value = env[name];
  return typeof value === 'string' ? value.trim() : '';
}

const SUPABASE_PROJECT_URL = /^https:\/\/[a-z0-9-]+\.supabase\.co$/;

export function hasDurableStoreConfig(env = process.env) {
  return Boolean(
    (readStringEnv('KV_REST_API_URL', env) && readStringEnv('KV_REST_API_TOKEN', env)) ||
    (readStringEnv('UPSTASH_REDIS_REST_URL', env) && readStringEnv('UPSTASH_REDIS_REST_TOKEN', env)),
  );
}

// Usage telemetry can use the existing Supabase project instead of Redis.
// Billing still requires the Redis pair above; a Supabase key must not satisfy
// that check.
export function hasSupabaseServiceConfig(env = process.env) {
  const url = readStringEnv('SUPABASE_URL', env).replace(/\/+$/, '');
  const key = readStringEnv('SUPABASE_SECRET_KEY', env);
  if (!SUPABASE_PROJECT_URL.test(url) || !key) return false;
  if (key.startsWith('sb_publishable_')) return false;
  return true;
}

export function hasTelemetryStoreConfig(env = process.env) {
  return hasDurableStoreConfig(env) || hasSupabaseServiceConfig(env);
}

export function assertProductionConfig({
  env = process.env,
  stripe = false,
  clerk = false,
  webhook = false,
  durableStore = false,
} = {}) {
  if (readStringEnv('NODE_ENV', env) !== 'production') return;

  const missing = [];
  if (stripe && !readStringEnv('STRIPE_SECRET_KEY', env)) missing.push('STRIPE_SECRET_KEY');
  if (clerk && !readStringEnv('CLERK_SECRET_KEY', env)) missing.push('CLERK_SECRET_KEY');
  if (webhook && !readStringEnv('STRIPE_WEBHOOK_SECRET', env)) missing.push('STRIPE_WEBHOOK_SECRET');
  if (durableStore && !hasDurableStoreConfig(env)) {
    missing.push('KV_REST_API_URL+KV_REST_API_TOKEN or UPSTASH_REDIS_REST_URL+UPSTASH_REDIS_REST_TOKEN');
  }

  if (missing.length > 0) {
    throw new Error(`[PromptLab] Production API configuration is incomplete. Missing: ${missing.join(', ')}.`);
  }
}
