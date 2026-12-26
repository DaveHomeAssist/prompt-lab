import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { prepareBugReport, buildGithubIssueUrl, BUG_REPORT_LIMITS } from '../shared/bugReportText.js';
import { redactWithPatternCatalog } from '../api/_lib/patternCatalogRedaction.js';

const sourceDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const routeUrl = pathToFileURL(path.join(sourceDir, 'api', 'bug-report.js')).href;
const FAKE_KEY = 'sk-ant-api03-FAKEKEYONLY0001';
const TOKEN = 'test-bug-report-token';

const {
  default: handler, resetBugReportLimiter, RATE_LIMIT, ACCOUNT_DAILY_LIMIT, GLOBAL_DAILY_LIMIT,
} = await import(routeUrl);

const ISSUER = 'https://clerk.bug-report.example.test';
const KV_URL = 'https://kv.bug-report.example.test';
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...keys.publicKey.export({ format: 'jwk' }), kid: 'bug-report-test', alg: 'RS256' };

function session(sub = 'user_reporter', claims = {}, privateKey = keys.privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const input = `${encode({ alg: 'RS256', typ: 'JWT', kid: jwk.kid })}.${encode({
    sub, sid: `sess_${sub}`, iss: ISSUER, azp: 'https://promptlab.tools', iat: now, nbf: now - 1, exp: now + 300, ...claims,
  })}`;
  return `__session=${input}.${sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url')}`;
}

function request(body, { origin = 'https://promptlab.tools', method = 'POST', ip = '203.0.113.10', cookie = session() } = {}) {
  const headers = { Origin: origin, 'X-Forwarded-For': ip };
  if (cookie) headers.Cookie = cookie;
  const init = { method, headers };
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    headers['Content-Type'] = 'application/json';
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  return new Request('https://promptlab.tools/api/bug-report', init);
}

function validBody(overrides = {}) {
  return {
    summary: 'The save button does nothing',
    steps: 'Open Write, choose Save, and nothing happens.',
    email: 'reply-to@example.com',
    context: {
      appVersion: '1.9.0',
      shell: 'web',
      browser: 'TestBrowser',
      route: '#/create',
    },
    ...overrides,
  };
}

