import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { generateKeyPairSync, sign } from 'node:crypto';
import { FREE_DAILY_RUNS } from '../shared/pricing.js';

import {
  ErrorCategory,
  HostedLimitCode,
  normalizeError,
} from '../prompt-lab-extension/src/lib/errorTaxonomy.js';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const sourceDir = path.resolve(testDir, '..');
const proxyModuleUrl = pathToFileURL(
  path.join(sourceDir, 'api', 'proxy.js'),
).href;

const ORIGINAL_FETCH = globalThis.fetch;
const ENV_KEYS = [
  'HOSTED_ANONYMOUS_SHARE_PERCENT',
  'NODE_ENV',
  'ANTHROPIC_API_KEY',
  'OPENAI_API_KEY',
  'GEMINI_API_KEY',
  'OPENROUTER_API_KEY',
  'HOSTED_ALLOWED_OPENAI_MODELS',
  'HOSTED_ALLOWED_GEMINI_MODELS',
  'HOSTED_ALLOWED_OPENROUTER_MODELS',
  'HOSTED_PROXY_ENABLED',
  'HOSTED_SHARED_KEY_ENABLED',
  'PROMPTLAB_WEB_ORIGIN',
  'VITE_PROMPTLAB_WEB_ORIGIN',
  'PROMPTLAB_PROXY_ALLOWED_ORIGINS',
  'HOSTED_ALLOWED_ANTHROPIC_MODELS',
  'HOSTED_MAX_TOKENS',
  'HOSTED_MAX_INPUT_CHARS',
  'PROMPTLAB_ANTHROPIC_TIMEOUT_MS',
  'PROMPTLAB_REDIS_TIMEOUT_MS',
  'HOSTED_DEMO_DAILY_LIMIT',
  'HOSTED_GLOBAL_DAILY_LIMIT',
  'HOSTED_BURST_LIMIT',
  'HOSTED_CYCLE_BUDGET_USD',
  'HOSTED_BUDGET_CYCLE_DAY',
  'HOSTED_IP_DAILY_BUDGET_USD',
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'CLERK_JWT_ISSUER',
  'CLERK_JWT_AUDIENCE',
  'CLERK_AUTHORIZED_PARTIES',
  'PROMPTLAB_PRO_OWNER_CLERK_USER_IDS',
  'PROMPTLAB_OWNER_CLERK_USER_IDS',
  'PROMPTLAB_PRO_OWNER_USER_IDS',
  'PROMPTLAB_OWNER_USER_IDS',
];
// Most tests here send no session. They cover the other limits, so the
// anonymous share is off unless a test sets it.
process.env.HOSTED_ANONYMOUS_SHARE_PERCENT = '100';
const ORIGINAL_ENV = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
);

function resetEnv() {
  for (const key of ENV_KEYS) {
    if (typeof ORIGINAL_ENV[key] === 'undefined') {
      delete process.env[key];
    } else {
      process.env[key] = ORIGINAL_ENV[key];
    }
  }
}

async function loadHandler() {
  const mod = await import(`${proxyModuleUrl}?t=${Date.now()}-${Math.random()}`);
  return mod.default;
}

function makeRequest({
  targetUrl = 'https://api.anthropic.com/v1/messages',
  headers = {},
  requestOrigin = 'https://promptlab.tools',
  clientIp = '203.0.113.10',
  outerHeaders = {},
  body = {
    model: 'claude-sonnet-4-6',
    max_tokens: 800,
    messages: [{ role: 'user', content: 'hello' }],
  },
} = {}) {
  return new Request('https://promptlab.tools/api/proxy', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(requestOrigin ? { Origin: requestOrigin } : {}),
      ...(clientIp ? { 'x-forwarded-for': clientIp } : {}),
      ...outerHeaders,
    },
    body: JSON.stringify({
      targetUrl,
      headers,
      body: JSON.stringify(body),
    }),
  });
}

test.afterEach(() => {
  resetEnv();
  globalThis.fetch = ORIGINAL_FETCH;
});

test('production defaults the whole proxy route off, including BYOK requests', async () => {
  process.env.NODE_ENV = 'production';
  process.env.ANTHROPIC_API_KEY = 'server-key';
  delete process.env.HOSTED_PROXY_ENABLED;
  delete process.env.HOSTED_SHARED_KEY_ENABLED;
  globalThis.fetch = assert.fail;

  const handler = await loadHandler();
  const byokResponse = await handler(makeRequest({
    headers: {
      'x-api-key': 'user-key',
      'anthropic-version': '2023-06-01',
    },
  }));
  assert.equal(byokResponse.status, 503);
  assert.match(await byokResponse.text(), /proxy is disabled/i);

  const sharedResponse = await handler(makeRequest({
    headers: { 'x-api-key': '__plb_hosted_shared_key__' },
  }));
  assert.equal(sharedResponse.status, 503);
  assert.match(await sharedResponse.text(), /proxy is disabled/i);
});

