import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { generateKeyPairSync } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import jwt from 'jsonwebtoken';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const sourceDir = path.resolve(testDir, '..');

function billingModuleUrl(fileName) {
  return pathToFileURL(path.join(sourceDir, 'api', 'billing', fileName)).href;
}

const licenseUrl = billingModuleUrl('license.js');
const portalUrl = billingModuleUrl('portal.js');
const ownerEntitlementsUrl = pathToFileURL(path.join(sourceDir, 'api', '_lib', 'ownerEntitlements.js')).href;
const ORIGINAL_FETCH = globalThis.fetch;
const ENV_KEYS = [
  'NODE_ENV',
  'BILLING_ENABLED',
  'CLERK_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'CLERK_JWKS_URL',
  'CLERK_JWT_ISSUER',
  'CLERK_JWT_AUDIENCE',
  'CLERK_JWT_KEY',
  'PROMPTLAB_PRO_OWNER_CLERK_USER_IDS',
  'PROMPTLAB_OWNER_CLERK_USER_IDS',
  'STRIPE_SECRET_KEY',
  'STRIPE_MONTHLY_PRICE_ID',
  'STRIPE_YEARLY_PRICE_ID',
  'STRIPE_PORTAL_RETURN_URL',
];
const ORIGINAL_ENV = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

function resetEnv() {
  for (const key of ENV_KEYS) {
    if (typeof ORIGINAL_ENV[key] === 'undefined') {
      delete process.env[key];
    } else {
      process.env[key] = ORIGINAL_ENV[key];
    }
  }
}

function isJwksHarnessRequest(url) {
  return String(url || '') === process.env.CLERK_JWKS_URL;
}

async function loadHandler(moduleUrl) {
  const mod = await import(`${moduleUrl}?t=${Date.now()}-${Math.random()}`);
  return mod.default;
}

function callNodeHandler(handler, { method = 'GET', url = '/api/billing/license', headers = {}, body = '' } = {}) {
  return new Promise((resolve, reject) => {
    const req = Readable.from(body ? [body] : []);
    req.method = method;
    req.url = url;
    req.headers = {
      host: 'promptlab.tools',
      ...headers,
    };

    const res = {
      statusCode: 200,
      headers: {},
      setHeader(key, value) {
        this.headers[key.toLowerCase()] = value;
      },
      end(payload = '') {
        resolve({
          status: this.statusCode,
          headers: this.headers,
          body: Buffer.isBuffer(payload) ? payload.toString('utf8') : String(payload),
        });
      },
    };

    Promise.resolve(handler(req, res)).catch(reject);
  });
}

