import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const sourceDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const telemetryUrl = pathToFileURL(path.join(sourceDir, 'api', 'telemetry.js')).href;
const telemetryStoreUrl = pathToFileURL(path.join(sourceDir, 'api', '_lib', 'telemetryStore.js')).href;
const productionConfigUrl = pathToFileURL(path.join(sourceDir, 'api', '_lib', 'assertProductionConfig.js')).href;

const SUPABASE_URL = 'https://promptlab-sync.supabase.co';
const SERVICE_KEY = 'sb_secret_test_only';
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
  'VERCEL_ENV',
  'PROMPTLAB_TELEMETRY_PREFIX',
  'PROMPTLAB_TELEMETRY_DAILY_ROW_LIMIT',
];
const ORIGINAL_ENV = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
const ORIGINAL_FETCH = globalThis.fetch;

function resetEnv() {
  for (const key of ENV_KEYS) {
    if (typeof ORIGINAL_ENV[key] === 'undefined') delete process.env[key];
    else process.env[key] = ORIGINAL_ENV[key];
  }
}

async function load(url) {
  return import(`${url}?t=${Date.now()}-${Math.random()}`);
}

function request(body, { origin = 'https://promptlab.tools', country = 'US', method = 'POST', action = '' } = {}) {
  const headers = {
    'Content-Type': 'application/json',
    'X-Forwarded-For': '203.0.113.20',
    Origin: origin,
  };
  if (country) headers['x-vercel-ip-country'] = country;
  const url = new URL('https://promptlab.tools/api/telemetry');
  if (action) url.searchParams.set('action', action);
  return new Request(url, {
    method,
    headers,
    ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
  });
}

function consentedEvent(overrides = {}) {
  return {
    event: 'app.opened',
    surface: 'web',
    deviceId: 'pldev-11111111-2222-4333-8444-555555555555',
    sessionId: 'plsess-should-not-be-stored',
    appVersion: '1.9.0',
    plan: 'free',
    contactEmail: 'person@example.com',
    telemetryEnabled: true,
    context: {
      section: 'create',
      prompt: 'store this prompt and the email person@example.com',
      output: 'model output that must not be stored',
    },
    ...overrides,
  };
}

test.beforeEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
});

test.afterEach(() => {
  resetEnv();
  globalThis.fetch = ORIGINAL_FETCH;
});

test('the usage row keeps only the whitelist and drops prompt text, email, and session id', async () => {
  const { telemetryUsageRow } = await load(telemetryStoreUrl);
  const row = telemetryUsageRow({
    event: 'editor.enhance_requested',
    deviceId: 'pldev-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    sessionId: 'plsess-secret',
    contactEmail: 'person@example.com',
    surface: 'extension',
    appVersion: '1.9.0',
    context: { prompt: 'do not store this prompt' },
  }, { country: 'us', now: new Date('2026-11-30T18:00:00.000Z') });

  assert.deepEqual(row, {
    install_id: 'pldev-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    event_name: 'editor.enhance_requested',
    shell: 'extension',
    app_version: '1.9.0',
    country: 'US',
    day: '2026-11-30',
    environment: 'promptlab',
  });
  assert.equal(telemetryUsageRow({
    event: 'app.opened',
    deviceId: 'pldev-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    surface: 'web',
  }, { environment: 'promptlab-preview' }).environment, 'promptlab-preview');
  assert.equal(JSON.stringify(row).includes('person@example.com'), false);
  assert.equal(JSON.stringify(row).includes('do not store'), false);
  assert.equal(JSON.stringify(row).includes('plsess-secret'), false);
  assert.equal(telemetryUsageRow({
    event: 'app.opened',
    deviceId: 'pldev-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    surface: 'web',
  }, { country: 'United States' }).country, null);
});

test('production telemetry stays off without a flag even when Supabase is configured', async () => {
  process.env.NODE_ENV = 'production';
  process.env.SUPABASE_URL = SUPABASE_URL;
  process.env.SUPABASE_SECRET_KEY = SERVICE_KEY;
  globalThis.fetch = () => { throw new Error('storage should not be called'); };

  const { default: handler } = await load(telemetryUrl);
  const response = await handler(request(consentedEvent()));
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.telemetryDisabled, true);
});