test('an enabled production proxy preserves BYOK while shared-key injection stays separately disabled', async () => {
  process.env.NODE_ENV = 'production';
  process.env.ANTHROPIC_API_KEY = 'server-key';
  process.env.HOSTED_PROXY_ENABLED = 'true';
  process.env.HOSTED_SHARED_KEY_ENABLED = 'false';

  const captured = [];
  globalThis.fetch = async (_url, init) => {
    captured.push(init.headers);
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const handler = await loadHandler();
  const byokResponse = await handler(makeRequest({
    headers: {
      'x-api-key': 'user-key',
      'anthropic-version': '2023-06-01',
    },
  }));
  assert.equal(byokResponse.status, 200);
  assert.equal(captured[0]['x-api-key'], 'user-key');

  const sharedResponse = await handler(makeRequest({
    headers: { 'x-api-key': '__plb_hosted_shared_key__' },
  }));
  assert.equal(sharedResponse.status, 403);
  assert.match(await sharedResponse.text(), /shared-key access is disabled/i);
  assert.equal(captured.length, 1);
});

test('production shared-key mode requires both hosted feature flags', async () => {
  process.env.NODE_ENV = 'production';
  process.env.ANTHROPIC_API_KEY = 'server-key';
  process.env.HOSTED_PROXY_ENABLED = 'true';
  process.env.HOSTED_SHARED_KEY_ENABLED = 'true';
  process.env.HOSTED_CYCLE_BUDGET_USD = '180';
  process.env.KV_REST_API_URL = 'https://redis.example.test';
  process.env.KV_REST_API_TOKEN = 'redis-token';

  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://redis.example.test/')) {
      const result = init?.method === 'POST' ? [0] : String(url).includes('/pttl/') ? 60_000 : 1;
      return new Response(JSON.stringify({ result }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    assert.equal(init.headers['x-api-key'], 'server-key');
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const handler = await loadHandler();
  const response = await handler(makeRequest({
    headers: { 'x-api-key': '__plb_hosted_shared_key__' },
  }));
  assert.equal(response.status, 200);
});

test('proxy preserves user auth and only injects the shared key when auth is missing', async () => {
  process.env.ANTHROPIC_API_KEY = 'server-key';
  process.env.HOSTED_DEMO_DAILY_LIMIT = '10';

  const captured = [];
  globalThis.fetch = async (_url, init) => {
    captured.push({
      headers: init.headers,
      body: JSON.parse(init.body),
    });
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const handler = await loadHandler();

  const userKeyResponse = await handler(makeRequest({
    headers: {
      'x-api-key': 'user-key',
      'anthropic-version': '2023-06-01',
    },
  }));
  assert.equal(userKeyResponse.status, 200);
  assert.equal(captured[0].headers['x-api-key'], 'user-key');

  const sharedKeyResponse = await handler(makeRequest({
    headers: {
      'x-api-key': '__plb_hosted_shared_key__',
      'anthropic-version': '2023-06-01',
    },
  }));
  assert.equal(sharedKeyResponse.status, 200);
  assert.equal(captured[1].headers['x-api-key'], 'server-key');
});

test('proxy accepts only exact configured web or extension origins', async () => {
  process.env.HOSTED_PROXY_ENABLED = 'true';
  process.env.HOSTED_SHARED_KEY_ENABLED = 'false';
  process.env.PROMPTLAB_PROXY_ALLOWED_ORIGINS = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';

  const capturedOrigins = [];
  globalThis.fetch = async (_url, init) => {
    capturedOrigins.push(init.headers['x-api-key']);
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const handler = await loadHandler();
  const webResponse = await handler(makeRequest({
    headers: { 'x-api-key': 'web-key' },
  }));
  assert.equal(webResponse.status, 200);
  assert.equal(webResponse.headers.get('Access-Control-Allow-Origin'), 'https://promptlab.tools');
  assert.equal(webResponse.headers.get('Vary'), 'Origin');

  const extensionResponse = await handler(makeRequest({
    requestOrigin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    headers: { 'x-api-key': 'extension-key' },
  }));
  assert.equal(extensionResponse.status, 200);
  assert.equal(
    extensionResponse.headers.get('Access-Control-Allow-Origin'),
    'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
  );

  // mobile.promptlab.tools is retired (no DNS record); the phone app is served
  // from https://promptlab.tools/mobile/. The old host gets no CORS access.
  const mobileResponse = await handler(makeRequest({
    requestOrigin: 'https://mobile.promptlab.tools',
    headers: { 'x-api-key': 'mobile-key' },
  }));
  assert.equal(mobileResponse.status, 403);
  assert.equal(mobileResponse.headers.get('Access-Control-Allow-Origin'), null);

  const evilResponse = await handler(makeRequest({
    requestOrigin: 'https://evil.example',
    headers: { 'x-api-key': 'evil-key' },
  }));
  assert.equal(evilResponse.status, 403);
  assert.equal(evilResponse.headers.get('Access-Control-Allow-Origin'), null);

  const missingOriginResponse = await handler(makeRequest({
    requestOrigin: '',
    headers: { 'x-api-key': 'missing-origin-key' },
  }));
  assert.equal(missingOriginResponse.status, 403);
  assert.deepEqual(capturedOrigins, ['web-key', 'extension-key']);
});

test('proxy preflight is origin-specific and fails closed when the route is disabled', async () => {
  process.env.NODE_ENV = 'production';
  process.env.HOSTED_PROXY_ENABLED = 'true';

  const handler = await loadHandler();
  const allowed = await handler(new Request('https://promptlab.tools/api/proxy', {
    method: 'OPTIONS',
    headers: { Origin: 'https://promptlab.tools' },
  }));
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('Access-Control-Allow-Origin'), 'https://promptlab.tools');
  assert.doesNotMatch(allowed.headers.get('Access-Control-Allow-Origin'), /\*/);

  const rejected = await handler(new Request('https://promptlab.tools/api/proxy', {
    method: 'OPTIONS',
    headers: { Origin: 'https://evil.example' },
  }));
  assert.equal(rejected.status, 403);

  process.env.HOSTED_PROXY_ENABLED = 'false';
  const disabled = await handler(new Request('https://promptlab.tools/api/proxy', {
    method: 'OPTIONS',
    headers: { Origin: 'https://promptlab.tools' },
  }));
  assert.equal(disabled.status, 503);
  assert.match(await disabled.text(), /proxy is disabled/i);
});

test('proxy restricts endpoints and models while clamping token budgets', async () => {
  process.env.ANTHROPIC_API_KEY = 'server-key';
  delete process.env.OPENAI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  process.env.HOSTED_ALLOWED_ANTHROPIC_MODELS = 'claude-sonnet-4-6';
  process.env.HOSTED_MAX_TOKENS = '1024';
  process.env.HOSTED_DEMO_DAILY_LIMIT = '10';

  const captured = [];
  globalThis.fetch = async (_url, init) => {
    captured.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const handler = await loadHandler();

  const blocked = await handler(makeRequest({
    targetUrl: 'https://api.openai.com/v1/chat/completions',
  }));
  assert.equal(blocked.status, 403);
  assert.match(await blocked.text(), /Hosted OpenAI is not configured/i);
  assert.equal(captured.length, 0);

  for (const targetUrl of [
    'https://api.anthropic.com/v1/organizations',
    'https://api.anthropic.com/v1/messages?beta=true',
    'https://api.anthropic.com/v1/messages/extra',
    'https://api.anthropic.com.evil.example/v1/messages',
  ]) {
    const response = await handler(makeRequest({ targetUrl }));
    assert.equal(response.status, 403, targetUrl);
  }

  const rejected = await handler(makeRequest({ body: { model: 'claude-opus-4-8', messages: [{ role: 'user', content: 'hello' }] } }));
  assert.equal(rejected.status, 400);
  assert.equal(captured.length, 0);

  const allowed = await handler(makeRequest({
    headers: { 'x-api-key': '__plb_hosted_shared_key__' },
    body: {
      model: 'claude-sonnet-4-6',
      max_tokens: 4096,
      messages: [{ role: 'user', content: 'hello' }],
    },
  }));
  assert.equal(allowed.status, 200);
  assert.equal(captured[0].model, 'claude-sonnet-4-6');
  assert.equal(captured[0].max_tokens, 1024);
});

test('a caller key may use the model output ceiling and the shared key stays at 8192', async () => {
  process.env.ANTHROPIC_API_KEY = 'server-key';
  delete process.env.HOSTED_MAX_TOKENS;
  process.env.HOSTED_DEMO_DAILY_LIMIT = '10';
  const captured = [];
  globalThis.fetch = async (_url, init) => {
    captured.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const handler = await loadHandler();
  const ownKey = await handler(makeRequest({
    headers: { 'x-api-key': 'user-key', 'anthropic-version': '2023-06-01' },
    body: { model: 'claude-sonnet-4-6', max_tokens: 32768, messages: [{ role: 'user', content: 'expand this' }] },
  }));
  assert.equal(ownKey.status, 200);
  assert.equal(captured[0].max_tokens, 32768);
  const ownKeyCeiling = await handler(makeRequest({
    headers: { 'x-api-key': 'user-key', 'anthropic-version': '2023-06-01' },
    body: { model: 'claude-sonnet-4-6', max_tokens: 200000, messages: [{ role: 'user', content: 'expand this' }] },
  }));
  assert.equal(ownKeyCeiling.status, 200);
  assert.equal(captured[1].max_tokens, 128000);

  const shared = await handler(makeRequest({
    headers: { 'x-api-key': '__plb_hosted_shared_key__' },
    body: { model: 'claude-sonnet-4-6', max_tokens: 32768, messages: [{ role: 'user', content: 'expand this' }] },
  }));
  assert.equal(shared.status, 200);
  assert.equal(captured[2].max_tokens, 8192);
  assert.equal(shared.headers.get('X-Hosted-Max-Tokens'), '8192');

  process.env.HOSTED_MAX_TOKENS = '16384';
  const raised = await handler(makeRequest({
    headers: { 'x-api-key': '__plb_hosted_shared_key__' },
    body: { model: 'claude-sonnet-4-6', max_tokens: 32768, messages: [{ role: 'user', content: 'expand this' }] },
  }));
  assert.equal(raised.status, 200);
  assert.equal(captured[3].max_tokens, 16384);

  process.env.HOSTED_MAX_TOKENS = '200000';
  const bounded = await handler(makeRequest({
    headers: { 'x-api-key': '__plb_hosted_shared_key__' },
    body: { model: 'claude-sonnet-4-6', max_tokens: 200000, messages: [{ role: 'user', content: 'expand this' }] },
  }));
  assert.equal(bounded.status, 200);
  assert.equal(captured[4].max_tokens, 128000);
});

test('proxy rejects oversized hosted provider inputs before the provider call', async () => {
  process.env.ANTHROPIC_API_KEY = 'server-key';
  process.env.HOSTED_MAX_INPUT_CHARS = '100';
  process.env.HOSTED_DEMO_DAILY_LIMIT = '10';
  globalThis.fetch = assert.fail;

  const handler = await loadHandler();
  const response = await handler(makeRequest({
    headers: { 'x-api-key': '__plb_hosted_shared_key__' },
    body: {
      model: 'claude-sonnet-4-6',
      max_tokens: 800,
      messages: [{ role: 'user', content: 'x'.repeat(200) }],
    },
  }));

  assert.equal(response.status, 400);
  assert.match(await response.text(), /100-character limit/i);
});

test('proxy forwards only the provider header allowlist', async () => {
  let capturedHeaders;
  globalThis.fetch = async (_url, init) => {
    capturedHeaders = init.headers;
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const handler = await loadHandler();
  const response = await handler(makeRequest({
    headers: {
      'x-api-key': 'user-key',
      'anthropic-version': '2023-06-01',
      cookie: 'session=do-not-forward',
      host: 'internal.example',
      origin: 'https://evil.example',
      'x-forwarded-for': '127.0.0.1',
    },
  }));

  assert.equal(response.status, 200);
  assert.equal(capturedHeaders['x-api-key'], 'user-key');
  assert.equal(capturedHeaders['anthropic-version'], '2023-06-01');
  assert.equal(capturedHeaders['content-type'], 'application/json');
  assert.equal(capturedHeaders.cookie, undefined);
  assert.equal(capturedHeaders.host, undefined);
  assert.equal(capturedHeaders.origin, undefined);
  assert.equal(capturedHeaders['x-forwarded-for'], undefined);
});

test('proxy enforces the shared-key daily limit', async () => {
  process.env.ANTHROPIC_API_KEY = 'server-key';
  process.env.HOSTED_DEMO_DAILY_LIMIT = '1';

  globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

  const handler = await loadHandler();

  const first = await handler(makeRequest({
    headers: { 'x-api-key': '__plb_hosted_shared_key__' },
  }));
  assert.equal(first.status, 200);

  const second = await handler(makeRequest({
    headers: { 'x-api-key': '__plb_hosted_shared_key__' },
  }));
  assert.equal(second.status, 429);
  assert.match(await second.text(), /daily hosted demo limit reached/i);
});

test('rejected hosted requests do not spend the daily demo quota', async () => {
  process.env.HOSTED_DEMO_DAILY_LIMIT = '1';
  process.env.HOSTED_MAX_INPUT_CHARS = '100';
  let upstreamCalls = 0;
  globalThis.fetch = async () => {
    upstreamCalls += 1;
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const handler = await loadHandler();
  const sharedKey = { 'x-api-key': '__plb_hosted_shared_key__' };

  // Missing server key, oversized body and malformed body are all refused
  // before the demo counter moves.
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal((await handler(makeRequest({ headers: sharedKey }))).status, 503);
  process.env.ANTHROPIC_API_KEY = 'server-key';
  assert.equal((await handler(makeRequest({
    headers: sharedKey,
    body: { model: 'claude-sonnet-4-6', max_tokens: 800, messages: [{ role: 'user', content: 'x'.repeat(200) }] },
  }))).status, 400);
  assert.equal((await handler(makeRequest({ headers: sharedKey, body: null }))).status, 400);
  assert.equal(upstreamCalls, 0);

  // The single daily request is still available, and the client is told the
  // cap so it can show "0 of 1 left".
  const served = await handler(makeRequest({ headers: sharedKey }));
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('X-Demo-Limit'), '1');
  assert.equal(served.headers.get('X-Demo-Remaining'), '0');
  assert.match(served.headers.get('X-Demo-Reset'), /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(served.headers.get('X-Global-Limit'), '100');
  assert.equal(served.headers.get('X-Hosted-Access'), 'standard');

  const limited = await handler(makeRequest({ headers: sharedKey }));
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('X-Demo-Limit'), '1');
  assert.equal(limited.headers.get('X-Demo-Remaining'), '0');
  assert.equal(upstreamCalls, 1);
});

test('proxy enforces a shared global daily limit across client IPs', async () => {
  process.env.ANTHROPIC_API_KEY = 'server-key';
  process.env.HOSTED_DEMO_DAILY_LIMIT = '10';
  process.env.HOSTED_GLOBAL_DAILY_LIMIT = '1';

  let providerCalls = 0;
  globalThis.fetch = async () => {
    providerCalls += 1;
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const handler = await loadHandler();
  const first = await handler(makeRequest({
    clientIp: '203.0.113.10',
    headers: { 'x-api-key': '__plb_hosted_shared_key__' },
  }));
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('X-Global-Remaining'), '0');

  const second = await handler(makeRequest({
    clientIp: '203.0.113.11',
    headers: { 'x-api-key': '__plb_hosted_shared_key__' },
  }));
  assert.equal(second.status, 429);
  assert.match(await second.text(), /service daily budget reached/i);
  assert.equal(second.headers.get('X-Global-Remaining'), '0');
  assert.equal(providerCalls, 1);
});

// Mirrors providers.js: the client rebuilds the proxy 429 into an Error that
// carries the body's code, limit, and reset time before classification.
async function classifyProxy429(response) {
  const data = await response.clone().json();
  const error = new Error(data.error);
  error.status = response.status;
  error.code = data.code;
  error.limit = data.limit;
  error.resetAt = data.reset_at;
  return normalizeError(error, 'anthropic');
}

test('proxy 429s carry a code, limit, and reset time the client attributes to Prompt Lab', async () => {
  process.env.ANTHROPIC_API_KEY = 'server-key';
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

  const cases = [
    {
      code: HostedLimitCode.BURST,
      env: { HOSTED_BURST_LIMIT: '1' },
      limit: 1,
      request: (clientIp) => makeRequest({ clientIp, headers: { 'x-api-key': 'user-key' } }),
      secondIp: '203.0.113.10',
      action: 'retry',
    },
    {
      code: HostedLimitCode.DEMO,
      env: { HOSTED_DEMO_DAILY_LIMIT: '1' },
      limit: 1,
      request: (clientIp) => makeRequest({ clientIp, headers: { 'x-api-key': '__plb_hosted_shared_key__' } }),
      secondIp: '203.0.113.10',
      action: 'open_provider_settings',
    },
    {
      code: HostedLimitCode.GLOBAL,
      env: { HOSTED_DEMO_DAILY_LIMIT: '10', HOSTED_GLOBAL_DAILY_LIMIT: '1' },
      limit: 1,
      request: (clientIp) => makeRequest({ clientIp, headers: { 'x-api-key': '__plb_hosted_shared_key__' } }),
      secondIp: '203.0.113.11',
      action: 'open_provider_settings',
    },
  ];

  for (const entry of cases) {
    resetEnv();
    process.env.ANTHROPIC_API_KEY = 'server-key';
    Object.assign(process.env, entry.env);
    const handler = await loadHandler();

    assert.equal((await handler(entry.request('203.0.113.10'))).status, 200, entry.code);
    const limited = await handler(entry.request(entry.secondIp));
    assert.equal(limited.status, 429, entry.code);

    const body = await limited.clone().json();
    assert.equal(body.code, entry.code);
    assert.equal(body.limit, entry.limit);
    assert.ok(Date.parse(body.reset_at) > Date.now(), `${entry.code} reset_at is a future ISO time`);
    assert.equal(typeof body.error, 'string');

    const appError = await classifyProxy429(limited);
    assert.equal(appError.category, ErrorCategory.RATE_LIMIT, entry.code);
    assert.equal(appError.code, entry.code);
    assert.equal(appError.source, 'prompt-lab');
    assert.equal(appError.retryable, false, `${entry.code} must not auto-retry`);
    assert.match(appError.userMessage, /Prompt Lab limit, not an Anthropic one/);
    assert.doesNotMatch(appError.userMessage, /anthropic rate limit hit/i);
    assert.deepEqual(appError.actions, [entry.action]);
  }
});

// A store that serves the dollar budget but fails the request-count windows,
// so the count windows' own fail-closed paths stay covered.
function budgetOnlyStore(fallback = assert.fail) {
  process.env.HOSTED_CYCLE_BUDGET_USD = '180';
  process.env.KV_REST_API_URL = 'https://redis.example.test';
  process.env.KV_REST_API_TOKEN = 'redis-token';
  return async (url, init) => {
    const target = String(url);
    if (!target.startsWith('https://redis.example.test/')) return fallback(url, init);
    if (init?.method !== 'POST') return new Response('down', { status: 500 });
    const command = JSON.parse(init.body);
    assert.equal(command[0], 'EVAL');
    return new Response(JSON.stringify({ result: [0] }), { status: 200 });
  };
}

test('production shared-key requests fail closed when durable rate limiting is unavailable', async () => {
  process.env.NODE_ENV = 'production';
  process.env.ANTHROPIC_API_KEY = 'server-key';
  process.env.HOSTED_PROXY_ENABLED = 'true';
  process.env.HOSTED_SHARED_KEY_ENABLED = 'true';
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  globalThis.fetch = budgetOnlyStore();

  const handler = await loadHandler();
  const response = await handler(makeRequest({
    headers: { 'x-api-key': '__plb_hosted_shared_key__' },
  }));

  assert.equal(response.status, 503);
  assert.match(await response.text(), /usage protection is unavailable/i);
});

test('proxy returns upstream streaming bodies without buffering them first', async () => {
  process.env.ANTHROPIC_API_KEY = 'server-key';
  process.env.HOSTED_DEMO_DAILY_LIMIT = '10';

  const encoder = new TextEncoder();
  let upstreamAborted = false;
  globalThis.fetch = async (_url, init) => new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"type":"content_block_delta","delta":{"text":"Copy-ready"}}\n\n'));
        init.signal.addEventListener('abort', () => {
          upstreamAborted = true;
        }, { once: true });
      },
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    },
  );

  const handler = await loadHandler();
  const response = await Promise.race([
    handler(makeRequest({
      headers: { 'x-api-key': '__plb_hosted_shared_key__' },
      body: {
        model: 'claude-sonnet-4-6',
        max_tokens: 800,
        stream: true,
        messages: [{ role: 'user', content: 'hello' }],
      },
    })),
    new Promise((resolve) => setTimeout(() => resolve('timeout'), 100)),
  ]);

  assert.notEqual(response, 'timeout');
  assert.equal(response.headers.get('Content-Type'), 'text/event-stream');
  const reader = response.body.getReader();
  const first = await reader.read();
  await reader.cancel();
  assert.equal(new TextDecoder().decode(first.value), 'data: {"type":"content_block_delta","delta":{"text":"Copy-ready"}}\n\n');
  assert.equal(upstreamAborted, true);
});

test('proxy aborts a stalled Anthropic request within the configured safety timeout', async () => {
  process.env.PROMPTLAB_ANTHROPIC_TIMEOUT_MS = '5';

  globalThis.fetch = async (_url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => {
      reject(new DOMException('Aborted', 'AbortError'));
    }, { once: true });
  });

  const handler = await loadHandler();
  const response = await handler(makeRequest({
    headers: {
      'x-api-key': 'user-key',
      'anthropic-version': '2023-06-01',
    },
  }));

  assert.equal(response.status, 504);
  assert.match(await response.text(), /Anthropic request timed out/i);
});

test('proxy allows an active Anthropic stream to complete beyond the legacy timeout ceiling', async () => {
  process.env.PROMPTLAB_ANTHROPIC_TIMEOUT_MS = '40';
  const encoder = new TextEncoder();

  globalThis.fetch = async () => new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('data: first\n\n'));
        setTimeout(() => {
          controller.enqueue(encoder.encode('data: second\n\n'));
          controller.close();
        }, 25);
      },
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    },
  );

  const handler = await loadHandler();
  const response = await handler(makeRequest({
    headers: {
      'x-api-key': 'user-key',
      'anthropic-version': '2023-06-01',
    },
  }));

  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'data: first\n\ndata: second\n\n');
});

