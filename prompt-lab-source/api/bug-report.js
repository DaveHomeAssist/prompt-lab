// Node, not Edge. The Edge compiler rejects `import ... with { type: 'json' }`
// in piiEngine.js. This route reads shared/pii-patterns.json itself.

// POST /api/bug-report
//
// Files a GitHub issue on DaveHomeAssist/prompt-lab when GITHUB_BUG_REPORT_TOKEN
// is set (fine-grained PAT, Issues read/write, this repository only). When the
// token is absent the route returns 503 with fallback: true and the client
// opens a prefilled GitHub issue form instead.
//
// Only a signed-in web account may use that token, within daily caps held in the
// shared store. Everyone else (signed out, desktop, extension, over a cap, or
// the store unavailable) also gets fallback: true, so no one can file issues
// under the service's name anonymously.
//
// Text is redacted from shared/pii-patterns.json before it is sent to GitHub.
// Prompt text and library contents are dropped unless includeSensitive is true.

import { createHash } from 'node:crypto';
import { fetchWithTimeout } from './_lib/runtimeSafety.js';
import {
  corsHeadersForRequest,
  getRequestOrigin,
  isAllowedRequestOrigin,
} from './_lib/allowedOrigins.js';
import {
  BUG_REPORT_LIMITS,
  bugReportIssueBody,
  prepareBugReport,
  validatePreparedBugReport,
} from '../shared/bugReportText.js';
import { readHostedAccount } from './_lib/clerkJwtVerifier.js';
import { hasKv, kvJsonCommand, readKvConfig } from './_lib/kvStore.js';
import { redactWithPatternCatalog } from './_lib/patternCatalogRedaction.js';

export const GITHUB_REPO = 'DaveHomeAssist/prompt-lab';
export const GITHUB_BUG_LABEL = 'bug-report';
export const RATE_LIMIT = 5;
export const RATE_WINDOW_MS = 10 * 60 * 1000;
export const ACCOUNT_DAILY_LIMIT = 10;
export const GLOBAL_DAILY_LIMIT = 50;
const COUNTER_TTL_SECONDS = 2 * 24 * 60 * 60;
const TAURI_ORIGINS = new Set(['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost']);
const ipHits = new Map();

export function resetBugReportLimiter() {
  ipHits.clear();
}

function originAllowed(request) {
  const origin = getRequestOrigin(request);
  return Boolean(origin) && (TAURI_ORIGINS.has(origin) || isAllowedRequestOrigin(request));
}

function corsHeaders(request) {
  const origin = getRequestOrigin(request);
  if (TAURI_ORIGINS.has(origin)) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      Vary: 'Origin',
      'Cache-Control': 'no-store',
    };
  }
  return {
    ...corsHeadersForRequest(request),
    'Cache-Control': 'no-store',
  };
}

function json(request, body, status, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeaders(request),
      ...extra,
    },
  });
}

function clientIp(request) {
  const forwarded = request.headers.get('x-forwarded-for') || '';
  const first = forwarded.split(',')[0].trim();
  return (first || request.headers.get('x-real-ip') || 'unknown').slice(0, 80);
}

function isRateLimited(ip, now = Date.now()) {
  let entry = ipHits.get(ip);
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + RATE_WINDOW_MS };
    ipHits.set(ip, entry);
  }
  entry.count += 1;
  if (ipHits.size > 500) {
    for (const [key, value] of ipHits) {
      if (now >= value.resetAt) ipHits.delete(key);
    }
  }
  return entry.count > RATE_LIMIT;
}

// Both caps are checked before either counter moves, so a refused report does
// not use up anyone else's share. Returns 0 (counted), 1 (account) or 2 (all).
const DAILY_CAP_SCRIPT = `
if tonumber(redis.call('GET', KEYS[1]) or '0') >= tonumber(ARGV[1]) then return 1 end
if tonumber(redis.call('GET', KEYS[2]) or '0') >= tonumber(ARGV[2]) then return 2 end
for _, key in ipairs(KEYS) do
  redis.call('INCR', key)
  redis.call('EXPIRE', key, ARGV[3])
end
return 0
`;

