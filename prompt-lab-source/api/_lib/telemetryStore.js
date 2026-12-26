import { readStringEnv } from './env.js';
import { hasKv, kvCommand, readKvConfig, readKvTimeoutMs } from './kvStore.js';
import { fetchWithTimeout, readBoundedIntEnv } from './runtimeSafety.js';
import { TAURI_SHELL_ORIGINS, corsHeadersForRequest, getRequestOrigin } from './allowedOrigins.js';
import { hasSupabaseServiceConfig } from './assertProductionConfig.js';
import {
  isLandingTelemetryEvent,
  normalizeTelemetryEventName,
  sanitizeTelemetryEventContext,
  TELEMETRY_EVENT_SCHEMAS,
  TelemetrySchemaError,
} from '../../shared/telemetrySchema.js';
import { normalizeConsentBasis } from '../../shared/telemetryConsent.js';

export const TELEMETRY_RETENTION_DAYS = 90;
const INSTALL_ID = /^[A-Za-z0-9_-]{8,120}$/;
const USAGE_EVENT_NAME = /^[a-z0-9._]{1,64}$/;
const USAGE_ENVIRONMENT = /^[a-z0-9-]{1,80}$/;
const USAGE_COLUMNS = Object.freeze([
  'install_id',
  'event_name',
  'shell',
  'app_version',
  'country',
  'day',
  'environment',
]);

const DEFAULT_PREFIX = 'promptlab';
const DEFAULT_EVENT_LIST_KEY = 'telemetry:events';
const DEFAULT_EVENT_LIST_LIMIT = 2000;
// INT-03 / SEC-A05: device profiles and contact records expire after this many
// days without a new event from that device or contact.
const DEFAULT_RECORD_TTL_DAYS = 180;
const DAY_SECONDS = 24 * 60 * 60;
const DEFAULT_REQUEST_MAX_BYTES = 16 * 1024;
const DEFAULT_RATE_LIMIT = 60;
const RATE_LIMIT_WINDOW_MS = 60_000;
// Totals for the whole deployment, not per address: anyone can send an event
// with a new device id, so these bound what anonymous traffic can store a day.
const DEFAULT_NEW_DEVICE_DAILY_LIMIT = 5000;
const DEFAULT_DAILY_ROW_LIMIT = 50_000;
const CONTACT_SCAN_PAGES = 20;
const rateLimitHits = new Map();

export class TelemetryRequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'TelemetryRequestError';
    this.status = status;
  }
}

function readBooleanEnv(name, fallback = false) {
  const value = readStringEnv(name);
  if (!value) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

// CORS headers echo the request's origin only when it is on the shared
// allow-list (see ./allowedOrigins.js). Never emits a wildcard.
export function createCorsHeaders(request, extraHeaders = {}) {
  const headers = corsHeadersForRequest(request, extraHeaders, {
    allowMethods: 'POST, OPTIONS',
    allowHeaders: 'Content-Type',
  });
  const origin = getRequestOrigin(request);
  if (!headers['Access-Control-Allow-Origin'] && TAURI_SHELL_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

export function jsonResponse(body, status = 200, extraHeaders = {}, request = null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...createCorsHeaders(request, extraHeaders),
    },
  });
}

export function optionsResponse(request = null) {
  return new Response(null, {
    status: 204,
    headers: createCorsHeaders(request),
  });
}

export async function parseJsonBody(request) {
  const maxBytes = readBoundedIntEnv('PROMPTLAB_TELEMETRY_MAX_BODY_BYTES', DEFAULT_REQUEST_MAX_BYTES, {
    min: 1024,
    max: 64 * 1024,
  });
  const declaredLength = Number.parseInt(request?.headers?.get?.('content-length') || '', 10);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new TelemetryRequestError('Telemetry payload is too large.', 413);
  }

  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > maxBytes) {
      throw new TelemetryRequestError('Telemetry payload is too large.', 413);
    }
    return JSON.parse(raw || '{}');
  } catch (error) {
    if (error instanceof TelemetryRequestError) throw error;
    throw new TelemetryRequestError('Telemetry payload must be valid JSON.', 400);
  }
}