test('proxy keeps the Anthropic timeout active after streaming headers arrive', async () => {
  process.env.PROMPTLAB_ANTHROPIC_TIMEOUT_MS = '10';
  let upstreamAborted = false;
  const encoder = new TextEncoder();

  globalThis.fetch = async (_url, init) => new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"type":"message_start"}\n\n'));
        init.signal.addEventListener('abort', () => {
          upstreamAborted = true;
          // Deliberately leave the mock stream open. The timeout wrapper must
          // still fail the downstream read even if the upstream ignores abort.
        }, { once: true });
      },
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    },
  );

  const handler = await loadHandler();
  const response = await handler(makeRequest({
    headers: {
      'x-api-key': 'user-key',
      'anthropic-version': '2023-06-01',
    },
    body: {
      model: 'claude-sonnet-4-6',
      max_tokens: 800,
      stream: true,
      messages: [{ role: 'user', content: 'hello' }],
    },
  }));

  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  const first = await reader.read();
  assert.equal(new TextDecoder().decode(first.value), 'data: {"type":"message_start"}\n\n');
  await assert.rejects(
    () => reader.read(),
    (error) => {
      assert.equal(error?.code, 'EXTERNAL_FETCH_TIMEOUT');
      assert.match(error?.message || '', /Anthropic request timed out/i);
      return true;
    },
  );
  assert.equal(upstreamAborted, true);
});