/** Counts one report. Throws when the shared store cannot answer. */
async function overDailyCap(userId, now = Date.now()) {
  const config = readKvConfig();
  if (!hasKv(config)) throw new Error('Bug report counter is not configured.');
  const day = new Date(now).toISOString().slice(0, 10);
  const account = createHash('sha256').update(userId).digest('hex').slice(0, 32);
  const { ok, payload } = await kvJsonCommand(config, [
    'EVAL', DAILY_CAP_SCRIPT, 2,
    `promptlab:bug-report:${day}:account:${account}`, `promptlab:bug-report:${day}:all`,
    ACCOUNT_DAILY_LIMIT, GLOBAL_DAILY_LIMIT, COUNTER_TTL_SECONDS,
  ]);
  const result = payload?.result;
  if (!ok || ![0, 1, 2].includes(result)) throw new Error('Bug report counter is unavailable.');
  return result !== 0;
}

function githubIssueUrl(data) {
  const url = typeof data?.html_url === 'string' ? data.html_url : '';
  return url.startsWith(`https://github.com/${GITHUB_REPO}/issues/`) ? url : '';
}

async function createGithubIssue(report, token, fetchImpl) {
  const body = bugReportIssueBody(report).slice(0, BUG_REPORT_LIMITS.issueBody);
  const title = `[bug] ${report.summary}`.slice(0, 240);
  const send = (labels) => fetchImpl(`https://api.github.com/repos/${GITHUB_REPO}/issues`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'prompt-lab-bug-report',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify({ title, body, labels }),
  });
  let response = await send([GITHUB_BUG_LABEL]);
  if (response.status === 422) response = await send([]);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error('Could not file the report.');
    error.status = 502;
    throw error;
  }
  return { ok: true, url: githubIssueUrl(data), number: data.number || null };
}

export default async function handler(request) {
  if (request.method === 'OPTIONS') {
    if (!originAllowed(request)) {
      return new Response(null, { status: 403, headers: { Vary: 'Origin' } });
    }
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }
  if (request.method !== 'POST') {
    return json(request, { error: 'Method not allowed.' }, 405);
  }
  if (!originAllowed(request)) {
    return json(request, { error: 'Origin is not allowed.' }, 403);
  }
  if (isRateLimited(clientIp(request))) {
    return json(request, { error: 'Too many bug reports from this network. Try again later.' }, 429, {
      'Retry-After': String(Math.ceil(RATE_WINDOW_MS / 1000)),
    });
  }

  let rawText = '';
  try {
    rawText = await request.text();
  } catch {
    return json(request, { error: 'Could not read the report.' }, 400);
  }
  if (rawText.length > BUG_REPORT_LIMITS.bodyBytes) {
    return json(request, { error: 'Report is too large.' }, 413);
  }
  let payload;
  try {
    payload = JSON.parse(rawText);
  } catch {
    return json(request, { error: 'Report must be JSON.' }, 400);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return json(request, { error: 'Report must be a JSON object.' }, 400);
  }
  if (typeof payload.website === 'string' && payload.website.trim()) {
    return json(request, { ok: true, ignored: true }, 200);
  }

  const report = prepareBugReport(payload, redactWithPatternCatalog);
  const problem = validatePreparedBugReport(report);
  if (problem) return json(request, { error: problem }, 400);

  const token = String(process.env.GITHUB_BUG_REPORT_TOKEN || '').trim();
  if (!token) {
    return json(request, {
      error: 'Bug reporting is not configured.',
      fallback: true,
      configured: false,
    }, 503);
  }

  const account = await readHostedAccount(request);
  if (!account) {
    return json(request, { error: 'Sign in to send a report from the app.', fallback: true }, 401);
  }
  try {
    if (await overDailyCap(account.userId)) {
      return json(request, { error: 'Too many bug reports today.', fallback: true }, 429);
    }
  } catch (error) {
    console.warn(`[bug-report] ${error.message}`);
    return json(request, { error: 'Bug reporting is unavailable.', fallback: true }, 503);
  }

  try {
    const created = await createGithubIssue(report, token, (url, init) => fetchWithTimeout(url, init, {
      service: 'GitHub',
      timeoutMs: 8000,
    }));
    return json(request, created, 201);
  } catch {
    return json(request, { error: 'Could not file the report.', fallback: true }, 502);
  }
}
