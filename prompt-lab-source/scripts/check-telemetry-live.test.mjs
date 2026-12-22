import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyTelemetryProbe,
  DEFAULT_ORIGIN,
  DEFAULT_TELEMETRY_URL,
  probeTelemetry,
} from './check-telemetry-live.mjs';

test('a consent rejection means production telemetry is on', () => {
  const result = classifyTelemetryProbe({ status: 400, body: { error: 'Telemetry consent is required.' } });
  assert.equal(result.ok, true);
});

test('a switched-off flag fails and names the fix', () => {
  const result = classifyTelemetryProbe({
    status: 200,
    body: { error: 'Telemetry is disabled.', telemetryDisabled: true, retryable: false },
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /Telemetry is disabled\./);
  assert.match(result.reason, /PROMPTLAB_TELEMETRY_ENABLED=true/);
});

test('missing storage fails like a switched-off flag', () => {
  const result = classifyTelemetryProbe({
    status: 200,
    body: { error: 'Telemetry storage is not configured.', telemetryDisabled: true, retryable: false },
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /storage is not configured/);
});

test('any other answer fails', () => {
  assert.equal(classifyTelemetryProbe({ status: 200, body: { ok: true } }).ok, false);
  assert.equal(classifyTelemetryProbe({ status: 403, body: { error: 'Origin not allowed.' } }).ok, false);
  assert.equal(classifyTelemetryProbe({ status: 500, body: null }).ok, false);
});

test('the probe posts an empty body from the production origin', async () => {
  let seen;
  const result = await probeTelemetry({
    fetchImpl: async (url, init) => {
      seen = { url, init };
      return new Response(JSON.stringify({ error: 'Telemetry consent is required.' }), { status: 400 });
    },
  });
  assert.equal(result.ok, true);
  assert.equal(seen.url, DEFAULT_TELEMETRY_URL);
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.body, '{}');
  assert.equal(seen.init.headers.Origin, DEFAULT_ORIGIN);
});

test('a non-JSON answer fails instead of throwing', async () => {
  const result = await probeTelemetry({
    fetchImpl: async () => new Response('<html>gateway error</html>', { status: 502 }),
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /HTTP 502/);
});