// An upstream SSE body the test feeds by hand, plus the abort the proxy sends.
function manualStream() {
  const encoder = new TextEncoder();
  const stream = { aborted: false, controller: null };
  stream.send = (text) => stream.controller.enqueue(encoder.encode(text));
  stream.fetch = async (_url, init) => {
    init.signal.addEventListener('abort', () => { stream.aborted = true; }, { once: true });
    return new Response(new ReadableStream({
      start(controller) { stream.controller = controller; },
    }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  };
  return stream;
}

const settleReads = () => new Promise((resolve) => setImmediate(resolve));

for (const target of [
  {
    label: 'Anthropic',
    targetUrl: 'https://api.anthropic.com/v1/messages',
    headers: { 'x-api-key': 'user-key', 'anthropic-version': '2023-06-01' },
    model: 'claude-sonnet-4-6',
  },
  {
    label: 'OpenAI',
    targetUrl: 'https://api.openai.com/v1/chat/completions',
    headers: { authorization: 'Bearer user-key' },
    model: 'gpt-4o-mini',
  },
]) {
  const streamRequest = () => makeRequest({
    targetUrl: target.targetUrl,
    headers: target.headers,
    body: {
      model: target.model,
      max_tokens: 8192,
      stream: true,
      messages: [{ role: 'user', content: 'hello' }],
    },
  });

  test(`${target.label}: an answer that keeps streaming past 55 seconds finishes`, async (t) => {
    const upstream = manualStream();
    globalThis.fetch = upstream.fetch;
    const handler = await loadHandler();
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const response = await handler(streamRequest());
    assert.equal(response.status, 200);
    const text = response.text();
    text.catch(() => {});
    for (let second = 0; second < 150; second += 30) {
      upstream.send(`data: ${second}\n\n`);
      await settleReads();
      t.mock.timers.tick(30_000);
      await settleReads();
    }
    assert.equal(upstream.aborted, false);
    upstream.controller.close();
    assert.equal(await text, 'data: 0\n\ndata: 30\n\ndata: 60\n\ndata: 90\n\ndata: 120\n\n');
  });

  test(`${target.label}: a stream that goes silent for 55 seconds is stopped`, async (t) => {
    const upstream = manualStream();
    globalThis.fetch = upstream.fetch;
    const handler = await loadHandler();
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const response = await handler(streamRequest());
    const text = response.text();
    text.catch(() => {});
    upstream.send('data: first\n\n');
    await settleReads();
    t.mock.timers.tick(54_000);
    await settleReads();
    assert.equal(upstream.aborted, false);
    t.mock.timers.tick(1_000);
    await assert.rejects(text, (error) => error?.code === 'EXTERNAL_FETCH_TIMEOUT');
    assert.equal(upstream.aborted, true);
  });

  test(`${target.label}: a stream that never ends is stopped before the platform limit`, async (t) => {
    const upstream = manualStream();
    globalThis.fetch = upstream.fetch;
    const handler = await loadHandler();
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const response = await handler(streamRequest());
    const text = response.text();
    text.catch(() => {});
    let elapsed = 0;
    while (!upstream.aborted && elapsed < 400_000) {
      upstream.send('data: more\n\n');
      await settleReads();
      t.mock.timers.tick(10_000);
      elapsed += 10_000;
      await settleReads();
    }
    await assert.rejects(text, (error) => error?.code === 'EXTERNAL_FETCH_TIMEOUT');
    assert.ok(elapsed > 60_000, `stopped after ${elapsed}ms`);
    assert.ok(elapsed < 300_000, `stopped after ${elapsed}ms`);
  });

  test(`${target.label}: a request that never answers times out at 55 seconds`, async (t) => {
    let aborted = false;
    globalThis.fetch = async (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        aborted = true;
        reject(init.signal.reason);
      }, { once: true });
    });
    const handler = await loadHandler();
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const pending = handler(streamRequest());
    await settleReads();
    t.mock.timers.tick(54_000);
    await settleReads();
    assert.equal(aborted, false);
    t.mock.timers.tick(1_000);
    const response = await pending;
    assert.equal(response.status, 504);
    assert.match(await response.text(), /timed out after 55000ms/i);
  });
}

test('a slow reader does not count as a stalled upstream', async (t) => {
  const upstream = manualStream();
  globalThis.fetch = upstream.fetch;
  const handler = await loadHandler();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const response = await handler(makeRequest({
    headers: { 'x-api-key': 'user-key', 'anthropic-version': '2023-06-01' },
  }));
  upstream.send('data: first\n\n');
  upstream.send('data: second\n\n');
  await settleReads();
  // Nothing has read the response yet, so no upstream read is waiting.
  t.mock.timers.tick(120_000);
  await settleReads();
  assert.equal(upstream.aborted, false);
  upstream.controller.close();
  assert.equal(await response.text(), 'data: first\n\ndata: second\n\n');
});

test('cancelling a long stream still aborts the upstream request', async (t) => {
  const upstream = manualStream();
  globalThis.fetch = upstream.fetch;
  const handler = await loadHandler();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const response = await handler(makeRequest({
    headers: { 'x-api-key': 'user-key', 'anthropic-version': '2023-06-01' },
  }));
  const reader = response.body.getReader();
  for (let second = 0; second < 90; second += 30) {
    upstream.send('data: more\n\n');
    await reader.read();
    t.mock.timers.tick(30_000);
    await settleReads();
  }
  assert.equal(upstream.aborted, false);
  await reader.cancel();
  assert.equal(upstream.aborted, true);
});

const ownerKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const ownerJwk = { ...ownerKeys.publicKey.export({ format: 'jwk' }), kid: 'owner-test-key', alg: 'RS256' };
const ownerIssuer = 'https://clerk.owner.example.test';

function ownerToken(claims = {}, privateKey = ownerKeys.privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: ownerJwk.kid })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    sub: 'user_owner', sid: 'sess_owner', iss: process.env.CLERK_JWT_ISSUER,
    azp: 'https://promptlab.tools', iat: now, nbf: now - 1, exp: now + 300, ...claims,
  })).toString('base64url');
  const input = `${header}.${payload}`;
  return `${input}.${sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url')}`;
}

function setupOwnerProxy() {
  process.env.NODE_ENV = 'test';
  process.env.CLERK_JWT_ISSUER = ownerIssuer;
  delete process.env.CLERK_JWT_AUDIENCE;
  delete process.env.CLERK_AUTHORIZED_PARTIES;
  process.env.PROMPTLAB_PRO_OWNER_CLERK_USER_IDS = 'user_owner, user_second_owner';
  process.env.HOSTED_PROXY_ENABLED = 'true';
  process.env.HOSTED_SHARED_KEY_ENABLED = 'true';
  process.env.HOSTED_BURST_LIMIT = '1';
  process.env.HOSTED_DEMO_DAILY_LIMIT = '1';
  process.env.HOSTED_GLOBAL_DAILY_LIMIT = '20';
  process.env.ANTHROPIC_API_KEY = 'fixture-shared-key';
  for (const key of ['KV_REST_API_URL', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN']) {
    delete process.env[key];
  }
  let upstreamCalls = 0;
  globalThis.fetch = async (url, init) => {
    if (String(url) === `${process.env.CLERK_JWT_ISSUER}/.well-known/jwks.json`) {
      return new Response(JSON.stringify({ keys: [ownerJwk] }), { status: 200 });
    }
    assert.equal(String(url), 'https://api.anthropic.com/v1/messages');
    assert.equal(init.headers.cookie, undefined);
    assert.equal(init.headers.authorization, undefined);
    assert.equal(init.headers['x-api-key'], 'fixture-shared-key');
    upstreamCalls += 1;
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  return () => upstreamCalls;
}

test('both verified owners bypass exhausted shared-IP limits without consuming the visitor quota', async () => {
  const calls = setupOwnerProxy();
  const handler = await loadHandler();
  assert.equal((await handler(makeRequest())).status, 200);
  assert.equal((await handler(makeRequest())).status, 429);
  for (const sub of ['user_owner', 'user_second_owner', 'user_owner', 'user_second_owner']) {
    const response = await handler(makeRequest({ outerHeaders: { cookie: `other=value; __session=${ownerToken({ sub })}` } }));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('X-Hosted-Access'), 'owner');
    assert.equal(response.headers.get('X-Demo-Remaining'), null);
  }
  assert.equal(calls(), 5);
  assert.equal((await handler(makeRequest())).status, 429);
});

test('verified owners remain subject to the shared service budget', async () => {
  const calls = setupOwnerProxy();
  process.env.HOSTED_GLOBAL_DAILY_LIMIT = '1';
  const handler = await loadHandler();
  const outerHeaders = { authorization: `Bearer ${ownerToken()}` };
  assert.equal((await handler(makeRequest({ outerHeaders }))).status, 200);
  const blocked = await handler(makeRequest({ outerHeaders }));
  assert.equal(blocked.status, 429);
  assert.match(await blocked.text(), /service daily budget reached/i);
  assert.equal(calls(), 1);
});

test('owner access fails closed when the production global budget store is unavailable', async () => {
  const calls = setupOwnerProxy();
  process.env.NODE_ENV = 'production';
  globalThis.fetch = budgetOnlyStore(globalThis.fetch);
  const handler = await loadHandler();
  const response = await handler(makeRequest({ outerHeaders: { cookie: `__session=${ownerToken()}` } }));
  assert.equal(response.status, 503);
  assert.match(await response.text(), /global usage protection is unavailable/i);
  assert.equal(calls(), 0);
});

test('owner access preserves shared-key disablement and body validation', async () => {
  const calls = setupOwnerProxy();
  const handler = await loadHandler();
  const outerHeaders = { cookie: `__session=${ownerToken()}` };
  process.env.HOSTED_SHARED_KEY_ENABLED = 'false';
  assert.equal((await handler(makeRequest({ outerHeaders }))).status, 403);
  process.env.HOSTED_SHARED_KEY_ENABLED = 'true';
  assert.equal((await handler(makeRequest({ outerHeaders, body: null }))).status, 400);
  assert.equal((await handler(makeRequest({ outerHeaders, targetUrl: 'https://attacker.example/v1/messages' }))).status, 403);
  assert.equal(calls(), 0);
});

test('invalid, non-owner and spoofed identities cannot escape the daily demo limit', async () => {
  setupOwnerProxy();
  process.env.HOSTED_BURST_LIMIT = '0';
  const forgedKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  const attempts = [
    { cookie: `__session=${ownerToken({ sub: 'user_visitor', email: 'owner@example.test', owner: true })}` },
    { cookie: `__session=${ownerToken({ exp: 1 })}` },
    { cookie: `__session=${ownerToken({ nbf: Math.floor(Date.now() / 1000) + 600 })}` },
    { cookie: `__session=${ownerToken({ iss: 'https://attacker.example' })}` },
    { cookie: `__session=${ownerToken({ azp: 'https://attacker.example' })}` },
    { cookie: `__session=${ownerToken({ sid: '' })}` },
    { cookie: `__session=${ownerToken({ sts: 'pending' })}` },
    { cookie: `__session=${ownerToken({}, forgedKey)}` },
    { cookie: '__session=malformed' },
    { cookie: '__session=%invalid' },
    { 'x-clerk-user-id': 'user_owner', 'x-owner': 'true' },
    { authorization: 'Bearer invalid', cookie: `__session=${ownerToken()}` },
  ];
  for (const outerHeaders of attempts) {
    const handler = await loadHandler();
    const first = await handler(makeRequest({ outerHeaders }));
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('X-Hosted-Access'), 'standard');
    const blocked = await handler(makeRequest({ outerHeaders }));
    assert.equal(blocked.status, 429);
    assert.match(await blocked.text(), /daily hosted demo limit/i);
  }
});