// Runs with the GitHub token set, a Clerk key set and a counter store in
// memory. A test replaces only the GitHub reply, through `github`.
async function withToken(run, { kv = 'up' } = {}) {
  const env = {
    GITHUB_BUG_REPORT_TOKEN: TOKEN,
    CLERK_JWT_ISSUER: ISSUER,
    CLERK_AUTHORIZED_PARTIES: undefined,
    CLERK_JWT_AUDIENCE: undefined,
    KV_REST_API_URL: kv === 'none' ? undefined : KV_URL,
    KV_REST_API_TOKEN: kv === 'none' ? undefined : 'kv-placeholder',
    UPSTASH_REDIS_REST_URL: undefined,
    UPSTASH_REDIS_REST_TOKEN: undefined,
  };
  const previous = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));
  const apply = (values) => {
    for (const [name, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
  const previousFetch = globalThis.fetch;
  const counters = new Map();
  const services = { counters, github: async () => { throw new Error('GitHub should not be called'); } };
  apply(env);
  resetBugReportLimiter();
  globalThis.fetch = async (url, init) => {
    const target = String(url);
    if (target === `${ISSUER}/.well-known/jwks.json`) return Response.json({ keys: [jwk] });
    if (target.startsWith(KV_URL)) {
      if (kv === 'down') return new Response('{}', { status: 500 });
      const [command, , count, account, total, accountLimit, totalLimit] = JSON.parse(init.body);
      assert.deepEqual([command, count], ['EVAL', 2]);
      const used = (key) => counters.get(key) || 0;
      if (used(account) >= accountLimit) return Response.json({ result: 1 });
      if (used(total) >= totalLimit) return Response.json({ result: 2 });
      for (const key of [account, total]) counters.set(key, used(key) + 1);
      return Response.json({ result: 0 });
    }
    return services.github(target, init);
  };
  try {
    return await run(services);
  } finally {
    apply(previous);
    globalThis.fetch = previousFetch;
    resetBugReportLimiter();
  }
}

const issueCreated = (number = 7) => new Response(JSON.stringify({
  html_url: `https://github.com/DaveHomeAssist/prompt-lab/issues/${number}`, number,
}), { status: 201, headers: { 'Content-Type': 'application/json' } });

test('a report without a verified session never uses the GitHub token', async () => {
  await withToken(async (services) => {
    const forged = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    const cookies = [
      '', '__session=malformed', session('user_reporter', { exp: 1 }), session('user_reporter', {}, forged),
      session('user_reporter', { azp: 'https://evil.example' }),
    ];
    for (const [index, cookie] of cookies.entries()) {
      const response = await handler(request(validBody(), { cookie, ip: `203.0.113.${100 + index}` }));
      assert.equal(response.status, 401);
      assert.equal((await response.json()).fallback, true, 'the app opens the prefilled GitHub form instead');
    }
    services.github = async () => issueCreated();
    assert.equal((await handler(request(validBody()))).status, 201);
  });
});

test('daily caps hold for one account across addresses, and for all accounts together', async () => {
  await withToken(async (services) => {
    let issues = 0;
    services.github = async () => { issues += 1; return issueCreated(); };
    let address = 0;
    const post = (sub) => {
      address += 1;
      return handler(request(validBody(), { cookie: session(sub), ip: `198.51.100.${address}` }));
    };
    for (let i = 0; i < ACCOUNT_DAILY_LIMIT; i += 1) assert.equal((await post('user_a')).status, 201);
    const capped = await post('user_a');
    assert.equal(capped.status, 429);
    assert.equal((await capped.json()).fallback, true);
    assert.equal((await post('user_b')).status, 201);
    while (issues < GLOBAL_DAILY_LIMIT) assert.equal((await post(`user_${issues}`)).status, 201);
    assert.equal((await post('user_last')).status, 429);
    assert.equal(issues, GLOBAL_DAILY_LIMIT);
    assert.equal([...services.counters.keys()].some((key) => key.includes('user_a')), false, 'account ids stay out of the store');
  });
});

test('no issue is created when the shared counter is missing or failing', async () => {
  for (const kv of ['none', 'down']) {
    await withToken(async () => {
      const response = await handler(request(validBody()));
      assert.equal(response.status, 503);
      assert.equal((await response.json()).fallback, true);
    }, { kv });
  }
});

test('redacts secrets in the report and keeps a contact email', () => {
  const report = prepareBugReport({
    summary: `Save failed near ${FAKE_KEY}`,
    steps: `Write to steps-user@example.com then paste ${FAKE_KEY}`,
    email: 'reply-to@example.com',
    includeSensitive: true,
    prompt: `Use ${FAKE_KEY} in the draft`,
    libraryItem: { title: 'Notes', original: 'library-secret-body', enhanced: '' },
    context: { appVersion: '1.9.0', shell: 'web', browser: 'Browser', route: '#/create' },
  }, redactWithPatternCatalog);
  assert.equal(report.summary.includes(FAKE_KEY), false);
  assert.equal(report.steps.includes('steps-user@example.com'), false);
  assert.equal(report.steps.includes(FAKE_KEY), false);
  assert.match(report.summary, /API_KEY/);
  assert.equal(report.email, 'reply-to@example.com');
  assert.equal(report.attachment.prompt.includes(FAKE_KEY), false);
  assert.equal(report.attachment.libraryOriginal, 'library-secret-body');
  assert.equal(prepareBugReport({ ...report, includeSensitive: false, prompt: 'hidden-prompt' }, redactWithPatternCatalog).attachment, null);
});

test('the server redacts everything the app redacts', async () => {
  const { SECRET_REDACTION_CASES, PROSE_KEPT_CASES } = await import('../prompt-lab-extension/src/__tests__/secretRedactionCases.js');
  for (const [name, input, expected, secret] of SECRET_REDACTION_CASES) {
    const output = redactWithPatternCatalog(input);
    assert.equal(output.includes(secret), false, name);
    assert.equal(output, expected, name);
  }
  for (const text of PROSE_KEPT_CASES) assert.equal(redactWithPatternCatalog(text), text);
});

test('a labelled secret never reaches the public issue', async () => {
  await withToken(async (services) => {
    const secret = 'Zq8FAKE4FAKE0vR2xx';
    let sent = '';
    services.github = async (_url, init) => {
      sent = init.body;
      return new Response(JSON.stringify({ number: 1, html_url: 'https://github.com/DaveHomeAssist/prompt-lab/issues/1' }), { status: 201 });
    };
    const response = await handler(request(validBody({
      summary: `Login fails, my api key is ${secret}`,
      steps: `{"password": "${secret}"}\npostgres://app:${secret}@db.internal/app\nMY_PASSWORD=${secret}`,
    })));
    assert.equal(response.status, 201);
    assert.ok(sent.length > 0);
    assert.equal(sent.includes(secret), false);
  });
});

test('fallback issue URL omits prompt text unless the reporter opted in', () => {
  const hidden = buildGithubIssueUrl(prepareBugReport({
    summary: 'Dialog closes early',
    steps: 'Press Escape.',
    prompt: 'private-prompt-body',
    libraryItem: { title: 'Secret title', original: 'library-body', enhanced: '' },
    includeSensitive: false,
    context: { appVersion: '1.9.0', shell: 'extension', browser: 'Browser', route: '#/library' },
  }, redactWithPatternCatalog));
  assert.match(hidden, /^https:\/\/github\.com\/DaveHomeAssist\/prompt-lab\/issues\/new\?/);
  assert.equal(hidden.includes('private-prompt-body'), false);
  assert.equal(hidden.includes('library-body'), false);
  assert.match(hidden, /labels=bug-report/);
  const shown = buildGithubIssueUrl(prepareBugReport({
    summary: 'Dialog closes early',
    steps: 'Press Escape.',
    prompt: 'private-prompt-body',
    includeSensitive: true,
    context: { appVersion: '1.9.0', shell: 'web', browser: 'Browser', route: '#/' },
  }, redactWithPatternCatalog));
  assert.match(shown, /private-prompt-body/);
});

test('rejects a missing summary, a bad email, a foreign origin, and a huge body', async () => {
  await withToken(async (services) => {
    services.github = async () => { throw new Error('GitHub should not be called'); };
    const missing = await handler(request(validBody({ summary: '   ' })));
    assert.equal(missing.status, 400);
    assert.match((await missing.json()).error, /summary/i);

    const email = await handler(request(validBody({ email: 'not-an-email' })));
    assert.equal(email.status, 400);

    const origin = await handler(request(validBody(), { origin: 'https://evil.example' }));
    assert.equal(origin.status, 403);
    assert.equal(origin.headers.get('Access-Control-Allow-Origin'), null);

    const huge = await handler(request(JSON.stringify({ summary: 'x'.repeat(BUG_REPORT_LIMITS.bodyBytes) })));
    assert.equal(huge.status, 413);

    const method = await handler(request(validBody(), { method: 'GET' }));
    assert.equal(method.status, 405);
  });
});

test('honeypot and unconfigured token do not create an issue', async () => {
  const previous = process.env.GITHUB_BUG_REPORT_TOKEN;
  delete process.env.GITHUB_BUG_REPORT_TOKEN;
  resetBugReportLimiter();
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; return new Response('{}', { status: 500 }); };
  try {
    const honeypot = await handler(request(validBody({ website: 'https://spam.example' })));
    assert.equal(honeypot.status, 200);
    assert.equal((await honeypot.json()).ignored, true);
    const unconfigured = await handler(request(validBody(), { ip: '203.0.113.11' }));
    assert.equal(unconfigured.status, 503);
    const body = await unconfigured.json();
    assert.equal(body.fallback, true);
    assert.equal(body.configured, false);
    assert.equal(calls, 0);
    assert.equal(unconfigured.headers.get('Access-Control-Allow-Origin'), 'https://promptlab.tools');
    assert.notEqual(unconfigured.headers.get('Access-Control-Allow-Origin'), '*');
  } finally {
    if (typeof previous === 'undefined') delete process.env.GITHUB_BUG_REPORT_TOKEN;
    else process.env.GITHUB_BUG_REPORT_TOKEN = previous;
    resetBugReportLimiter();
  }
});

test('creates a labeled issue and falls back when GitHub fails', async () => {
  await withToken(async (services) => {
    const seen = [];
    services.github = async (url, init) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({
        html_url: 'https://github.com/DaveHomeAssist/prompt-lab/issues/42',
        number: 42,
      }), { status: 201, headers: { 'Content-Type': 'application/json' } });
    };
    const created = await handler(request(validBody({
      steps: `Paste ${FAKE_KEY} and email steps-user@example.com`,
      includeSensitive: true,
      prompt: `draft ${FAKE_KEY}`,
      libraryItem: { title: 'Item', original: 'library-body', enhanced: 'done' },
    })));
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    assert.equal(createdBody.url, 'https://github.com/DaveHomeAssist/prompt-lab/issues/42');
    assert.equal(createdBody.number, 42);
    const sent = JSON.parse(seen[0].init.body);
    assert.deepEqual(sent.labels, ['bug-report']);
    assert.equal(sent.body.includes(FAKE_KEY), false);
    assert.equal(sent.body.includes(TOKEN), false);
    assert.equal(sent.body.includes('steps-user@example.com'), false);
    assert.match(sent.body, /reply-to@example.com/);
    assert.match(sent.body, /library-body/);
    assert.equal(seen[0].init.headers.Authorization, `Bearer ${TOKEN}`);

    services.github = async () => new Response(JSON.stringify({ message: 'nope' }), { status: 500 });
    const failed = await handler(request(validBody(), { ip: '203.0.113.12' }));
    assert.equal(failed.status, 502);
    assert.equal((await failed.json()).fallback, true);
  });
});

