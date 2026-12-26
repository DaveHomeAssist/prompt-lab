import { readStringEnv } from './env.js';
import { fetchWithTimeout, readBoundedIntEnv } from './runtimeSafety.js';

// The API's one client for the Vercel KV / Upstash Redis REST API. Every call
// has a timeout. It reports what the store said and leaves the policy to the
// caller, because callers differ on purpose: billing stops, desktop sign-in
// fails closed, and the proxy's burst limit falls back to memory.
const KV_TIMEOUT_MS = 2000;
const KV_TIMEOUT_MAX_MS = 5000;

export function readKvConfig(env = process.env) {
  return {
    redisUrl: readStringEnv(['KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL'], env).replace(/\/+$/, ''),
    redisToken: readStringEnv(['KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN'], env),
  };
}

export function hasKv(config) {
  return Boolean(config?.redisUrl && config?.redisToken);
}

export function readKvTimeoutMs(env = process.env) {
  return readBoundedIntEnv('PROMPTLAB_REDIS_TIMEOUT_MS', KV_TIMEOUT_MS, { env, max: KV_TIMEOUT_MAX_MS });
}

async function send(config, path, { body = null, contentType, timeoutMs = readKvTimeoutMs(), fetchImpl } = {}) {
  const response = await fetchWithTimeout(`${config.redisUrl}/${path}`, {
    method: body == null ? 'GET' : 'POST',
    headers: {
      Authorization: `Bearer ${config.redisToken}`,
      ...(body == null ? {} : { 'Content-Type': contentType }),
    },
    ...(body == null ? {} : { body: String(body) }),
  }, { service: 'Redis', timeoutMs, fetchImpl });

  let payload = null;
  let payloadError = null;
  try {
    payload = await response.json();
  } catch (error) {
    payloadError = error;
  }
  return { ok: response.ok !== false, status: response.status, payload, payloadError };
}

/** Run one command with its arguments in the URL. `body` is the value to store. */
export function kvCommand(config, command, args = [], options = {}) {
  const path = [command.toLowerCase(), ...args.map((value) => encodeURIComponent(String(value)))].join('/');
  return send(config, path, { contentType: 'text/plain;charset=UTF-8', ...options });
}

/** Run one command sent as a JSON body, which keeps scripts and keys out of URL logs. */
export function kvJsonCommand(config, command, options = {}) {
  return send(config, '', { ...options, body: JSON.stringify(command), contentType: 'application/json' });
}