test('an opted-out payload is rejected before storage', async () => {
  process.env.NODE_ENV = 'production';
  process.env.PROMPTLAB_TELEMETRY_ENABLED = 'true';
  process.env.SUPABASE_URL = SUPABASE_URL;
  process.env.SUPABASE_SECRET_KEY = SERVICE_KEY;
  globalThis.fetch = () => { throw new Error('storage should not be called'); };

  const { default: handler } = await load(telemetryUrl);
  const response = await handler(request(consentedEvent({ telemetryEnabled: false })));
  assert.equal(response.status, 400);
  assert.match(await response.text(), /consent is required/i);
});

test('a consented event is inserted as the whitelist row and old rows are purged', async () => {
  process.env.NODE_ENV = 'production';
  process.env.PROMPTLAB_TELEMETRY_ENABLED = 'true';
  process.env.SUPABASE_URL = SUPABASE_URL;
  process.env.SUPABASE_SECRET_KEY = SERVICE_KEY;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init?.method, body: init?.body ? JSON.parse(init.body) : null, headers: init?.headers });
    return new Response(null, { status: 201, headers: { 'content-range': '*/1' } });
  };

  const { default: handler } = await load(telemetryUrl);
  const response = await handler(request(consentedEvent(), { country: 'de' }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, mode: 'supabase' });

  const insert = calls.find((call) => call.method === 'POST');
  assert.equal(insert.url, `${SUPABASE_URL}/rest/v1/telemetry_events`);
  assert.equal(insert.headers.apikey, SERVICE_KEY);
  assert.deepEqual(Object.keys(insert.body).sort(), [
    'app_version', 'country', 'day', 'environment', 'event_name', 'install_id', 'shell',
  ]);
  assert.equal(insert.body.environment, 'promptlab');
  assert.equal(insert.body.country, 'DE');
  assert.equal(insert.body.event_name, 'app.opened');
  assert.equal(insert.body.shell, 'web');
  assert.equal(JSON.stringify(insert.body).includes('person@example.com'), false);
  assert.equal(JSON.stringify(insert.body).includes('store this prompt'), false);
  assert.equal(JSON.stringify(insert.body).includes('plsess-should-not-be-stored'), false);
  assert.equal(JSON.stringify(calls).includes('model output'), false);

  const purge = calls.find((call) => call.method === 'DELETE' && call.url.includes('day=lt.'));
  assert.ok(purge, 'retention purge should run after the insert');
});

test('a preview deployment writes its own partition and withdrawal stays there', async () => {
  process.env.NODE_ENV = 'production';
  process.env.VERCEL_ENV = 'preview';
  process.env.PROMPTLAB_TELEMETRY_ENABLED = 'true';
  process.env.SUPABASE_URL = SUPABASE_URL;
  process.env.SUPABASE_SECRET_KEY = SERVICE_KEY;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init?.method, body: init?.body ? JSON.parse(init.body) : null });
    return new Response(null, { status: 201, headers: { 'content-range': '*/1' } });
  };
  const { default: handler } = await load(telemetryUrl);
  const recorded = await handler(request(consentedEvent()));
  assert.equal(recorded.status, 200);
  const insert = calls.find((call) => call.method === 'POST');
  assert.equal(insert.body.environment, 'promptlab-preview');

  calls.length = 0;
  const withdrawn = await handler(request({
    kind: 'withdraw',
    deviceId: 'pldev-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    telemetryEnabled: false,
  }, { action: 'withdraw', country: '' }));
  assert.equal(withdrawn.status, 200);
  assert.match(calls[0].url, /environment=eq\.promptlab-preview/);
  assert.equal(calls[0].url.includes('environment=eq.promptlab&'), false);
});

test('withdrawal deletes the install rows without requiring consent', async () => {
  process.env.NODE_ENV = 'production';
  process.env.SUPABASE_URL = SUPABASE_URL;
  process.env.SUPABASE_SECRET_KEY = SERVICE_KEY;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init?.method });
    return new Response(null, { status: 200, headers: { 'content-range': '*/2' } });
  };

  const { default: handler } = await load(telemetryUrl);
  const response = await handler(request({
    kind: 'withdraw',
    deviceId: 'pldev-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    contactEmail: 'person@example.com',
    telemetryEnabled: false,
  }, { action: 'withdraw', country: '' }));
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.withdrawn, true);
  assert.equal(payload.deleted.events, 2);
  assert.equal(JSON.stringify(payload).includes('person@example.com'), false);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /environment=eq\.promptlab/);
  assert.match(calls[0].url, /install_id=eq\.pldev-aaaaaaaa/);
  assert.equal(calls[0].method, 'DELETE');
});

