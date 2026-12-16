import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  normalizeConsentBasis,
  requiresExplicitConsentForCountry,
  requiresExplicitConsentForTimeZone,
  resolveTelemetryConsent,
} from '../shared/telemetryConsent.js';

const sourceDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const telemetryUrl = pathToFileURL(path.join(sourceDir, 'api', 'telemetry.js')).href;
const ENV_KEYS = [
  'NODE_ENV',
  'PROMPTLAB_TELEMETRY_ENABLED',
  'PROMPTLAB_TELEMETRY_CONSOLE_FALLBACK',
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'SUPABASE_URL',
  'SUPABASE_SECRET_KEY',
];
const ORIGINAL_ENV = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

function resetEnv() {
  for (const key of ENV_KEYS) {
    if (typeof ORIGINAL_ENV[key] === 'undefined') delete process.env[key];
    else process.env[key] = ORIGINAL_ENV[key];
  }
}

function useConsoleStore() {
  for (const key of ENV_KEYS) delete process.env[key];
  process.env.NODE_ENV = 'test';
  process.env.PROMPTLAB_TELEMETRY_ENABLED = 'true';
  process.env.PROMPTLAB_TELEMETRY_CONSOLE_FALLBACK = 'true';
}

async function postEvent({ consentBasis, country, ip }) {
  const { default: handler } = await import(`${telemetryUrl}?t=${Date.now()}-${Math.random()}`);
  const headers = {
    'Content-Type': 'application/json',
    Origin: 'https://promptlab.tools',
    'X-Forwarded-For': ip,
  };
  if (country) headers['x-vercel-ip-country'] = country;
  const response = await handler(new Request('https://promptlab.tools/api/telemetry', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      kind: 'event',
      event: 'app.opened',
      appVersion: '1.9.0',
      surface: 'web',
      deviceId: 'pldev-consent-default-test',
      sessionId: 'plsess-consent-default-test',
      telemetryEnabled: true,
      ...(consentBasis ? { consentBasis } : {}),
      context: {},
    }),
  }));
  return { status: response.status, body: await response.json() };
}

test.afterEach(resetEnv);

test('a stored choice wins everywhere', () => {
  assert.deepEqual(resolveTelemetryConsent('granted', { timeZone: 'Europe/Paris' }), { consent: 'granted', basis: 'explicit' });
  assert.deepEqual(resolveTelemetryConsent('denied', { timeZone: 'America/Chicago' }), { consent: 'denied', basis: 'explicit' });
});

test('European, UTC and unknown time zones keep the explicit prompt', () => {
  for (const timeZone of ['Europe/London', 'Europe/Berlin', 'Atlantic/Canary', 'Asia/Nicosia', 'UTC', 'Etc/GMT+2', '', undefined]) {
    assert.equal(requiresExplicitConsentForTimeZone(timeZone), true, String(timeZone));
    assert.deepEqual(resolveTelemetryConsent(null, { timeZone }), { consent: null, basis: null }, String(timeZone));
  }
});

test('other time zones default on with a default basis', () => {
  for (const timeZone of ['America/New_York', 'America/Los_Angeles', 'Asia/Tokyo', 'Australia/Sydney']) {
    assert.deepEqual(resolveTelemetryConsent(null, { timeZone }), { consent: 'granted', basis: 'default' }, timeZone);
    assert.deepEqual(resolveTelemetryConsent('garbage', { timeZone }), { consent: 'granted', basis: 'default' }, timeZone);
  }
});

test('opt-in countries and unknown countries require explicit consent', () => {
  for (const country of ['DE', 'fr', 'GB', 'IE', 'NO', 'CH', 'JE', 'RE', '', null, 'XYZ']) {
    assert.equal(requiresExplicitConsentForCountry(country), true, String(country));
  }
  for (const country of ['US', 'CA', 'JP', 'BR', 'AU']) {
    assert.equal(requiresExplicitConsentForCountry(country), false, country);
  }
});

test('a missing or unknown consent basis counts as explicit', () => {
  assert.equal(normalizeConsentBasis(undefined), 'explicit');
  assert.equal(normalizeConsentBasis('anything'), 'explicit');
  assert.equal(normalizeConsentBasis('default'), 'default');
});

test('the server drops default-consent events from opt-in countries and stores nothing', async () => {
  useConsoleStore();
  for (const country of ['DE', 'GB', '']) {
    const { status, body } = await postEvent({ consentBasis: 'default', country, ip: `198.51.100.${country.length + 10}` });
    assert.equal(status, 200, country);
    assert.deepEqual(body, { ok: true, stored: false, reason: 'explicit-consent-required' }, country);
  }
});

test('the server accepts default-consent events from other countries', async () => {
  useConsoleStore();
  const { status, body } = await postEvent({ consentBasis: 'default', country: 'US', ip: '198.51.100.40' });
  assert.equal(status, 200);
  assert.notEqual(body.stored, false);
  assert.equal(body.ok, true);
});

test('the server accepts explicit consent from opt-in countries', async () => {
  useConsoleStore();
  for (const consentBasis of ['explicit', undefined]) {
    const { status, body } = await postEvent({ consentBasis, country: 'DE', ip: '198.51.100.50' });
    assert.equal(status, 200, String(consentBasis));
    assert.notEqual(body.stored, false, String(consentBasis));
  }
});