test('rate limits repeated reports from one address', async () => {
  await withToken(async (services) => {
    services.github = async () => new Response(JSON.stringify({
      html_url: 'https://github.com/DaveHomeAssist/prompt-lab/issues/7',
      number: 7,
    }), { status: 201 });
    for (let i = 0; i < RATE_LIMIT; i += 1) {
      const response = await handler(request(validBody(), { ip: '203.0.113.50' }));
      assert.equal(response.status, 201);
    }
    const limited = await handler(request(validBody(), { ip: '203.0.113.50' }));
    assert.equal(limited.status, 429);
    assert.equal((await limited.json()).fallback, undefined);
    const other = await handler(request(validBody(), { ip: '203.0.113.51' }));
    assert.equal(other.status, 201);
  });
});

test('the server accepts the largest report the form can prepare', async () => {
  const previous = process.env.GITHUB_BUG_REPORT_TOKEN;
  delete process.env.GITHUB_BUG_REPORT_TOKEN;
  resetBugReportLimiter();
  const fill = (count) => '\u0000'.repeat(count);
  try {
    const prepared = prepareBugReport({
      summary: fill(BUG_REPORT_LIMITS.summary + 50),
      steps: fill(BUG_REPORT_LIMITS.steps + 50),
      email: fill(BUG_REPORT_LIMITS.email),
      website: fill(BUG_REPORT_LIMITS.website),
      includeSensitive: true,
      prompt: fill(BUG_REPORT_LIMITS.field + 100),
      enhanced: fill(BUG_REPORT_LIMITS.field + 100),
      libraryItem: {
        title: fill(BUG_REPORT_LIMITS.libraryTitle + 20),
        original: fill(BUG_REPORT_LIMITS.field + 100),
        enhanced: fill(BUG_REPORT_LIMITS.field + 100),
      },
      context: {
        appVersion: fill(BUG_REPORT_LIMITS.contextShort + 10),
        shell: fill(BUG_REPORT_LIMITS.contextShort + 10),
        browser: fill(BUG_REPORT_LIMITS.context + 10),
        route: fill(BUG_REPORT_LIMITS.contextShort + 10),
        ignored: fill(5000),
      },
    }, (value) => value);
    const raw = JSON.stringify(prepared);
    assert.equal(prepared.prompt, undefined);
    assert.equal(prepared.attachment.prompt.length, BUG_REPORT_LIMITS.field);
    assert.equal(prepared.attachment.libraryOriginal.length, BUG_REPORT_LIMITS.field);
    assert.equal(prepared.attachment.libraryEnhanced.length, BUG_REPORT_LIMITS.field);
    assert.equal(raw.length, BUG_REPORT_LIMITS.bodyBytes);
    assert.ok(raw.length > 32_000);
    const accepted = await handler(request(raw, { ip: '203.0.113.80' }));
    assert.notEqual(accepted.status, 413);
    const over = await handler(request(`${raw} `, { ip: '203.0.113.81' }));
    assert.equal(over.status, 413);
  } finally {
    if (typeof previous === 'undefined') delete process.env.GITHUB_BUG_REPORT_TOKEN;
    else process.env.GITHUB_BUG_REPORT_TOKEN = previous;
    resetBugReportLimiter();
  }
});

test('allows the desktop webview origin and answers preflight', async () => {
  await withToken(async (services) => {
    services.github = async () => new Response('{}', { status: 201, headers: { 'Content-Type': 'application/json' } });
    const posted = await handler(request(validBody(), { origin: 'tauri://localhost', ip: '203.0.113.60' }));
    assert.equal(posted.status, 201);
    assert.equal(posted.headers.get('Access-Control-Allow-Origin'), 'tauri://localhost');
    const preflight = await handler(request(null, { method: 'OPTIONS', origin: 'https://promptlab.tools' }));
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), 'https://promptlab.tools');
    const blocked = await handler(request(null, { method: 'OPTIONS', origin: 'https://evil.example' }));
    assert.equal(blocked.status, 403);
  });
});
