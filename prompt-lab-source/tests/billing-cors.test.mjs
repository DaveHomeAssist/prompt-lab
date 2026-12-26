import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const sourceDir = path.resolve(testDir, '..');
const licenseUrl = pathToFileURL(path.join(sourceDir, 'api', 'billing', 'license.js')).href;

async function loadHandler() {
  const mod = await import(`${licenseUrl}?t=${Date.now()}-${Math.random()}`);
  return mod.default;
}

test('billing preflight allows Authorization for trusted web origin', async () => {
  const handler = await loadHandler();
  const response = await handler(new Request('https://promptlab.tools/api/billing/license', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://promptlab.tools',
      'Access-Control-Request-Headers': 'Authorization, Content-Type',
    },
  }));

  assert.equal(response.status, 204);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://promptlab.tools');
  assert.match(response.headers.get('Access-Control-Allow-Headers') || '', /Authorization/);
  assert.equal(response.headers.get('Vary'), 'Origin');
});

test('billing preflight rejects unlisted origins', async () => {
  const handler = await loadHandler();
  const response = await handler(new Request('https://promptlab.tools/api/billing/license', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://evil.example',
      'Access-Control-Request-Headers': 'Authorization, Content-Type',
    },
  }));

  assert.equal(response.status, 403);
});

test('billing rejections never send Access-Control-Allow-Origin, including for Origin: null (security pass 2026-11-01)', async () => {
  const handler = await loadHandler();
  for (const origin of ['https://evil.example', 'null']) {
    for (const method of ['OPTIONS', 'GET']) {
      const response = await handler(new Request('https://promptlab.tools/api/billing/license', {
        method,
        headers: { Origin: origin, 'Access-Control-Request-Headers': 'Authorization' },
      }));
      assert.equal(response.status, 403, `${method} ${origin}`);
      assert.equal(response.headers.get('Access-Control-Allow-Origin'), null, `${method} ${origin} ACAO`);
      assert.equal(response.headers.get('Access-Control-Allow-Headers'), null, `${method} ${origin} ACAH`);
      assert.equal(response.headers.get('Vary'), 'Origin');
    }
  }
});

test('billing accepts and refuses the same origins as before it used the shared helper (Q-017)', async () => {
  const { corsRejectionResponse, jsonResponse, optionsResponse } = await import('../api/_lib/stripeBilling.js');
  const extension = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
  const names = ['NODE_ENV', 'PROMPTLAB_WEB_ORIGIN', 'VITE_PROMPTLAB_WEB_ORIGIN', 'PROMPTLAB_PROXY_ALLOWED_ORIGINS'];
  const saved = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  const site = 'https://promptlab.tools';
  // [environment, origin, accepted, Access-Control-Allow-Origin on an answer]
  const cases = [
    ['production', null, true, site],
    ['production', site, true, site],
    ['production', 'https://listed.example', true, 'https://listed.example'],
    ['production', extension, true, extension],
    ['production', `${extension}.evil`, false],
    ['production', 'chrome-extension://evil', false],
    ['production', 'https://mobile.promptlab.tools', false],
    ['production', 'https://promptlab.tools.evil.example', false],
    ['production', 'http://promptlab.tools', false],
    ['production', 'http://localhost:5173', false],
    ['production', 'tauri://localhost', false],
    ['production', 'null', false],
    ['test', 'http://localhost:5173', true, 'http://localhost:5173'],
    ['test', 'http://127.0.0.1:4177', true, 'http://127.0.0.1:4177'],
    ['test', 'http://localhost.evil.example', false],
  ];
  try {
    for (const name of names) delete process.env[name];
    process.env.PROMPTLAB_PROXY_ALLOWED_ORIGINS = 'https://listed.example';
    for (const [environment, origin, accepted, allowOrigin] of cases) {
      process.env.NODE_ENV = environment;
      const label = `${environment} ${origin}`;
      const request = new Request('https://promptlab.tools/api/billing/license', { headers: origin ? { Origin: origin } : {} });
      const rejection = corsRejectionResponse(request);
      assert.equal(rejection === null, accepted, label);
      assert.equal(optionsResponse(request).status, accepted ? 204 : 403, label);
      if (!accepted) {
        assert.equal(rejection.headers.get('Access-Control-Allow-Origin'), null, label);
        continue;
      }
      const { headers } = jsonResponse({}, 200, { 'X-Extra': '1' }, request);
      assert.equal(headers.get('Access-Control-Allow-Origin'), allowOrigin, label);
      assert.equal(headers.get('Access-Control-Allow-Methods'), 'GET, POST, OPTIONS');
      assert.equal(headers.get('Access-Control-Allow-Headers'), 'Authorization, Content-Type, Stripe-Signature');
      assert.equal(headers.get('Vary'), 'Origin');
      assert.equal(headers.get('X-Extra'), '1');
    }
    // Stripe's webhook has no browser origin, and a custom site origin is honored.
    process.env.PROMPTLAB_WEB_ORIGIN = 'https://site.example';
    assert.equal(jsonResponse({}).headers.get('Access-Control-Allow-Origin'), 'https://site.example');
  } finally {
    for (const name of names) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  }
});