test('the desktop webview origin is accepted and a foreign origin is still refused', async () => {
  process.env.NODE_ENV = 'production';
  delete process.env.PROMPTLAB_TELEMETRY_ENABLED;
  const { default: handler } = await load(telemetryUrl);

  const desktop = await handler(request(consentedEvent(), { origin: 'tauri://localhost', country: '' }));
  assert.equal(desktop.status, 200);
  assert.equal(desktop.headers.get('access-control-allow-origin'), 'tauri://localhost');
  const body = await desktop.json();
  assert.equal(body.telemetryDisabled, true);

  const foreign = await handler(request(consentedEvent(), { origin: 'https://evil.example' }));
  assert.equal(foreign.status, 403);
  assert.equal(foreign.headers.get('access-control-allow-origin'), null);
});

test('Supabase does not satisfy the billing durable-store check', async () => {
  const { hasDurableStoreConfig, hasTelemetryStoreConfig } = await load(productionConfigUrl);
  const env = { SUPABASE_URL, SUPABASE_SECRET_KEY: SERVICE_KEY, NODE_ENV: 'production' };
  assert.equal(hasDurableStoreConfig(env), false);
  assert.equal(hasTelemetryStoreConfig(env), true);
  assert.equal(hasTelemetryStoreConfig({ SUPABASE_URL, SUPABASE_SECRET_KEY: 'sb_publishable_x' }), false);
  assert.equal(hasTelemetryStoreConfig({ SUPABASE_URL: 'https://evil.example.com', SUPABASE_SECRET_KEY: SERVICE_KEY }), false);
});

test('without Redis, every instance stops at the same daily row cap', async () => {
  process.env.NODE_ENV = 'production';
  process.env.PROMPTLAB_TELEMETRY_ENABLED = 'true';
  process.env.PROMPTLAB_TELEMETRY_DAILY_ROW_LIMIT = '2';
  process.env.SUPABASE_URL = SUPABASE_URL;
  process.env.SUPABASE_SECRET_KEY = SERVICE_KEY;
  let rows = 0;
  const counted = [];
  globalThis.fetch = async (url, init) => {
    if (init.method === 'HEAD') {
      counted.push(String(url));
      return new Response(null, { status: 200, headers: { 'content-range': `*/${rows}` } });
    }
    if (init.method === 'POST') rows += 1;
    return new Response(null, { status: 201 });
  };
  const instances = [await load(telemetryUrl), await load(telemetryUrl)];
  const replies = [];
  for (let i = 0; i < 4; i += 1) {
    const response = await instances[i % 2].default(request(consentedEvent({ deviceId: `pldev-instance-${i}` })));
    assert.equal(response.status, 200);
    replies.push((await response.json()).reason || 'stored');
  }
  assert.deepEqual(replies, ['stored', 'stored', 'daily-limit', 'daily-limit']);
  assert.equal(rows, 2);
  assert.match(counted[0], /environment=eq\.promptlab&day=eq\.\d{4}-\d\d-\d\d/);
});

test('nothing is written when the daily row count cannot be read', async () => {
  process.env.NODE_ENV = 'production';
  process.env.PROMPTLAB_TELEMETRY_ENABLED = 'true';
  process.env.SUPABASE_URL = SUPABASE_URL;
  process.env.SUPABASE_SECRET_KEY = SERVICE_KEY;
  for (const reply of [new Response(null, { status: 500 }), new Response(null, { status: 200 })]) {
    const methods = [];
    globalThis.fetch = async (_url, init) => { methods.push(init.method); return reply; };
    const { default: handler } = await load(telemetryUrl);
    const response = await handler(request(consentedEvent()));
    assert.equal(response.status, 503);
    assert.deepEqual(methods, ['HEAD']);
  }
});

test('an unsupported event is rejected before the insert', async () => {
  process.env.NODE_ENV = 'production';
  process.env.PROMPTLAB_TELEMETRY_ENABLED = 'true';
  process.env.SUPABASE_URL = SUPABASE_URL;
  process.env.SUPABASE_SECRET_KEY = SERVICE_KEY;
  globalThis.fetch = () => { throw new Error('storage should not be called'); };
  const { default: handler } = await load(telemetryUrl);
  const response = await handler(request(consentedEvent({ event: 'prompt.submitted' })));
  assert.equal(response.status, 400);
  assert.match(await response.text(), /supported telemetry event/i);
});
