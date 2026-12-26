import { hasKv, kvCommand, readKvConfig, readKvTimeoutMs } from './kvStore.js';

/**
 * Fixed-window counter. Upstash/Vercel KV REST when configured (shared across
 * instances), otherwise an in-memory map for local development. In production a
 * missing or failing store answers `unavailable`, so the caller refuses for a
 * moment instead of silently dropping to per-instance limits (R-02, Q-067).
 */
export function createRateLimiter({ env = process.env, scope = 'desktop-token', fetchImpl = fetch, now = () => Date.now() } = {}) {
  const memory = new Map();
  const kv = readKvConfig(env);
  const timeoutMs = readKvTimeoutMs(env);
  const production = env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production';
  return async function hit(key, { limit, windowSeconds }) {
    const bucket = Math.floor(now() / 1000 / windowSeconds);
    const name = `promptlab:${scope}:${key}:${bucket}`;
    let count;
    if (hasKv(kv)) {
      try {
        const { ok, payload } = await kvCommand(kv, 'incr', [name], { timeoutMs, fetchImpl });
        if (!ok) throw new Error('KV unavailable');
        count = Number(payload?.result);
        if (count === 1) await kvCommand(kv, 'expire', [name, windowSeconds * 2], { timeoutMs, fetchImpl });
      } catch { count = NaN; }
      if (!Number.isFinite(count)) return { limited: true, retryAfterSeconds: 30, unavailable: true };
    } else if (production) {
      return { limited: true, retryAfterSeconds: 30, unavailable: true };
    } else {
      for (const [k, v] of memory) if (Math.floor(now() / 1000 / v.windowSeconds) !== v.bucket) memory.delete(k);
      const entry = memory.get(name) || { bucket, windowSeconds, count: 0 };
      entry.count += 1;
      memory.set(name, entry);
      count = entry.count;
    }
    return { limited: count > limit, retryAfterSeconds: windowSeconds };
  };
}