// `scope` keeps separate counts, so a flood of events cannot use up the
// withdrawals an address may send.
export async function enforceTelemetryRateLimit(request, config = buildTelemetryConfig(), scope = 'rate') {
  const limit = readBoundedIntEnv('PROMPTLAB_TELEMETRY_RATE_LIMIT', DEFAULT_RATE_LIMIT, {
    min: 1,
    max: 600,
  });
  const ip = String(
    request?.headers?.get?.('x-forwarded-for')?.split(',')[0]?.trim()
      || request?.headers?.get?.('x-real-ip')
      || 'unknown',
  );

  if (hasKv(config)) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip));
    const clientHash = Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 32);
    const bucket = Math.floor(Date.now() / RATE_LIMIT_WINDOW_MS);
    const key = `${config.prefix}:telemetry:${scope}:${bucket}:${clientHash}`;
    const count = Number(await redisCommand(config, 'incr', [key]));
    if (count === 1) {
      await redisCommand(config, 'expire', [key, Math.ceil((RATE_LIMIT_WINDOW_MS * 2) / 1000)]);
    }
    return {
      limited: count > limit,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: Math.ceil(RATE_LIMIT_WINDOW_MS / 1000),
    };
  }

  const now = Date.now();
  const hitKey = `${scope}:${ip}`;
  let state = rateLimitHits.get(hitKey);
  if (!state || now >= state.resetAt) {
    state = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
    rateLimitHits.set(hitKey, state);
  }
  state.count += 1;
  if (rateLimitHits.size > 1000) {
    for (const [key, entry] of rateLimitHits) {
      if (now >= entry.resetAt) rateLimitHits.delete(key);
    }
    while (rateLimitHits.size > 1000) {
      const oldestKey = rateLimitHits.keys().next().value;
      if (oldestKey == null) break;
      rateLimitHits.delete(oldestKey);
    }
  }
  return {
    limited: state.count > limit,
    remaining: Math.max(0, limit - state.count),
    retryAfterSeconds: Math.max(1, Math.ceil((state.resetAt - now) / 1000)),
  };
}

export function assertTelemetryConsent(payload) {
  if (payload?.telemetryEnabled !== true) {
    throw new TelemetryRequestError('Telemetry consent is required.', 400);
  }
}

export function buildTelemetryConfig() {
  return {
    ...readKvConfig(),
    prefix: readStringEnv('PROMPTLAB_TELEMETRY_PREFIX') || defaultTelemetryPrefix(),
    consoleFallback: readBooleanEnv('PROMPTLAB_TELEMETRY_CONSOLE_FALLBACK', process.env.NODE_ENV !== 'production'),
    eventListLimit: readBoundedIntEnv('PROMPTLAB_TELEMETRY_EVENT_LIST_LIMIT', DEFAULT_EVENT_LIST_LIMIT, {
      min: 100,
      max: 10_000,
    }),
    redisTimeoutMs: readKvTimeoutMs(),
    recordTtlSeconds: readBoundedIntEnv('PROMPTLAB_TELEMETRY_RECORD_TTL_DAYS', DEFAULT_RECORD_TTL_DAYS, {
      min: 1,
      max: 730,
    }) * DAY_SECONDS,
    retentionDays: TELEMETRY_RETENTION_DAYS,
    newDeviceDailyLimit: readBoundedIntEnv('PROMPTLAB_TELEMETRY_NEW_DEVICE_DAILY_LIMIT', DEFAULT_NEW_DEVICE_DAILY_LIMIT, {
      min: 1,
      max: 1_000_000,
    }),
    dailyRowLimit: readBoundedIntEnv('PROMPTLAB_TELEMETRY_DAILY_ROW_LIMIT', DEFAULT_DAILY_ROW_LIMIT, {
      min: 1,
      max: 1_000_000,
    }),
    supabase: readSupabaseTelemetry(process.env),
  };
}

