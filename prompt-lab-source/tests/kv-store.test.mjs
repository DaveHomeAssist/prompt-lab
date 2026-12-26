// The API's one Redis REST client and one settings reader (Q-016).
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { readStringEnv } from '../api/_lib/env.js';
import { hasKv, kvCommand, kvJsonCommand, readKvConfig, readKvTimeoutMs } from '../api/_lib/kvStore.js';
import { isExternalFetchTimeout } from '../api/_lib/runtimeSafety.js';
import { createRateLimiter } from '../api/sync/desktop-token.js';

const config = { redisUrl: 'https://kv.example.test', redisToken: 'kv-placeholder' };
const never = (_url, { signal } = {}) => new Promise((_, reject) => {
  signal?.addEventListener('abort', () => reject(signal.reason));
});

test('readStringEnv trims, skips blank names and accepts one name or a list', () => {
  const env = { A: '  ', B: ' two ', C: 3 };
  assert.equal(readStringEnv('B', env), 'two');
  assert.equal(readStringEnv(['A', 'B'], env), 'two');
  assert.equal(readStringEnv(['A', 'C', 'MISSING'], env), '');
});

test('readKvConfig prefers KV names, falls back to Upstash names and drops trailing slashes', () => {
  assert.deepEqual(
    readKvConfig({ KV_REST_API_URL: 'https://a.test//', KV_REST_API_TOKEN: 'a', UPSTASH_REDIS_REST_URL: 'https://b.test', UPSTASH_REDIS_REST_TOKEN: 'b' }),
    { redisUrl: 'https://a.test', redisToken: 'a' },
  );
  assert.deepEqual(
    readKvConfig({ UPSTASH_REDIS_REST_URL: 'https://b.test/', UPSTASH_REDIS_REST_TOKEN: 'b' }),
    { redisUrl: 'https://b.test', redisToken: 'b' },
  );
  assert.equal(hasKv(readKvConfig({ KV_REST_API_URL: 'https://a.test' })), false);
  assert.equal(readKvTimeoutMs({}), 2000);
  assert.equal(readKvTimeoutMs({ PROMPTLAB_REDIS_TIMEOUT_MS: '9000' }), 5000);
});

test('kvCommand encodes arguments, and sends a stored value as the body', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => { seen.push({ url, init }); return Response.json({ result: 'OK' }); };
  const read = await kvCommand(config, 'GET', ['a:b/c'], { fetchImpl });
  assert.deepEqual([read.ok, read.status, read.payload], [true, 200, { result: 'OK' }]);
  assert.equal(seen[0].url, 'https://kv.example.test/get/a%3Ab%2Fc');
  assert.equal(seen[0].init.method, 'GET');
  assert.equal(seen[0].init.headers.Authorization, 'Bearer kv-placeholder');
  await kvCommand(config, 'set', ['k'], { body: '{"x":1}', fetchImpl });
  assert.equal(seen[1].init.method, 'POST');
  assert.equal(seen[1].init.body, '{"x":1}');
  await kvJsonCommand(config, ['EVAL', 'return 1', 0], { fetchImpl });
  assert.equal(seen[2].url, 'https://kv.example.test/', 'scripts and keys stay out of the URL');
  assert.deepEqual(JSON.parse(seen[2].init.body), ['EVAL', 'return 1', 0]);
});

test('kvCommand reports an unreadable reply instead of hiding it', async () => {
  const reply = await kvCommand(config, 'get', ['k'], { fetchImpl: async () => new Response('<html>', { status: 200 }) });
  assert.equal(reply.ok, true);
  assert.equal(reply.payload, null);
  assert.ok(reply.payloadError instanceof Error);
});

test('kvCommand gives up on a store that never answers', async () => {
  await assert.rejects(kvCommand(config, 'get', ['k'], { timeoutMs: 10, fetchImpl: never }), isExternalFetchTimeout);
});

test('the desktop sign-in limiter fails closed when the store never answers', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const hit = createRateLimiter({ env: { KV_REST_API_URL: config.redisUrl, KV_REST_API_TOKEN: 'kv-placeholder' }, fetchImpl: never });
    const pending = hit('ip:1', { limit: 5, windowSeconds: 60 });
    mock.timers.tick(5000);
    const result = await Promise.race([pending, new Promise((resolve) => { setImmediate(() => setImmediate(() => resolve('still waiting'))); })]);
    assert.deepEqual(result, { limited: true, retryAfterSeconds: 30, unavailable: true });
  } finally {
    mock.timers.reset();
  }
});

test('no API file keeps its own settings reader or Redis client', () => {
  const root = new URL('../api/', import.meta.url);
  const files = readdirSync(root, { recursive: true }).filter((name) => name.endsWith('.js'));
  assert.ok(files.length > 10);
  for (const name of files) {
    const source = readFileSync(new URL(name, root), 'utf8');
    if (!name.endsWith('_lib/env.js')) assert.doesNotMatch(source, /function readStringEnv/, name);
    if (!name.endsWith('_lib/kvStore.js')) assert.doesNotMatch(source, /Bearer \$\{(config\.|kv\.)?redisToken\}|KV_REST_API_URL.{0,40}UPSTASH_REDIS_REST_URL\W+\]?\)/, name);
  }
});