const signedIn = (sub, ip = '203.0.113.10') => ({
  cookie: `__session=${ownerToken({ sub, sid: `sess_${sub}` })}`,
  'x-forwarded-for': ip,
});

test('two accounts behind one address each get their own daily runs', async () => {
  setupOwnerProxy();
  process.env.HOSTED_BURST_LIMIT = '0';
  const handler = await loadHandler();
  for (const sub of ['user_office_a', 'user_office_b']) {
    assert.equal((await handler(makeRequest({ outerHeaders: signedIn(sub) }))).status, 200, sub);
    const blocked = await handler(makeRequest({ outerHeaders: signedIn(sub) }));
    assert.equal(blocked.status, 429, sub);
    assert.equal((await blocked.json()).code, 'hosted_demo_limit');
  }
});

test('anonymous callers on many addresses cannot use up the runs accounts rely on', async () => {
  const calls = setupOwnerProxy();
  delete process.env.HOSTED_ANONYMOUS_SHARE_PERCENT;
  process.env.HOSTED_BURST_LIMIT = '0';
  process.env.HOSTED_GLOBAL_DAILY_LIMIT = '8';
  const handler = await loadHandler();
  const anonymous = (n) => handler(makeRequest({ outerHeaders: { 'x-forwarded-for': `198.51.100.${n}` } }));
  assert.equal((await anonymous(1)).status, 200);
  assert.equal((await anonymous(2)).status, 200);
  for (let n = 3; n < 20; n += 1) {
    const blocked = await anonymous(n);
    assert.equal(blocked.status, 429);
    const body = await blocked.json();
    assert.equal(body.code, 'hosted_global_limit');
    assert.match(body.error, /sign in/i);
  }
  for (let n = 0; n < 6; n += 1) assert.equal((await handler(makeRequest({ outerHeaders: signedIn(`user_real_${n}`) }))).status, 200);
  assert.equal((await handler(makeRequest({ outerHeaders: signedIn('user_real_last') }))).status, 429);
  assert.equal(calls(), 8);
});

test('one account on two addresses shares one daily limit', async () => {
  const calls = setupOwnerProxy();
  process.env.HOSTED_BURST_LIMIT = '0';
  const handler = await loadHandler();
  assert.equal((await handler(makeRequest({ outerHeaders: signedIn('user_roamer') }))).status, 200);
  assert.equal((await handler(makeRequest({ outerHeaders: signedIn('user_roamer', '198.51.100.7') }))).status, 429);
  assert.equal(calls(), 1);
});

test('the burst guard still counts by address across accounts', async () => {
  setupOwnerProxy();
  const handler = await loadHandler();
  assert.equal((await handler(makeRequest({ outerHeaders: signedIn('user_burst_a') }))).status, 200);
  const blocked = await handler(makeRequest({ outerHeaders: signedIn('user_burst_b') }));
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).code, 'hosted_burst_limit');
});

test('the optional daily spend cap follows the account too', async () => {
  setupOwnerProxy();
  budgetEnv({ ipDaily: '0.05' });
  process.env.ANTHROPIC_API_KEY = 'fixture-shared-key';
  const handler = await loadHandler();
  const run = async (sub) => (await handler(makeRequest({ outerHeaders: signedIn(sub) }))).status;
  const statuses = [];
  for (let i = 0; i < 40 && statuses.at(-1) !== 429; i += 1) statuses.push(await run('user_spender'));
  assert.equal(statuses.at(-1), 429, 'the cap should stop one account');
  assert.equal(await run('user_neighbour'), 200, 'and leave the next account alone');
});

test('the public catalogue reports the daily limit in force', async () => {
  setupOwnerProxy();
  const handler = await loadHandler();
  const get = async () => (await handler(new Request('https://promptlab.tools/api/proxy'))).json();
  assert.equal((await get()).freeDailyRuns, 1);
  delete process.env.HOSTED_DEMO_DAILY_LIMIT;
  assert.equal((await get()).freeDailyRuns, FREE_DAILY_RUNS);
});

test('Clerk key lookup failure preserves visitor limits without an upstream call', async () => {
  setupOwnerProxy();
  process.env.CLERK_JWT_ISSUER = 'https://clerk.unavailable.example.test';
  process.env.HOSTED_BURST_LIMIT = '0';
  const handler = await loadHandler();
  assert.equal((await handler(makeRequest())).status, 200);
  globalThis.fetch = async (url) => {
    assert.equal(String(url), `${process.env.CLERK_JWT_ISSUER}/.well-known/jwks.json`);
    throw new Error('fixture key endpoint unavailable');
  };
  const response = await handler(makeRequest({ outerHeaders: { cookie: `__session=${ownerToken()}` } }));
  assert.equal(response.status, 429);
});

// ── Shared-key dollar budget ──────────────────────────────────────────

const sseResponse = (usage = { input_tokens: 10, output_tokens: 5 }) => new Response([
  `event: message_start\ndata: ${JSON.stringify({ type: 'message_start', message: { id: 'msg_1', usage: { input_tokens: usage.input_tokens, output_tokens: 1 } } })}\n\n`,
  `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'hi' } })}\n\n`,
  `event: message_delta\ndata: ${JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: usage.output_tokens } })}\n\n`,
  'event: message_stop\ndata: {"type":"message_stop"}\n\n',
].join(''), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });

function budgetEnv({ cycle = '180', ipDaily } = {}) {
  process.env.ANTHROPIC_API_KEY = 'server-key';
  process.env.HOSTED_DEMO_DAILY_LIMIT = '0';
  process.env.HOSTED_GLOBAL_DAILY_LIMIT = '0';
  process.env.HOSTED_BURST_LIMIT = '0';
  process.env.HOSTED_CYCLE_BUDGET_USD = cycle;
  process.env.HOSTED_BUDGET_CYCLE_DAY = '14';
  if (ipDaily) process.env.HOSTED_IP_DAILY_BUDGET_USD = ipDaily;
}
const shared = (extra = {}) => makeRequest({ headers: { 'x-api-key': '__plb_hosted_shared_key__' }, ...extra });

test('a streamed shared-key response settles its reservation to the reported cost', async () => {
  // Default body reserves 87 bytes x $3 + 800 x $15 per MTok = 12,261 micro-dollars.
  budgetEnv({ ipDaily: '0.02' });
  globalThis.fetch = async () => sseResponse();
  const handler = await loadHandler();
  for (let i = 0; i < 3; i++) {
    const response = await handler(shared());
    assert.equal(response.status, 200, `request ${i + 1}`);
    assert.match(await response.text(), /message_stop/);
  }
});

test('a cancelled stream keeps its reservation, so spend is never understated', async () => {
  budgetEnv({ ipDaily: '0.02' });
  globalThis.fetch = async () => sseResponse();
  const handler = await loadHandler();
  const first = await handler(shared());
  assert.equal(first.status, 200);
  await first.body.cancel();
  const second = await handler(shared());
  assert.equal(second.status, 429);
  const body = await second.json();
  assert.equal(body.code, HostedLimitCode.DEMO);
  assert.equal(second.headers.get('X-Demo-Remaining'), '0');
});

test('a stream that ends without its closing usage keeps its reservation', async () => {
  budgetEnv({ ipDaily: '0.02' });
  globalThis.fetch = async () => new Response([
    `event: message_start\ndata: ${JSON.stringify({ type: 'message_start', message: { id: 'msg_1', usage: { input_tokens: 10, output_tokens: 1 } } })}\n\n`,
    `event: error\ndata: ${JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } })}\n\n`,
  ].join(''), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  const handler = await loadHandler();
  const first = await handler(shared());
  assert.equal(first.status, 200);
  await first.text();
  const second = await handler(shared());
  assert.equal(second.status, 429);
  assert.equal((await second.json()).code, HostedLimitCode.DEMO);
});

test('a stream stopped for silence keeps its reservation', async (t) => {
  budgetEnv({ ipDaily: '0.02' });
  const upstream = manualStream();
  globalThis.fetch = upstream.fetch;
  const handler = await loadHandler();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const first = await handler(shared());
  assert.equal(first.status, 200);
  const text = first.text();
  text.catch(() => {});
  upstream.send(`data: ${JSON.stringify({ type: 'message_start', message: { usage: { input_tokens: 10, output_tokens: 1 } } })}\n\n`);
  await settleReads();
  t.mock.timers.tick(55_000);
  await assert.rejects(text);
  assert.equal(upstream.aborted, true);
  assert.equal((await handler(shared())).status, 429);
});

test('a non-streamed shared-key response settles from its JSON usage', async () => {
  budgetEnv({ ipDaily: '0.02' });
  globalThis.fetch = async () => new Response(JSON.stringify({ content: [], usage: { input_tokens: 10, output_tokens: 5 } }), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
  const handler = await loadHandler();
  for (let i = 0; i < 3; i++) assert.equal((await handler(shared())).status, 200);
});

test('a refused upstream request releases its reservation', async () => {
  budgetEnv({ ipDaily: '0.02' });
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'overloaded' } }), { status: 529 });
  const handler = await loadHandler();
  for (let i = 0; i < 3; i++) assert.equal((await handler(shared())).status, 529);
});