function readSupabaseTelemetry(env) {
  if (!hasSupabaseServiceConfig(env)) return null;
  return {
    url: String(env.SUPABASE_URL || '').trim().replace(/\/+$/, ''),
    serviceKey: String(env.SUPABASE_SECRET_KEY || '').trim(),
  };
}

// AN-04: Vercel preview and development deployments write under their own
// prefix so QA traffic never mixes with production events. An explicit
// PROMPTLAB_TELEMETRY_PREFIX still wins.
export function defaultTelemetryPrefix(vercelEnv = process.env.VERCEL_ENV) {
  const env = String(vercelEnv || '').trim().toLowerCase();
  if (!env || env === 'production') return DEFAULT_PREFIX;
  return `${DEFAULT_PREFIX}-${env.replace(/[^a-z0-9-]/g, '')}`;
}

// Same partition key Redis uses (promptlab, promptlab-preview, …). A preview
// deployment that shares the Supabase project must not land in the production
// usage counts.
export function telemetryEnvironment(prefix) {
  const normalized = String(prefix || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
  return USAGE_ENVIRONMENT.test(normalized) ? normalized : DEFAULT_PREFIX;
}

export function normalizeTelemetryEvent(payload = {}, fallbackEvent = '') {
  const eventName = normalizeTelemetryEventName(payload?.event || fallbackEvent);
  if (!TELEMETRY_EVENT_SCHEMAS[eventName]) {
    throw new TelemetryRequestError('A supported telemetry event is required.', 400);
  }

  let context;
  try {
    context = sanitizeTelemetryEventContext(eventName, payload?.context);
  } catch (error) {
    if (error instanceof TelemetrySchemaError) {
      throw new TelemetryRequestError(error.message, 400);
    }
    throw error;
  }

  // AN-07: only the identify payload (identity.updated) may carry the contact
  // email; ordinary events stay keyed by the anonymous device id.
  const acceptsContactEmail = eventName === 'identity.updated' && !isLandingTelemetryEvent(eventName);

  return {
    event: eventName,
    appVersion: normalizeShortString(payload?.appVersion, 32),
    surface: normalizeEnum(payload?.surface, ['extension', 'web', 'desktop', 'server'], 'web'),
    deviceId: normalizeShortString(payload?.deviceId, 120) || `server-${Date.now().toString(36)}`,
    sessionId: normalizeShortString(payload?.sessionId, 120),
    plan: normalizeEnum(payload?.plan, ['free', 'pro'], 'free'),
    ...(acceptsContactEmail && normalizeEmail(payload?.contactEmail)
      ? { contactEmail: normalizeEmail(payload?.contactEmail) }
      : {}),
    telemetryEnabled: payload?.telemetryEnabled === true,
    consentBasis: normalizeConsentBasis(payload?.consentBasis),
    occurredAt: new Date().toISOString(),
    context,
  };
}

export function telemetryUsageRow(event, { country, environment, now = new Date() } = {}) {
  const installId = String(event?.deviceId || '').trim();
  if (!INSTALL_ID.test(installId)) {
    throw new TelemetryRequestError('A valid install id is required.', 400);
  }
  const eventName = String(event?.event || '').trim().toLowerCase();
  if (!USAGE_EVENT_NAME.test(eventName) || !TELEMETRY_EVENT_SCHEMAS[eventName]) {
    throw new TelemetryRequestError('A supported telemetry event is required.', 400);
  }
  const shell = ['extension', 'web', 'desktop', 'server'].includes(event?.surface) ? event.surface : 'web';
  const version = String(event?.appVersion || '').trim().slice(0, 32) || 'unknown';
  const code = String(country || '').trim().toUpperCase();
  const when = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const row = {
    install_id: installId,
    event_name: eventName,
    shell,
    app_version: version,
    country: /^[A-Z]{2}$/.test(code) ? code : null,
    day: when.toISOString().slice(0, 10),
    environment: telemetryEnvironment(environment),
  };
  const extra = Object.keys(row).filter((key) => !USAGE_COLUMNS.includes(key));
  if (extra.length > 0) {
    throw new TelemetryRequestError('Telemetry row has unexpected fields.', 400);
  }
  return row;
}

// True when this event may create a device profile: the device has one already,
// or today's shared count of new devices has room.
async function admitDevice(config, prefix, deviceId) {
  if (Number(await redisCommand(config, 'exists', [`${prefix}:profile:${deviceId}`])) > 0) return true;
  const key = `${prefix}:new-devices:${new Date().toISOString().slice(0, 10)}`;
  const count = Number(await redisCommand(config, 'incr', [key]));
  if (count === 1) await redisCommand(config, 'expire', [key, 2 * DAY_SECONDS]);
  return count <= (config.newDeviceDailyLimit || DEFAULT_NEW_DEVICE_DAILY_LIMIT);
}

export async function persistTelemetryEvent(event, config = buildTelemetryConfig(), meta = {}) {
  const supabase = supabaseConfig(config);
  if (process.env.NODE_ENV === 'production' && !hasKv(config) && !supabase) {
    return { ok: true, mode: 'disabled' };
  }

  // Both caps are checked before anything is stored. The row count comes from
  // the database, so it holds across instances with or without Redis.
  const refused = { ok: true, stored: false, reason: 'daily-limit' };
  if (supabase) {
    const rows = await countUsageRowsToday(supabase, config);
    if (rows >= (config.dailyRowLimit || DEFAULT_DAILY_ROW_LIMIT)) return refused;
  }
  if (hasKv(config) && !await admitDevice(config, `${config.prefix}:telemetry`, event.deviceId)) return refused;

  let mode = hasKv(config) ? 'redis' : (config.consoleFallback ? 'console' : 'noop');
  // The shared event list never holds the contact email (AN-07).
  const { contactEmail: _omitContactEmail, ...listedEvent } = event;
  const payload = JSON.stringify(listedEvent);

  if (hasKv(config)) {
    const prefix = `${config.prefix}:telemetry`;
    const profile = JSON.stringify({
      deviceId: event.deviceId,
      contactEmail: event.contactEmail,
      plan: event.plan,
      surface: event.surface,
      appVersion: event.appVersion,
      telemetryEnabled: event.telemetryEnabled,
      lastSeenAt: event.occurredAt,
      lastEvent: event.event,
      lastContext: event.context,
    });

    const eventListKey = `${prefix}:${DEFAULT_EVENT_LIST_KEY}`;
    const ttl = String(config.recordTtlSeconds || DEFAULT_RECORD_TTL_DAYS * DAY_SECONDS);
    const profileKey = `${prefix}:profile:${event.deviceId}`;
    // The email is what this device typed, not a verified identity. The record is
    // kept under the device id, so it cannot stand in for anyone else's.
    const contactKey = `${prefix}:device-contact:${event.deviceId}`;
    // INT-03 / SEC-A05: profile and contact keys expire; the never-expiring
    // devices and emails index sets are no longer written.
    const writes = [
      redisCommand(config, 'set', [profileKey], profile),
      redisCommand(config, 'incr', [`${prefix}:count:${event.event}`]),
      redisCommand(config, 'rpush', [eventListKey], payload),
    ];
    if (event.contactEmail) {
      writes.push(redisCommand(config, 'set', [contactKey], profile));
    } else if (event.event === 'identity.updated') {
      writes.push(redisCommand(config, 'del', [contactKey]));
    }
    await Promise.all(writes);
    // Upstash appends a POST body as the last argument, so SET cannot carry EX
    // here; each key gets its expiry right after it is written.
    await Promise.all([
      redisCommand(config, 'expire', [profileKey, ttl]),
      ...(event.contactEmail ? [redisCommand(config, 'expire', [contactKey, ttl])] : []),
    ]);
    await redisCommand(config, 'ltrim', [eventListKey, -config.eventListLimit, -1]);
    await redisCommand(config, 'expire', [eventListKey, ttl]);
  } else if (config.consoleFallback && !supabase) {
    console.log('[promptlab.telemetry]', payload);
  }

  if (supabase) {
    await insertUsageRow(supabase, telemetryUsageRow(event, {
      country: meta?.country,
      environment: config.prefix,
      now: event?.occurredAt ? new Date(event.occurredAt) : new Date(),
    }), config);
    await purgeExpiredUsageRows(supabase, config).catch(() => {});
    mode = hasKv(config) ? 'redis+supabase' : 'supabase';
  }

  return { ok: true, mode };
}

// PRIV-02: withdrawing consent deletes what the server holds for this device:
// the device profile, the contact record linked to it, and this device's entries
// in the shared event list. A contact record is deleted only when it was written
// by the same device id, so an email address alone cannot delete someone
// else's record. Aggregate counters hold no device or contact data and stay.
export async function deleteTelemetryRecords({ deviceId, contactEmail } = {}, config = buildTelemetryConfig()) {
  const normalizedDeviceId = normalizeShortString(deviceId, 120);
  if (!normalizedDeviceId) {
    throw new TelemetryRequestError('A device id is required to delete telemetry records.', 400);
  }
  const supabase = supabaseConfig(config);
  if (!hasKv(config) && !supabase) {
    return { ok: true, mode: 'noop', deleted: { profile: false, contact: false, events: 0 } };
  }
  if (!hasKv(config)) {
    const events = await deleteUsageRows(supabase, normalizedDeviceId, config);
    return { ok: true, mode: 'supabase', deleted: { profile: false, contact: false, events } };
  }

  const prefix = `${config.prefix}:telemetry`;
  const profileKey = `${prefix}:profile:${normalizedDeviceId}`;
  const eventListKey = `${prefix}:${DEFAULT_EVENT_LIST_KEY}`;

  let contactDeleted = Number(await redisCommand(config, 'del', [`${prefix}:device-contact:${normalizedDeviceId}`])) > 0;
  for (const contactKey of await oldContactKeys(config, prefix, contactEmail)) {
    const contactRecord = parseJsonOrNull(await redisCommand(config, 'get', [contactKey]));
    if (contactRecord && contactRecord.deviceId === normalizedDeviceId) {
      await redisCommand(config, 'del', [contactKey]);
      contactDeleted = true;
    }
  }

  const profileDeleted = Number(await redisCommand(config, 'del', [profileKey])) > 0;

  let eventsDeleted = 0;
  const listed = await redisCommand(config, 'lrange', [eventListKey, 0, -1]);
  const matching = new Set(
    (Array.isArray(listed) ? listed : []).filter((entry) => parseJsonOrNull(entry)?.deviceId === normalizedDeviceId),
  );
  for (const entry of matching) {
    // Upstash appends the POST body as the last argument: LREM key 0 <entry>.
    eventsDeleted += Number(await redisCommand(config, 'lrem', [eventListKey, 0], entry)) || 0;
  }

  if (supabase && INSTALL_ID.test(normalizedDeviceId)) {
    await deleteUsageRows(supabase, normalizedDeviceId, config);
  }

  return {
    ok: true,
    mode: 'redis',
    deleted: { profile: profileDeleted, contact: contactDeleted, events: eventsDeleted },
  };
}

// Contact records written before Dec 26, 2026 are named by email, and a device
// can have several. None are written now and the last expires 180 days later, so
// this lookup can go after June 24, 2027.
async function oldContactKeys(config, prefix, contactEmail) {
  const email = normalizeEmail(contactEmail);
  const keys = new Set(email ? [`${prefix}:contact:${email}`] : []);
  let cursor = '0';
  for (let page = 0; page < CONTACT_SCAN_PAGES; page += 1) {
    const [next, found] = await redisCommand(config, 'scan', [cursor, 'match', `${prefix}:contact:*`, 'count', 1000]);
    for (const key of found) keys.add(key);
    cursor = String(next);
    if (cursor === '0') return keys;
  }
  console.warn('[telemetry] older contact records were not all checked during a withdrawal');
  return keys;
}

function supabaseConfig(config) {
  if (!config?.supabase?.url || !config?.supabase?.serviceKey) return null;
  return config.supabase;
}

function supabaseHeaders(supabase, extra = {}) {
  return {
    apikey: supabase.serviceKey,
    Authorization: `Bearer ${supabase.serviceKey}`,
    ...extra,
  };
}

async function countUsageRowsToday(supabase, config) {
  const day = new Date().toISOString().slice(0, 10);
  const response = await fetchWithTimeout(
    `${supabase.url}/rest/v1/telemetry_events?environment=eq.${telemetryEnvironment(config.prefix)}&day=eq.${day}`,
    { method: 'HEAD', headers: supabaseHeaders(supabase, { Prefer: 'count=exact' }) },
    { service: 'Supabase', timeoutMs: config.redisTimeoutMs },
  );
  const count = Number(String(response.headers.get('content-range') || '').split('/')[1] || NaN);
  if (!response.ok || !Number.isSafeInteger(count) || count < 0) {
    throw new TelemetryRequestError('Telemetry storage is unavailable.', 503);
  }
  return count;
}

async function insertUsageRow(supabase, row, config) {
  const response = await fetchWithTimeout(`${supabase.url}/rest/v1/telemetry_events`, {
    method: 'POST',
    headers: supabaseHeaders(supabase, {
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    }),
    body: JSON.stringify(row),
  }, {
    service: 'Supabase',
    timeoutMs: config.redisTimeoutMs,
  });
  if (!response.ok) {
    throw new TelemetryRequestError('Telemetry storage write failed.', 503);
  }
}

async function purgeExpiredUsageRows(supabase, config) {
  const days = Number(config.retentionDays) || TELEMETRY_RETENTION_DAYS;
  const cutoff = new Date();
  cutoff.setUTCDate(cutoff.getUTCDate() - days);
  const day = cutoff.toISOString().slice(0, 10);
  const response = await fetchWithTimeout(
    `${supabase.url}/rest/v1/telemetry_events?day=lt.${day}`,
    {
      method: 'DELETE',
      headers: supabaseHeaders(supabase, { Prefer: 'return=minimal' }),
    },
    { service: 'Supabase', timeoutMs: config.redisTimeoutMs },
  );
  if (!response.ok) throw new Error('Telemetry retention purge failed.');
}

async function deleteUsageRows(supabase, installId, config) {
  if (!INSTALL_ID.test(installId)) return 0;
  const environment = telemetryEnvironment(config.prefix);
  const response = await fetchWithTimeout(
    `${supabase.url}/rest/v1/telemetry_events?environment=eq.${environment}&install_id=eq.${encodeURIComponent(installId)}`,
    {
      method: 'DELETE',
      headers: supabaseHeaders(supabase, { Prefer: 'count=exact' }),
    },
    { service: 'Supabase', timeoutMs: config.redisTimeoutMs },
  );
  if (!response.ok) {
    throw new TelemetryRequestError('Telemetry storage delete failed.', 503);
  }
  const count = Number(String(response.headers.get('content-range') || '').split('/')[1]);
  return Number.isSafeInteger(count) && count >= 0 ? count : 0;
}

function parseJsonOrNull(value) {
  if (typeof value !== 'string' || !value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

async function redisCommand(config, command, args = [], body = null) {
  const { ok, payload } = await kvCommand(config, command, args, { body, timeoutMs: config.redisTimeoutMs });
  if (!ok || payload?.error) {
    throw new Error(payload?.error || `Redis ${command} failed.`);
  }
  return payload?.result;
}

function normalizeEnum(value, allowed, fallback) {
  const normalized = String(value || '').trim().toLowerCase();
  return allowed.includes(normalized) ? normalized : fallback;
}

function normalizeShortString(value, maxLength = 120) {
  return String(value || '').trim().slice(0, maxLength);
}

function normalizeEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}
