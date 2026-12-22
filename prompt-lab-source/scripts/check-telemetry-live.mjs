import { pathToFileURL } from 'node:url';

// Dave's standing order (2026-12-16, AGENTS.md section 5): production
// telemetry stays on. The scheduled Production Smoke runs this probe so a
// switched-off flag, missing storage, or a changed endpoint turns the run red
// within six hours instead of staying invisible.
//
// The probe posts an empty body. The endpoint checks the server flag and the
// storage config first, then rejects the body for missing consent before any
// rate limit or write, so a healthy endpoint answers 400 and stores nothing.

export const DEFAULT_TELEMETRY_URL = 'https://promptlab.tools/api/telemetry';
export const DEFAULT_ORIGIN = 'https://promptlab.tools';
const CONSENT_REQUIRED = 'Telemetry consent is required.';
const REQUEST_TIMEOUT_MS = 15_000;

export function classifyTelemetryProbe({ status, body }) {
  const message = typeof body?.error === 'string' ? body.error : '';

  if (body?.telemetryDisabled === true) {
    return {
      ok: false,
      reason: `Production telemetry is off: "${message || 'telemetryDisabled'}". `
        + 'Set PROMPTLAB_TELEMETRY_ENABLED=true and the Supabase or Redis storage variables '
        + 'in Vercel production, then redeploy. AGENTS.md section 5 says it stays on.',
    };
  }

  if (status === 400 && message === CONSENT_REQUIRED) {
    return { ok: true, reason: 'Production telemetry is on and still requires per-user consent.' };
  }

  return {
    ok: false,
    reason: `Unexpected telemetry probe answer: HTTP ${status}${message ? ` "${message}"` : ''}.`,
  };
}

export async function probeTelemetry({
  url = DEFAULT_TELEMETRY_URL,
  origin = DEFAULT_ORIGIN,
  fetchImpl = globalThis.fetch,
} = {}) {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: '{}',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return classifyTelemetryProbe({ status: response.status, body });
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  probeTelemetry({
    url: process.env.PROMPTLAB_TELEMETRY_PROBE_URL || DEFAULT_TELEMETRY_URL,
  })
    .then((result) => {
      const stream = result.ok ? process.stdout : process.stderr;
      stream.write(`${result.reason}\n`);
      if (!result.ok) process.exitCode = 1;
    })
    .catch((error) => {
      process.stderr.write(`Telemetry probe failed: ${error.message}\n`);
      process.exitCode = 1;
    });
}