async function createJwksHarness() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' });
  const kid = `test-key-${Date.now()}`;
  const issuer = 'https://clerk.promptlab.test';
  const server = http.createServer((request, response) => {
    if (request.url !== '/jwks') {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({
      keys: [{ ...jwk, kid, alg: 'RS256', use: 'sig' }],
    }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  process.env.CLERK_JWKS_URL = `http://127.0.0.1:${port}/jwks`;
  process.env.CLERK_JWT_ISSUER = issuer;

  function tokenFor({ userId = 'user_a', email = 'user-a@example.com', expiresIn = '5m', claims = {} } = {}) {
    const payload = {
      sub: userId,
      iss: issuer,
      azp: 'https://promptlab.tools',
      email_verified: true,
      ...claims,
    };
    if (email) {
      payload.email = email;
      payload.email_address = email;
    }
    return jwt.sign(payload, privateKey, {
      algorithm: 'RS256',
      keyid: kid,
      expiresIn,
    });
  }

  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }),
    tokenFor,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function installStripeFetchMock(calls = [], { searchLag = false, fallbackUserId = 'user_a', conflictingBinding = false } = {}) {
  globalThis.fetch = async (url, init = {}) => {
    const urlText = String(url);
    if (isJwksHarnessRequest(urlText)) return ORIGINAL_FETCH(url, init);
    calls.push({ url: urlText, init });

    if (urlText.includes('/customers/search')) {
      if (searchLag) return new Response(JSON.stringify({ data: [] }), { status: 200 });
      const decoded = decodeURIComponent(urlText);
      if (decoded.includes('user_a') || decoded.includes('user-a@example.com')) {
        return new Response(JSON.stringify({
          data: [{
            id: 'cus_a',
            email: 'user-a@example.com',
            name: 'User A',
            metadata: { clerkUserId: 'user_a', ...(conflictingBinding ? { clerk_user_id: 'user_b' } : {}) },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (urlText.includes('/customers?')) {
      if (urlText.includes('user-a%40example.com')) {
        return new Response(JSON.stringify({
          data: [{
            id: 'cus_a',
            email: 'user-a@example.com',
            name: 'User A',
            metadata: { clerkUserId: fallbackUserId, ...(conflictingBinding ? { clerk_user_id: 'user_b' } : {}) },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (urlText.includes('user-b%40example.com')) {
        return new Response(JSON.stringify({
          data: [{
            id: 'cus_b',
            email: 'user-b@example.com',
            name: 'User B',
            metadata: { clerkUserId: 'user_b' },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
    }

    if (urlText.includes('/customers/cus_a')) {
      return new Response(JSON.stringify({
        id: 'cus_a',
        email: 'user-a@example.com',
        name: 'User A',
        metadata: { clerkUserId: 'user_a', ...(conflictingBinding ? { clerk_user_id: 'user_b' } : {}) },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (urlText.includes('/customers/cus_b')) {
      return new Response(JSON.stringify({
        id: 'cus_b',
        email: 'user-b@example.com',
        name: 'User B',
        metadata: { clerkUserId: 'user_b' },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (urlText.includes('/subscriptions?customer=cus_a')) {
      return new Response(JSON.stringify({
        data: [{
          id: 'sub_a',
          status: 'active',
          items: { data: [{ price: { id: 'price_monthly' } }] },
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (urlText.includes('/subscriptions?customer=cus_b')) {
      return new Response(JSON.stringify({
        data: [{
          id: 'sub_b',
          status: 'active',
          items: { data: [{ price: { id: 'price_monthly' } }] },
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    if (urlText.includes('/billing_portal/sessions')) {
      return new Response(JSON.stringify({
        url: 'https://billing.stripe.com/session/test_a',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    throw new Error(`Unexpected Stripe request: ${urlText}`);
  };
}

function installNoExternalFetchMock(message) {
  globalThis.fetch = async (url, init = {}) => {
    const urlText = String(url);
    if (isJwksHarnessRequest(urlText)) return ORIGINAL_FETCH(url, init);
    throw new Error(message);
  };
}

test.beforeEach(() => {
  process.env.STRIPE_SECRET_KEY = 'sk_test_123';
  process.env.STRIPE_MONTHLY_PRICE_ID = 'price_monthly';
  process.env.STRIPE_YEARLY_PRICE_ID = 'price_yearly';
  process.env.STRIPE_PORTAL_RETURN_URL = 'https://promptlab.tools/app/';
});

test.afterEach(() => {
  resetEnv();
  globalThis.fetch = ORIGINAL_FETCH;
});

test('billing license rejects missing Clerk authorization', async () => {
  const handler = await loadHandler(licenseUrl);
  const response = await handler(new Request('https://promptlab.tools/api/billing/license', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'validate' }),
  }));

  assert.equal(response.status, 401);
});

test('license exposes checkout readiness while retaining entitlement and portal access', async () => {
  const jwks = await createJwksHarness();
  installStripeFetchMock();
  process.env.NODE_ENV = 'production';
  process.env.BILLING_ENABLED = 'true';
  process.env.CLERK_SECRET_KEY = 'sk_test_clerk';
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  try {
    const license = await loadHandler(licenseUrl);
    const portal = await loadHandler(portalUrl);
    const headers = { Authorization: `Bearer ${jwks.tokenFor()}`, 'Content-Type': 'application/json' };
    for (const missing of ['STRIPE_WEBHOOK_SECRET', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', null]) {
      process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
      process.env.KV_REST_API_URL = 'https://redis.example.test';
      process.env.KV_REST_API_TOKEN = 'test_token';
      if (missing) delete process.env[missing];
      const response = await license(new Request('https://promptlab.tools/api/billing/license', {
        method: 'POST', headers, body: JSON.stringify({ action: 'validate' }),
      }));
      assert.equal(response.status, 200);
      const payload = await response.json();
      assert.equal(payload.checkoutDisabled, Boolean(missing), missing || 'fully configured');
      assert.equal(payload.plan, 'pro');
      assert.notEqual(payload.billingDisabled, true);
      const management = await portal(new Request('https://promptlab.tools/api/billing/portal', {
        method: 'POST', headers, body: '{}',
      }));
      assert.equal(management.status, 200);
      assert.equal(new URL((await management.json()).url).origin, 'https://billing.stripe.com');
    }
  } finally {
    await jwks.close();
  }
});

test('billing license node handler ends OPTIONS preflight response', async () => {
  const handler = await loadHandler(licenseUrl);
  const response = await callNodeHandler(handler, {
    method: 'OPTIONS',
    headers: {
      origin: 'https://promptlab.tools',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'Authorization, Content-Type',
    },
  });

  assert.equal(response.status, 204);
  assert.match(response.headers['access-control-allow-headers'] || '', /Authorization/);
  assert.equal(response.body, '');
});

test('billing license rejects expired Clerk authorization', async () => {
  const jwks = await createJwksHarness();
  try {
    const handler = await loadHandler(licenseUrl);
    const response = await handler(new Request('https://promptlab.tools/api/billing/license', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${jwks.tokenFor({ expiresIn: '-1s' })}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action: 'validate' }),
    }));

    assert.equal(response.status, 401);
  } finally {
    await jwks.close();
  }
});

test('billing license uses the verified Clerk identity instead of the posted email', async () => {
  const jwks = await createJwksHarness();
  const calls = [];
  installStripeFetchMock(calls);

  try {
    const handler = await loadHandler(licenseUrl);
    const response = await handler(new Request('https://promptlab.tools/api/billing/license', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${jwks.tokenFor({ userId: 'user_a', email: 'user-a@example.com' })}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'activate',
        customerEmail: 'user-b@example.com',
        customerId: 'cus_b',
      }),
    }));

    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.customerId, 'cus_a');
    assert.equal(payload.customerEmail, 'user-a@example.com');
    assert.equal(payload.subscriptionId, 'sub_a');
    assert.equal(calls.some((call) => call.url.includes('user-b%40example.com') || call.url.includes('cus_b')), false);
  } finally {
    await jwks.close();
  }
});

test('owner entitlement ignores email, username, and unsafe metadata grants', async () => {
  const { lookupOwnerEntitlement } = await import(`${ownerEntitlementsUrl}?t=${Date.now()}-${Math.random()}`);
  const mutableGrantEnv = {
    PROMPTLAB_OWNER_EMAILS: 'owner@example.com',
    PROMPTLAB_PRO_OWNER_EMAILS: 'owner@example.com',
    PROMPTLAB_OWNER_USERNAMES: 'test-owner',
    PROMPTLAB_PRO_OWNER_USERNAMES: 'test-owner',
  };

  assert.equal(lookupOwnerEntitlement({
    clerkUserId: 'user_unlisted',
    clerkEmail: 'owner@example.com',
    clerkClaims: {
      username: 'test-owner',
      unsafe_metadata: { username: 'test-owner' },
    },
  }, mutableGrantEnv), null);
});

test('billing license grants owner Pro by verified Clerk user id before Stripe lookup', async () => {
  const jwks = await createJwksHarness();
  process.env.PROMPTLAB_OWNER_CLERK_USER_IDS = 'user_owner';
  installNoExternalFetchMock('Stripe should not be queried for owner user entitlement.');

  try {
    const handler = await loadHandler(licenseUrl);
    const response = await handler(new Request('https://promptlab.tools/api/billing/license', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${jwks.tokenFor({ userId: 'user_owner', email: 'private@example.com' })}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action: 'activate' }),
    }));

    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.plan, 'pro');
    assert.equal(payload.billingPeriod, 'owner');
    assert.equal(payload.customerEmail, 'private@example.com');
    assert.equal(payload.owner, true);
  } finally {
    await jwks.close();
  }
});

test('billing license grants owner Pro by Clerk user id when the token has no email claim', async () => {
  const jwks = await createJwksHarness();
  process.env.PROMPTLAB_PRO_OWNER_CLERK_USER_IDS = 'user_owner';
  installNoExternalFetchMock('External services should not be queried for owner user id entitlement.');

  try {
    const handler = await loadHandler(licenseUrl);
    const response = await handler(new Request('https://promptlab.tools/api/billing/license', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${jwks.tokenFor({ userId: 'user_owner', email: '' })}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action: 'activate' }),
    }));

    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.plan, 'pro');
    assert.equal(payload.billingPeriod, 'owner');
    assert.equal(payload.clerkUserId, 'user_owner');
    assert.equal(payload.customerEmail, '');
    assert.equal(payload.owner, true);
  } finally {
    await jwks.close();
  }
});

for (const searchLag of [false, true]) {
  test(`billing portal uses the verified Clerk customer instead of a posted customer id (search lag: ${searchLag})`, async () => {
    const jwks = await createJwksHarness();
    const calls = [];
    installStripeFetchMock(calls, { searchLag });

    try {
      const handler = await loadHandler(portalUrl);
      const response = await handler(new Request('https://promptlab.tools/api/billing/portal', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${jwks.tokenFor({ userId: 'user_a', email: 'user-a@example.com' })}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          customerId: 'cus_b',
          customerEmail: 'user-b@example.com',
        }),
      }));

      assert.equal(response.status, 200);
      const payload = await response.json();
      assert.equal(payload.customerId, 'cus_a');
      assert.equal(payload.customerEmail, 'user-a@example.com');

      const portalCall = calls.find((call) => call.url.includes('/billing_portal/sessions'));
      assert.ok(portalCall);
      assert.equal(new URLSearchParams(portalCall.init.body).get('customer'), 'cus_a');
      assert.equal(calls.some((call) => call.url.includes('user-b%40example.com') || call.url.includes('cus_b')), false);
    } finally {
      await jwks.close();
    }
  });
}

test('portal search fallback rejects a customer bound to another Clerk user', async () => {
  const jwks = await createJwksHarness();
  const calls = [];
  installStripeFetchMock(calls, { searchLag: true, fallbackUserId: 'user_b' });
  try {
    const handler = await loadHandler(portalUrl);
    const response = await handler(new Request('https://promptlab.tools/api/billing/portal', {
      method: 'POST',
      headers: { Authorization: `Bearer ${jwks.tokenFor()}`, 'Content-Type': 'application/json' },
      body: '{}',
    }));
    assert.equal(response.status, 400);
    assert.equal(calls.some((call) => call.url.includes('/billing_portal/sessions')), false);
  } finally {
    await jwks.close();
  }
});

for (const [name, options] of [
  ['an unbound customer with the same verified email', { searchLag: true, fallbackUserId: '' }],
  ['another account in email fallback', { searchLag: true, fallbackUserId: 'user_b' }],
  ['conflicting metadata aliases', { conflictingBinding: true }],
]) {
  for (const endpoint of ['license', 'portal', 'checkout']) {
    test(`${endpoint} rejects ${name} without transferring ownership or granting access`, async () => {
      const jwks = await createJwksHarness();
      const calls = [];
      installStripeFetchMock(calls, options);
      const stripeFetch = globalThis.fetch;
      globalThis.fetch = (url, init) => (String(url).startsWith('https://redis.example.test/')
        ? Promise.resolve(Response.json({ result: 1 }))
        : stripeFetch(url, init));
      process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
      process.env.KV_REST_API_URL = 'https://redis.example.test';
      process.env.KV_REST_API_TOKEN = 'test-token';
      try {
        const handler = await loadHandler(billingModuleUrl(`${endpoint}.js`));
        const response = await handler(new Request(`https://promptlab.tools/api/billing/${endpoint}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwks.tokenFor()}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'validate', period: 'monthly' }),
        }));
        assert.equal(response.status, endpoint === 'checkout' ? 500 : 400);
        assert.equal(calls.some(({ url, init }) => init.method === 'POST'), false);
        assert.equal(calls.some(({ url }) => url.includes('/subscriptions?')), false);
        if (options.conflictingBinding) assert.equal(calls.some(({ url }) => url.includes('/customers?')), false);
      } finally {
        await jwks.close();
      }
    });
  }
}

test('billing rejects a token with no authorized party', async () => {
  const jwks = await createJwksHarness();
  const calls = [];
  installStripeFetchMock(calls);
  try {
    const handler = await loadHandler(licenseUrl);
    const response = await handler(new Request('https://promptlab.tools/api/billing/license', {
      method: 'POST',
      headers: { Authorization: `Bearer ${jwks.tokenFor({ claims: { azp: undefined } })}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'validate' }),
    }));
    assert.equal(response.status, 401);
    assert.equal(calls.length, 0);
  } finally {
    await jwks.close();
  }
});

for (const azp of ['https://promptlab.tools', 'https://untrusted.example']) {
  test(`billing validates the signed token authorized party: ${azp}`, async () => {
    const jwks = await createJwksHarness();
    const calls = [];
    installStripeFetchMock(calls);
    try {
      const handler = await loadHandler(licenseUrl);
      const response = await handler(new Request('https://promptlab.tools/api/billing/license', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwks.tokenFor({ claims: { azp } })}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'validate' }),
      }));
      const allowed = azp === 'https://promptlab.tools';
      assert.equal(response.status, allowed ? 200 : 401);
      if (!allowed) assert.equal(calls.length, 0);
    } finally {
      await jwks.close();
    }
  });
}

test('an unverified token email cannot claim an unbound legacy Stripe customer', async () => {
  const jwks = await createJwksHarness();
  const calls = [];
  installStripeFetchMock(calls, { searchLag: true, fallbackUserId: '' });
  try {
    const handler = await loadHandler(licenseUrl);
    const response = await handler(new Request('https://promptlab.tools/api/billing/license', {
      method: 'POST',
      headers: { Authorization: `Bearer ${jwks.tokenFor({ claims: { email_verified: false } })}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'validate' }),
    }));
    // INT-06: a license check without a verified email finds nothing and
    // answers Free; it never reads the email list or creates a customer.
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.plan, 'free');
    assert.equal(body.customerId, '');
    assert.equal(calls.some(({ url, init }) => url.includes('/customers?') || init.method === 'POST'), false);
  } finally {
    await jwks.close();
  }
});

for (const verified of [true, false]) {
  test(`billing email comes only from verified Clerk profile addresses: ${verified}`, async () => {
    const jwks = await createJwksHarness();
    process.env.CLERK_SECRET_KEY = 'sk_test_profile_fixture';
    const id = `user_profile_${verified}`;
    globalThis.fetch = async (url, init) => {
      if (isJwksHarnessRequest(url)) return ORIGINAL_FETCH(url, init);
      assert.equal(String(url), `https://api.clerk.com/v1/users/${id}`);
      return Response.json({ id, primary_email_address_id: 'email_primary', email_addresses: [{
        id: 'email_primary', email_address: 'profile@example.com', verification: { status: verified ? 'verified' : 'unverified' },
      }] });
    };
    try {
      const { verifyClerkRequest } = await import('../api/_lib/verifyClerkToken.js');
      const auth = await verifyClerkRequest(new Request('https://promptlab.tools/api/billing/license', {
        headers: { Authorization: `Bearer ${jwks.tokenFor({ userId: id, claims: { email_verified: false } })}` },
      }));
      assert.equal(auth.clerkUserId, id);
      assert.equal(auth.clerkEmail, verified ? 'profile@example.com' : '');
    } finally {
      await jwks.close();
    }
  });
}

for (const scenario of ['valid', 'active session', 'wrong issuer', 'wrong audience', 'pending session']) {
  test(`pinned Clerk SDK verification honors configured claims: ${scenario}`, async () => {
    const jwks = await createJwksHarness();
    process.env.CLERK_SECRET_KEY = 'sk_test_sdk_fixture';
    process.env.CLERK_JWT_KEY = jwks.publicKeyPem;
    delete process.env.CLERK_JWKS_URL;
    if (scenario === 'wrong issuer') process.env.CLERK_JWT_ISSUER = 'https://another-instance.clerk.accounts.dev';
    if (scenario === 'wrong audience') process.env.CLERK_JWT_AUDIENCE = 'expected-billing-api';
    globalThis.fetch = async () => { throw new Error('Profile unavailable; use verified signed email.'); };
    try {
      const { verifyClerkRequest } = await import('../api/_lib/verifyClerkToken.js');
      const request = new Request('https://promptlab.tools/api/billing/license', {
        headers: { Authorization: `Bearer ${jwks.tokenFor({ claims: {
          azp: 'https://promptlab.tools', aud: 'other-api',
          ...(scenario === 'pending session' ? { sts: 'pending' } : {}),
          ...(scenario === 'active session' ? { sts: 'active' } : {}),
        } })}` },
      });
      if (scenario === 'valid' || scenario === 'active session') {
        const identity = await verifyClerkRequest(request);
        assert.equal(identity.clerkUserId, 'user_a');
        assert.equal(identity.clerkEmail, 'user-a@example.com');
      } else {
        await assert.rejects(() => verifyClerkRequest(request), { name: 'ClerkAuthError', status: 401 });
      }
    } finally {
      await jwks.close();
    }
  });
}

for (const moduleUrl of [licenseUrl, portalUrl, billingModuleUrl('checkout.js')]) {
  test(`pending Clerk session cannot reach billing: ${moduleUrl.split('/').pop()}`, async () => {
    const jwks = await createJwksHarness();
    process.env.BILLING_ENABLED = 'true';
    const calls = [];
    globalThis.fetch = async (url, init) => {
      if (isJwksHarnessRequest(url)) return ORIGINAL_FETCH(url, init);
      calls.push(String(url));
      throw new Error('Pending sessions must be rejected before profile or Stripe access.');
    };
    try {
      const handler = await loadHandler(moduleUrl);
      const response = await callNodeHandler(handler, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwks.tokenFor({ claims: { sts: 'pending' } })}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'validate', interval: 'month' }),
      });
      assert.equal(response.status, 401);
      assert.deepEqual(calls, []);
    } finally {
      await jwks.close();
    }
  });
}