test('an exhausted cycle budget refuses with a Prompt Lab budget code and the cycle reset', async () => {
  budgetEnv({ cycle: '0.01' });
  globalThis.fetch = assert.fail;
  const handler = await loadHandler();
  const response = await handler(shared());
  assert.equal(response.status, 429);
  const body = await response.json();
  assert.equal(body.code, HostedLimitCode.BUDGET);
  assert.equal(body.scope, 'cycle');
  assert.equal(new Date(body.reset_at).getUTCDate(), 14);
  const error = normalizeError({ message: body.error, code: body.code, resetAt: body.reset_at });
  assert.equal(error.category, ErrorCategory.RATE_LIMIT);
  assert.match(error.userMessage, /not an Anthropic one/);
});

test('shared-key bodies are rebuilt as text only; other content is refused before spending', async () => {
  budgetEnv();
  const sent = [];
  globalThis.fetch = async (_url, init) => { sent.push(JSON.parse(init.body)); return sseResponse(); };
  const handler = await loadHandler();
  const ok = await handler(shared({ body: {
    model: 'claude-sonnet-4-6', max_tokens: 100, stream: true,
    system: [{ type: 'text', text: 'sys', cache_control: { type: 'ephemeral', ttl: '1h' } }],
    messages: [{ role: 'user', content: [{ type: 'text', text: 'hi', cache_control: { type: 'ephemeral' } }] }],
    tools: [{ type: 'web_search_20260209', name: 'web_search' }],
    cache_control: { type: 'ephemeral' }, inference_geo: 'us',
  } }));
  assert.equal(ok.status, 200);
  await ok.text();
  assert.deepEqual(sent[0], {
    model: 'claude-sonnet-4-6', max_tokens: 100, stream: true,
    messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
    system: [{ type: 'text', text: 'sys' }],
  });

  const image = await handler(shared({ body: {
    model: 'claude-sonnet-4-6', max_tokens: 100,
    messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AA==' } }] }],
  } }));
  assert.equal(image.status, 400);
  assert.match(await image.text(), /text content only/);
  assert.equal(sent.length, 1);
});

test('your own key is neither metered nor rebuilt', async () => {
  budgetEnv({ cycle: '0.000001' });
  const sent = [];
  globalThis.fetch = async (_url, init) => { sent.push(JSON.parse(init.body)); return sseResponse(); };
  const handler = await loadHandler();
  const response = await handler(makeRequest({
    headers: { 'x-api-key': 'user-key', 'anthropic-version': '2023-06-01' },
    body: { model: 'claude-sonnet-4-6', max_tokens: 100, messages: [{ role: 'user', content: 'hi' }], tools: [{ name: 'custom' }] },
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(sent[0].tools, [{ name: 'custom' }]);
});

test('production refuses the shared key when no budget is configured', async () => {
  process.env.NODE_ENV = 'production';
  process.env.ANTHROPIC_API_KEY = 'server-key';
  process.env.HOSTED_PROXY_ENABLED = 'true';
  process.env.HOSTED_SHARED_KEY_ENABLED = 'true';
  process.env.KV_REST_API_URL = 'https://redis.example.test';
  process.env.KV_REST_API_TOKEN = 'redis-token';
  globalThis.fetch = async (url) => {
    if (String(url).startsWith('https://redis.example.test/')) {
      return new Response(JSON.stringify({ result: String(url).includes('/pttl/') ? 60_000 : 1 }), { status: 200 });
    }
    return assert.fail('must not reach Anthropic');
  };
  const handler = await loadHandler();
  const response = await handler(shared());
  assert.equal(response.status, 503);
  assert.match(await response.text(), /budget is not configured/);
});

test('production budget metering fails closed when its store is unavailable', async () => {
  process.env.NODE_ENV = 'production';
  process.env.ANTHROPIC_API_KEY = 'server-key';
  process.env.HOSTED_PROXY_ENABLED = 'true';
  process.env.HOSTED_SHARED_KEY_ENABLED = 'true';
  process.env.HOSTED_CYCLE_BUDGET_USD = '180';
  process.env.KV_REST_API_URL = 'https://redis.example.test';
  process.env.KV_REST_API_TOKEN = 'redis-token';
  globalThis.fetch = async (url, init) => {
    if (init?.method === 'POST' && String(url).startsWith('https://redis.example.test')) return new Response('down', { status: 500 });
    if (String(url).startsWith('https://redis.example.test/')) {
      return new Response(JSON.stringify({ result: String(url).includes('/pttl/') ? 60_000 : 1 }), { status: 200 });
    }
    return assert.fail('must not reach Anthropic');
  };
  const handler = await loadHandler();
  const response = await handler(shared());
  assert.equal(response.status, 503);
  assert.match(await response.text(), /budget protection is unavailable/);
});

test('production budget errors in successful Redis HTTP responses fail closed', async () => {
  process.env.NODE_ENV = 'production';
  process.env.ANTHROPIC_API_KEY = 'server-key';
  process.env.HOSTED_PROXY_ENABLED = 'true';
  process.env.HOSTED_SHARED_KEY_ENABLED = 'true';
  process.env.HOSTED_CYCLE_BUDGET_USD = '180';
  process.env.KV_REST_API_URL = 'https://redis.example.test';
  process.env.KV_REST_API_TOKEN = 'redis-token';
  let transactions = 0;
  globalThis.fetch = async (url, init) => {
    assert.ok(String(url).startsWith('https://redis.example.test'));
    if (init?.method === 'POST') {
      transactions += 1;
      const [command, script, keyCount, ...args] = JSON.parse(init.body);
      assert.equal(command, 'EVAL');
      assert.match(script, /Invalid budget counter/);
      assert.equal(keyCount, 2);
      assert.ok(args.slice(0, keyCount).every((key) => key.startsWith('plb:budget:')));
      return new Response(JSON.stringify({ error: 'ERR invalid counter' }), { status: 200 });
    }
    return new Response(JSON.stringify({ result: String(url).includes('/pttl/') ? 60_000 : 1 }));
  };
  const handler = await loadHandler();
  const response = await handler(shared());
  assert.equal(response.status, 503);
  assert.equal(transactions, 1);
  assert.match(await response.text(), /budget protection is unavailable/);
});

test('a count refusal releases its budget reservation, and a budget refusal spends no daily count', async (t) => {
  // One day left in the cycle, so today's pace is the whole remaining budget.
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 10, 13, 12) });
  budgetEnv({ cycle: '0.015' });
  process.env.HOSTED_DEMO_DAILY_LIMIT = '1';
  globalThis.fetch = async () => sseResponse();
  const handler = await loadHandler();
  const visitor = (clientIp) => handler(shared({ clientIp }));

  const first = await visitor('198.51.100.1');
  assert.equal(first.status, 200);
  await first.text();
  const counted = await visitor('198.51.100.1');
  assert.equal(counted.status, 429);
  assert.equal((await counted.json()).code, HostedLimitCode.DEMO);
  // Without the release, a second 12,261 reservation would pass $0.015.
  const other = await visitor('198.51.100.2');
  assert.equal(other.status, 200);
  await other.text();

  process.env.HOSTED_CYCLE_BUDGET_USD = '0.0001';
  const broke = await visitor('198.51.100.3');
  assert.equal(broke.status, 429);
  assert.equal((await broke.json()).code, HostedLimitCode.BUDGET);
  process.env.HOSTED_CYCLE_BUDGET_USD = '1';
  assert.equal((await visitor('198.51.100.3')).status, 200);
});


test('hosted catalogue contains only priced configured choices and calls no provider', async () => {
  process.env.HOSTED_PROXY_ENABLED = 'true';
  process.env.HOSTED_ALLOWED_ANTHROPIC_MODELS = 'claude-sonnet-5-5,unknown-model';
  globalThis.fetch = assert.fail;
  const handler = await loadHandler();
  const response = await handler(new Request('https://promptlab.tools/api/proxy', { headers: { Origin: 'https://promptlab.tools' } }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual((await response.json()).models, [{ id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', input: 2, output: 10 }]);
  const sameOrigin = await handler(new Request('https://promptlab.tools/api/proxy'));
  assert.equal(sameOrigin.status, 200);
  assert.equal((await sameOrigin.json()).models.length, 1);
  const foreign = await handler(new Request('https://promptlab.tools/api/proxy', { headers: { Origin: 'https://evil.example' } }));
  assert.equal(foreign.status, 403);
});

test('each selectable priced model reaches upstream unchanged', async () => {
  const { HOSTED_MODELS } = await import('../prompt-lab-extension/src/lib/hostedModels.js');
  for (const { id } of HOSTED_MODELS) {
    resetEnv();
    process.env.HOSTED_PROXY_ENABLED = 'true';
    process.env.HOSTED_SHARED_KEY_ENABLED = 'true';
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const sent = [];
    globalThis.fetch = async (_url, init) => { sent.push(JSON.parse(init.body)); return new Response('{}', { headers: { 'Content-Type': 'application/json' } }); };
    const handler = await loadHandler();
    const response = await handler(makeRequest({ body: { model: id, max_tokens: 64, messages: [{ role: 'user', content: 'hello' }] } }));
    assert.equal(response.status, 200, id);
    // HOSTED_MAX_TOKENS is unset here, so the shared-key cap is 8,192 and Fable runs as asked.
    const upstreamModel = id;
    assert.equal(sent[0].model, upstreamModel);
    assert.equal(response.headers.get('X-Hosted-Model'), upstreamModel);
    await response.text();
  }
});


test('every selectable model is refused before upstream when the cycle budget cannot cover it', async () => {
  const { HOSTED_MODELS } = await import('../prompt-lab-extension/src/lib/hostedModels.js');
  for (const { id } of HOSTED_MODELS) {
    resetEnv();
    process.env.HOSTED_PROXY_ENABLED = 'true';
    process.env.HOSTED_SHARED_KEY_ENABLED = 'true';
    process.env.ANTHROPIC_API_KEY = 'test-key';
    process.env.HOSTED_CYCLE_BUDGET_USD = '0.000001';
    globalThis.fetch = assert.fail;
    const handler = await loadHandler();
    const response = await handler(makeRequest({ body: { model: id, max_tokens: 64, messages: [{ role: 'user', content: 'hello' }] } }));
    assert.equal(response.status, 429, id);
    assert.equal((await response.json()).code, 'hosted_budget_limit');
  }
});

function extraEnv(provider) {
  resetEnv();
  process.env.HOSTED_PROXY_ENABLED = 'true';
  process.env.HOSTED_SHARED_KEY_ENABLED = 'true';
  process.env.ANTHROPIC_API_KEY = 'anthropic-server-key';
  process.env.HOSTED_DEMO_DAILY_LIMIT = '10';
  process.env.HOSTED_BURST_LIMIT = '30';
  if (provider === 'openai' || provider === 'all') process.env.OPENAI_API_KEY = 'openai-server-key';
  if (provider === 'gemini' || provider === 'all') process.env.GEMINI_API_KEY = 'gemini-server-key';
  if (provider === 'openrouter' || provider === 'all') process.env.OPENROUTER_API_KEY = 'openrouter-server-key';
}

test('hosted capabilities list live providers and never include key values', async () => {
  extraEnv('openai');
  delete process.env.GEMINI_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  globalThis.fetch = assert.fail;
  const handler = await loadHandler();
  const response = await handler(new Request('https://promptlab.tools/api/proxy'));
  assert.equal(response.status, 200);
  const body = await response.json();
  const text = JSON.stringify(body);
  assert.equal(text.includes('openai-server-key'), false);
  assert.equal(text.includes('anthropic-server-key'), false);
  assert.equal(text.includes('OPENAI_API_KEY'), false);
  const byId = Object.fromEntries(body.providers.map(provider => [provider.id, provider]));
  assert.equal(byId.anthropic.live, true);
  assert.equal(byId.anthropic.default, true);
  assert.equal(byId.anthropic.defaultModel, 'claude-fable-5-2');
  assert.equal(byId.openai.live, true);
  assert.equal(byId.openai.defaultModel, 'gpt-6.2-astra');
  assert.deepEqual(byId.openai.models.map(model => model.id), ['gpt-6.2-astra', 'gpt-4o-mini', 'gpt-4o']);
  assert.equal(byId.gemini.live, false);
  assert.equal(byId.gemini.requiresKey, true);
  assert.equal(byId.gemini.models[0].id, 'gemini-4-carbon');
  assert.equal(byId.openrouter.live, false);
  assert.equal(byId.openrouter.requiresKey, true);
  assert.equal(byId.openrouter.models[0].id, 'anthropic/claude-fable-5.2');
  assert.deepEqual(body.models.map(model => model.id), body.providers.find(provider => provider.id === 'anthropic').models.map(model => model.id));
});

test('an unset extra provider is refused before any upstream call', async () => {
  extraEnv('anthropic');
  delete process.env.OPENAI_API_KEY;
  globalThis.fetch = assert.fail;
  const handler = await loadHandler();
  const response = await handler(makeRequest({
    targetUrl: 'https://api.openai.com/v1/chat/completions',
    headers: { authorization: 'Bearer __plb_hosted_shared_key__' },
    body: { model: 'gpt-4o-mini', messages: [{ role: 'user', content: 'hello' }] },
  }));
  assert.equal(response.status, 403);
  assert.match(await response.text(), /Hosted OpenAI is not configured/i);
});

test('shared-key OpenAI, Gemini and OpenRouter requests are shaped and keep the hosted limits', async () => {
  extraEnv('all');
  process.env.HOSTED_MAX_TOKENS = '1024';
  process.env.HOSTED_DEMO_DAILY_LIMIT = '1';
  const sent = [];
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({
      usage: { prompt_tokens: 3, completion_tokens: 4 },
      choices: [{ message: { content: 'ok' } }],
    }), { headers: { 'Content-Type': 'application/json' } });
  };
  const handler = await loadHandler();

  const openai = await handler(makeRequest({
    targetUrl: 'https://api.openai.com/v1/chat/completions?x=1',
    headers: { authorization: 'Bearer __plb_hosted_shared_key__' },
    body: {
      model: 'gpt-4o-mini',
      max_tokens: 8000,
      temperature: 0.2,
      messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }],
      tools: [{ type: 'function' }],
    },
  }));
  assert.equal(openai.status, 403, 'query strings stay off the OpenAI endpoint');

  const shaped = await handler(makeRequest({
    targetUrl: 'https://api.openai.com/v1/chat/completions',
    headers: { authorization: 'Bearer __plb_hosted_shared_key__' },
    body: {
      model: 'gpt-4o-mini',
      max_tokens: 8000,
      temperature: 0.2,
      stream: true,
      stream_options: { include_usage: true },
      messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }],
      tools: [{ type: 'function' }],
    },
  }));
  assert.equal(shaped.status, 200);
  assert.equal(shaped.headers.get('X-Hosted-Provider'), 'openai');
  assert.equal(shaped.headers.get('X-Hosted-Model'), 'gpt-4o-mini');
  assert.equal(sent[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(sent[0].headers.authorization, 'Bearer openai-server-key');
  assert.equal(sent[0].body.model, 'gpt-4o-mini');
  assert.equal(sent[0].body.max_tokens, 1024);
  assert.equal(sent[0].body.temperature, 0.2);
  assert.deepEqual(sent[0].body.messages, [{ role: 'user', content: 'hello' }]);
  assert.deepEqual(sent[0].body.stream_options, { include_usage: true });
  assert.equal(Object.hasOwn(sent[0].body, 'tools'), false);
  assert.equal(JSON.stringify(sent[0]).includes('openai-server-key'), true);
  assert.equal((await shaped.text()).includes('openai-server-key'), false);

  const gemini = await handler(makeRequest({
    clientIp: '203.0.113.11',
    targetUrl: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=__plb_hosted_shared_key__',
    body: {
      contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
      systemInstruction: { parts: [{ text: 'Be brief' }] },
      generationConfig: { maxOutputTokens: 9000, temperature: 0.1, thinkingConfig: { thinkingBudget: 5000 } },
      tools: [{ googleSearch: {} }],
    },
  }));
  assert.equal(gemini.status, 200);
  assert.equal(gemini.headers.get('X-Hosted-Provider'), 'gemini');
  assert.equal(sent[1].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
  assert.equal(sent[1].headers['x-goog-api-key'], 'gemini-server-key');
  assert.equal(sent[1].url.includes('gemini-server-key'), false);
  assert.equal(sent[1].url.includes('key='), false);
  assert.equal(sent[1].body.generationConfig.maxOutputTokens, 1024);
  assert.equal(sent[1].body.generationConfig.thinkingConfig.thinkingBudget, 1024);
  assert.deepEqual(sent[1].body.contents, [{ role: 'user', parts: [{ text: 'hello' }] }]);
  assert.equal(Object.hasOwn(sent[1].body, 'tools'), false);

  const openrouter = await handler(makeRequest({
    clientIp: '203.0.113.12',
    targetUrl: 'https://openrouter.ai/api/v1/chat/completions',
    headers: {
      authorization: 'Bearer __plb_hosted_shared_key__',
      'HTTP-Referer': 'https://promptlab.tools',
      'X-Title': 'Prompt Lab',
    },
    body: {
      model: 'openai/gpt-4o-mini',
      max_tokens: 50,
      messages: [{ role: 'user', content: 'hello' }],
    },
  }));
  assert.equal(openrouter.status, 200);
  assert.equal(sent[2].headers.authorization, 'Bearer openrouter-server-key');
  assert.equal(sent[2].headers['http-referer'], 'https://promptlab.tools');
  assert.equal(sent[2].headers['x-title'], 'Prompt Lab');
  assert.equal(sent[2].body.model, 'openai/gpt-4o-mini');
  assert.equal(sent[2].body.max_tokens, 50);

  const overQuota = await handler(makeRequest({
    clientIp: '203.0.113.12',
    targetUrl: 'https://openrouter.ai/api/v1/chat/completions',
    headers: { authorization: 'Bearer __plb_hosted_shared_key__' },
    body: { model: 'openai/gpt-4o-mini', messages: [{ role: 'user', content: 'again' }] },
  }));
  assert.equal(overQuota.status, 429);
  assert.equal((await overQuota.json()).code, 'hosted_demo_limit');
  assert.equal(sent.length, 3);

  const anthropic = await handler(makeRequest({
    clientIp: '203.0.113.13',
    headers: { 'x-api-key': '__plb_hosted_shared_key__', 'anthropic-version': '2023-06-01' },
    body: { model: 'claude-sonnet-4-6', max_tokens: 8000, messages: [{ role: 'user', content: 'hello' }] },
  }));
  assert.equal(anthropic.status, 200);
  assert.equal(anthropic.headers.get('X-Hosted-Provider'), 'anthropic');
  assert.equal(sent[3].url, 'https://api.anthropic.com/v1/messages');
  assert.equal(sent[3].headers['x-api-key'], 'anthropic-server-key');
  assert.equal(sent[3].headers.authorization, undefined);
  assert.equal(sent[3].body.model, 'claude-sonnet-4-6');
  assert.equal(sent[3].body.max_tokens, 1024);
});

test('a caller OpenAI key is forwarded and an unpriced model never calls upstream', async () => {
  extraEnv('openai');
  const sent = [];
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    return new Response('{}', { headers: { 'Content-Type': 'application/json' } });
  };
  const handler = await loadHandler();
  const ownKey = await handler(makeRequest({
    targetUrl: 'https://api.openai.com/v1/chat/completions',
    headers: { authorization: 'Bearer user-openai-key' },
    body: { model: 'gpt-4o-mini', max_tokens: 20, messages: [{ role: 'user', content: 'hello' }] },
  }));
  assert.equal(ownKey.status, 200);
  assert.equal(sent[0].headers.authorization, 'Bearer user-openai-key');
  assert.equal(sent[0].headers.authorization.includes('openai-server-key'), false);
  const refused = await handler(makeRequest({
    targetUrl: 'https://api.openai.com/v1/chat/completions',
    headers: { authorization: 'Bearer __plb_hosted_shared_key__' },
    body: { model: 'gpt-4.1', messages: [{ role: 'user', content: 'hello' }] },
  }));
  assert.equal(refused.status, 400);
  assert.match(await refused.text(), /not available for hosted use/i);
  assert.equal(sent.length, 1);
});

test('shared-key OpenAI draws on the same cycle budget and does not call upstream when it cannot pay', async () => {
  extraEnv('openai');
  process.env.NODE_ENV = 'test';
  process.env.HOSTED_CYCLE_BUDGET_USD = '0.000001';
  globalThis.fetch = assert.fail;
  const handler = await loadHandler();
  const response = await handler(makeRequest({
    targetUrl: 'https://api.openai.com/v1/chat/completions',
    headers: { authorization: 'Bearer __plb_hosted_shared_key__' },
    body: { model: 'gpt-4o-mini', max_tokens: 64, messages: [{ role: 'user', content: 'hello' }] },
  }));
  assert.equal(response.status, 429);
  assert.equal((await response.json()).code, 'hosted_budget_limit');
});

test('a filtered allow-list advertises a default that is still allowed', async () => {
  extraEnv('openai');
  process.env.HOSTED_ALLOWED_OPENAI_MODELS = 'gpt-4o';
  globalThis.fetch = assert.fail;
  const handler = await loadHandler();
  const body = await (await handler(new Request('https://promptlab.tools/api/proxy'))).json();
  const openai = body.providers.find(provider => provider.id === 'openai');
  assert.deepEqual(openai.models.map(model => model.id), ['gpt-4o']);
  assert.equal(openai.defaultModel, 'gpt-4o');
});

test('gemini flash budget uses the standard text rate and counts thinking tokens', async () => {
  const { pricingFor, reservationMicros } = await import('../api/_lib/hostedBudget.js');
  const { reportedUsage, shapeExtraBody } = await import('../api/_lib/hostedRelay.js');
  const rates = pricingFor('gemini-2.5-flash');
  assert.equal(rates.input, 0.3);
  assert.equal(rates.output, 2.5);
  const shaped = shapeExtraBody(JSON.stringify({
    contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
    generationConfig: { maxOutputTokens: 1024, thinkingConfig: { thinkingBudget: 1024 } },
  }), { provider: 'gemini', model: 'gemini-2.5-flash' }, {
    allowedModels: ['gemini-2.5-flash'],
    sharedKey: true,
    maxInputChars: 50_000,
    env: {},
  });
  assert.equal(JSON.parse(shaped.body).generationConfig.maxOutputTokens, 1024);
  assert.equal(shaped.maxTokens, 1024);
  assert.equal(shaped.reserveTokens, 2048);
  const withThinking = reservationMicros(rates, { bodyBytes: shaped.bodyBytes, maxTokens: shaped.reserveTokens });
  const visibleOnly = reservationMicros(rates, { bodyBytes: shaped.bodyBytes, maxTokens: shaped.maxTokens });
  assert.ok(withThinking > visibleOnly);
  assert.deepEqual(reportedUsage('gemini', {
    usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 4, thoughtsTokenCount: 5 },
  }), { input_tokens: 3, output_tokens: 9 });
});

test('flagship OpenAI supports a personal key without a server key and uses the completion token field', async () => {
  extraEnv('anthropic');
  delete process.env.OPENAI_API_KEY;
  const sent = [];
  globalThis.fetch = async (url, init) => {
    sent.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return Response.json({});
  };
  const handler = await loadHandler();
  const response = await handler(makeRequest({
    targetUrl: 'https://api.openai.com/v1/chat/completions',
    headers: { authorization: 'Bearer caller-key' },
    body: {
      model: 'gpt-6.2-astra', max_completion_tokens: 2000, temperature: 0.4,
      messages: [{ role: 'user', content: 'hello' }],
    },
  }));
  assert.equal(response.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].headers.authorization, 'Bearer caller-key');
  assert.equal(sent[0].body.max_completion_tokens, 2000);
  assert.equal(Object.hasOwn(sent[0].body, 'max_tokens'), false);
  assert.equal(Object.hasOwn(sent[0].body, 'temperature'), false);
});

test('shared-key Fable requests ask for low effort so thinking leaves room for text under the hosted cap', async () => {
  budgetEnv();
  process.env.HOSTED_MAX_TOKENS = '2048';
  const sent = [];
  globalThis.fetch = async (_url, init) => { sent.push(JSON.parse(init.body)); return sseResponse(); };
  const handler = await loadHandler();

  const fable = await handler(shared({ body: {
    model: 'claude-fable-5-2', max_tokens: 8192, stream: true,
    messages: [{ role: 'user', content: 'rewrite this prompt' }],
    output_config: { effort: 'max' },
  } }));
  assert.equal(fable.status, 200);
  await fable.text();
  // Shared-key Fable requests now run on Sonnet 5.5, which fits the cap without forced effort.
  assert.equal(sent[0].model, 'claude-sonnet-5-5');
  assert.equal(sent[0].max_tokens, 2048);
  assert.equal(Object.hasOwn(sent[0], 'output_config'), false);

  const sonnet = await handler(shared({ body: {
    model: 'claude-sonnet-4-6', max_tokens: 8192, stream: true,
    messages: [{ role: 'user', content: 'rewrite this prompt' }],
  } }));
  assert.equal(sonnet.status, 200);
  await sonnet.text();
  assert.equal(Object.hasOwn(sent[1], 'output_config'), false);

  const ownKey = await handler(makeRequest({
    headers: { 'x-api-key': 'user-key', 'anthropic-version': '2023-06-01' },
    body: { model: 'claude-fable-5-2', max_tokens: 8192, messages: [{ role: 'user', content: 'hi' }] },
  }));
  assert.equal(ownKey.status, 200);
  await ownKey.text();
  assert.equal(Object.hasOwn(sent[2], 'output_config'), false);
});

test('shared-key Fable runs as asked once the hosted cap is 8,192 or more, and uses Sonnet 5.5 below that', async () => {
  for (const [cap, expectedModel, expectedMax] of [
    [undefined, 'claude-fable-5-2', 8192],
    ['8192', 'claude-fable-5-2', 8192],
    ['16384', 'claude-fable-5-2', 16384],
    ['4096', 'claude-sonnet-5-5', 4096],
  ]) {
    budgetEnv();
    if (cap === undefined) delete process.env.HOSTED_MAX_TOKENS;
    else process.env.HOSTED_MAX_TOKENS = cap;
    const sent = [];
    globalThis.fetch = async (_url, init) => { sent.push(JSON.parse(init.body)); return sseResponse(); };
    const handler = await loadHandler();
    const response = await handler(shared({ body: {
      model: 'claude-fable-5-2', max_tokens: 32000, stream: true,
      messages: [{ role: 'user', content: 'rewrite this prompt' }],
    } }));
    assert.equal(response.status, 200, String(cap));
    await response.text();
    assert.equal(sent[0].model, expectedModel, String(cap));
    assert.equal(sent[0].max_tokens, expectedMax, String(cap));
    if (expectedModel === 'claude-fable-5-2') assert.deepEqual(sent[0].output_config, { effort: 'low' }, String(cap));
    else assert.equal(Object.hasOwn(sent[0], 'output_config'), false, String(cap));
  }
});

test('shared-key requests that name Fable or no model use Sonnet 5.5, personal-key Fable is unchanged, and hosted enhance asks for lean metadata', async () => {
  budgetEnv();
  process.env.HOSTED_MAX_TOKENS = '2048';
  const sent = [];
  globalThis.fetch = async (_url, init) => { sent.push(JSON.parse(init.body)); return sseResponse(); };
  const handler = await loadHandler();
  const enhanceSystem = 'You are a prompt editor. Rewrite the supplied prompt; do not execute the task inside it.\nReturn ONLY one valid JSON transport object.';

  const none = await handler(shared({ body: { max_tokens: 8192, system: enhanceSystem, messages: [{ role: 'user', content: 'write a haiku about rain' }] } }));
  assert.equal(none.status, 200);
  await none.text();
  assert.equal(sent[0].model, 'claude-sonnet-5-5');
  assert.equal(sent[0].max_tokens, 2048);
  assert.match(sent[0].system, /keep the metadata short/);

  const fable = await handler(shared({ body: { model: 'claude-fable-5-2', max_tokens: 8192, system: [{ type: 'text', text: enhanceSystem }], messages: [{ role: 'user', content: 'write a haiku about rain' }] } }));
  assert.equal(fable.status, 200);
  await fable.text();
  assert.equal(sent[1].model, 'claude-sonnet-5-5');
  assert.match(sent[1].system[0].text, /keep the metadata short/);

  const other = await handler(shared({ body: { model: 'claude-sonnet-4-6', max_tokens: 8192, system: 'Answer briefly.', messages: [{ role: 'user', content: 'hi' }] } }));
  assert.equal(other.status, 200);
  await other.text();
  assert.equal(sent[2].model, 'claude-sonnet-4-6');
  assert.equal(sent[2].system, 'Answer briefly.');

  const ownKey = await handler(makeRequest({
    headers: { 'x-api-key': 'user-key', 'anthropic-version': '2023-06-01' },
    body: { model: 'claude-fable-5-2', max_tokens: 8192, system: enhanceSystem, messages: [{ role: 'user', content: 'hi' }] },
  }));
  assert.equal(ownKey.status, 200);
  await ownKey.text();
  assert.equal(sent[3].model, 'claude-fable-5-2');
  assert.equal(sent[3].system, enhanceSystem);
});
