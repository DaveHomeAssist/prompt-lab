export const config = { runtime: 'edge' };

import {
  fetchWithTimeout,
  isExternalFetchTimeout,
  isFeatureEnabled,
  readBoundedIntEnv,
  readListEnv,
} from './_lib/runtimeSafety.js';
import { hasKv, kvCommand, kvJsonCommand, readKvConfig } from './_lib/kvStore.js';
import { corsHeadersForRequest, corsRejectionResponse } from './_lib/allowedOrigins.js';
import { readHostedAccount } from './_lib/hostedOwner.js';
import { anthropicRejectsSamplingParams } from '../prompt-lab-extension/extension/lib/providerRegistry.js';
import { HOSTED_MODELS, HOSTED_DEFAULT_MODEL, hostedProviderById } from '../prompt-lab-extension/src/lib/hostedModels.js';
import { hostedOutputCap, maxOutputTokens } from '../shared/outputLimits.js';
import { FREE_DAILY_RUNS } from '../shared/pricing.js';
import {
  BUDGET_TRANSACTION_SCRIPT,
  budgetRefusalScope,
  createChatSseUsageReader,
  createSseUsageReader,
  pricingFor,
  readAnonymousPercent,
  readBudgetConfig,
  reservationMicros,
  reserveBudget,
  usageCostMicros,
} from './_lib/hostedBudget.js';
import {
  allowedExtraModels,
  buildProviderCapabilities,
  hostedServerKey,
  reportedUsage,
  resolveExtraTarget,
  shapeExtraBody,
} from './_lib/hostedRelay.js';

const SHARED_KEY_PLACEHOLDER = '__plb_hosted_shared_key__';
const HOSTED_FABLE_EFFORT = 'low';
function fableAlwaysThinks(model) {
  return /^claude-(fable|mythos)-5/.test(String(model || '').trim().toLowerCase());
}
const SUPPORTED_HOST = 'api.anthropic.com';
const SUPPORTED_ORIGIN = `https://${SUPPORTED_HOST}`;
const SUPPORTED_PATH = '/v1/messages';
const ALLOWED_UPSTREAM_HEADERS = new Set([
  'accept',
  'anthropic-beta',
  'anthropic-version',
  'authorization',
  'content-type',
  'x-api-key',
]);
export const DEFAULT_ALLOWED_MODELS = [HOSTED_DEFAULT_MODEL, ...HOSTED_MODELS.map(model => model.id).filter(id => id !== HOSTED_DEFAULT_MODEL)];
const DEFAULT_BURST_LIMIT = 30;
const BURST_WINDOW_MS = 60_000;
const DEFAULT_DEMO_DAILY_LIMIT = FREE_DAILY_RUNS;
const DEFAULT_GLOBAL_DAILY_LIMIT = 100;
const DEMO_WINDOW_MS = 24 * 60 * 60_000;
const DEFAULT_MAX_INPUT_CHARS = 50_000;
// Longest silence allowed from a provider: before the answer starts, and
// between chunks once it streams. An answer that keeps arriving is not cut.
const PROVIDER_SILENCE_MS = 55_000;
// Vercel ends an Edge response 300 seconds after the invocation starts. Stop
// first, with room for the auth and budget checks that run before the fetch.
// https://vercel.com/docs/functions/limitations#edge-runtime
const PROVIDER_MAX_DURATION_MS = 280_000;

// Machine-readable 429 codes. The client keys recovery copy on these so a
// hosted-service limit is never reported as an Anthropic rate limit.
const LIMIT_CODES = Object.freeze({
  burst: 'hosted_burst_limit',
  demo: 'hosted_demo_limit',
  global: 'hosted_global_limit',
  budget: 'hosted_budget_limit',
});

const ANONYMOUS_LIMIT_MESSAGE = 'Hosted runs without an account are used up for today. Sign in with a free account to keep going.';

// Shared-key requests may only carry what the Prompt Lab client sends, so the
// meter's text-only worst case holds and paid server features stay off.
const SHARED_KEY_BODY_FIELDS = new Set([
  'model', 'max_tokens', 'messages', 'system', 'stream',
  'temperature', 'top_p', 'top_k', 'stop_sequences',
]);

const burstHits = new Map();
const demoHits = new Map();
const globalDemoHits = new Map();
const budgetTotals = new Map();

function readIntEnv(name, fallback) {
  const raw = process.env[name];
  const parsed = Number.parseInt(raw || '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function getAllowedModels() {
  return readListEnv('HOSTED_ALLOWED_ANTHROPIC_MODELS', DEFAULT_ALLOWED_MODELS)
    .filter(id => HOSTED_MODELS.some(model => model.id === id) && pricingFor(id));
}

function getBurstLimit() {
  return readIntEnv('HOSTED_BURST_LIMIT', DEFAULT_BURST_LIMIT);
}

function getDemoDailyLimit() {
  return readIntEnv('HOSTED_DEMO_DAILY_LIMIT', DEFAULT_DEMO_DAILY_LIMIT);
}

function getGlobalDailyLimit() {
  return readIntEnv('HOSTED_GLOBAL_DAILY_LIMIT', DEFAULT_GLOBAL_DAILY_LIMIT);
}

function getHostedMaxTokens(model, sharedKey) {
  const modelCap = maxOutputTokens('anthropic', model);
  if (!sharedKey) return modelCap;
  return hostedOutputCap(model, process.env.HOSTED_MAX_TOKENS);
}

function getHostedMaxInputChars() {
  return readIntEnv('HOSTED_MAX_INPUT_CHARS', DEFAULT_MAX_INPUT_CHARS);
}

function pruneMap(map, now) {
  if (map.size > 500) {
    for (const [key, value] of map) {
      if (now >= value.resetAt) map.delete(key);
    }
  }
}

const EXTRA_HEADER_ALLOW = Object.freeze({
  openai: new Set(['accept', 'authorization', 'content-type']),
  openrouter: new Set(['accept', 'authorization', 'content-type', 'http-referer', 'x-title']),
  gemini: new Set(['accept', 'content-type']),
});

function normalizeHeaders(headers, provider = 'anthropic') {
  const allowed = provider === 'anthropic' ? ALLOWED_UPSTREAM_HEADERS : EXTRA_HEADER_ALLOW[provider];
  const normalized = {};
  for (const [key, value] of Object.entries(headers || {})) {
    if (value == null) continue;
    const normalizedKey = String(key).toLowerCase();
    if (!allowed.has(normalizedKey)) continue;
    normalized[normalizedKey] = String(value);
  }
  normalized['content-type'] = 'application/json';
  return normalized;
}

function isPlaceholderValue(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed === SHARED_KEY_PLACEHOLDER
    || trimmed === `Bearer ${SHARED_KEY_PLACEHOLDER}`;
}

function stripPlaceholderAuth(headers) {
  const next = { ...headers };
  if (isPlaceholderValue(next['x-api-key'])) delete next['x-api-key'];
  if (isPlaceholderValue(next.authorization)) delete next.authorization;
  return next;
}

function hasAuth(headers) {
  return Boolean(headers['x-api-key'] || headers.authorization);
}

function getRedisConfig() {
  const config = readKvConfig();
  return hasKv(config) ? config : null;
}

async function redisCommand(command, ...parts) {
  const config = getRedisConfig();
  if (!config) return null;

  const { ok, status, payload, payloadError } = await kvCommand(config, command, parts);
  if (!ok) throw new Error(`Rate limit store returned ${status}`);
  if (payloadError) throw payloadError;
  return payload?.result;
}

function incrementMemoryWindow(map, key, windowMs) {
  const now = Date.now();
  let entry = map.get(key);
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + windowMs };
    map.set(key, entry);
  }
  entry.count += 1;
  pruneMap(map, now);
  return {
    count: entry.count,
    resetAt: entry.resetAt,
    store: 'memory',
  };
}

async function incrementPersistentWindow(namespace, key, windowMs) {
  const redisKey = `plb:${namespace}:${key}`;
  const count = Number(await redisCommand('incr', redisKey));
  let ttlMs = Number(await redisCommand('pttl', redisKey));

  if (!Number.isFinite(ttlMs) || ttlMs < 0) {
    await redisCommand('pexpire', redisKey, windowMs);
    ttlMs = windowMs;
  }

  return {
    count,
    resetAt: Date.now() + Math.max(0, ttlMs),
    store: 'kv',
  };
}

async function incrementWindow(namespace, key, windowMs, memoryMap, { requirePersistent = false } = {}) {
  if (getRedisConfig()) {
    try {
      return await incrementPersistentWindow(namespace, key, windowMs);
    } catch (error) {
      console.warn(`[proxy] persistent rate limit unavailable for ${namespace}: ${error.message}`);
      if (requirePersistent) throw error;
    }
  }

  if (requirePersistent) {
    throw new Error(`Persistent rate limiting is required for ${namespace}.`);
  }

  return incrementMemoryWindow(memoryMap, key, windowMs);
}

async function transactBudget({ keys, amount, limits }) {
  const requirePersistent = process.env.NODE_ENV === 'production';
  const config = getRedisConfig();
  if (config) {
    // POST keeps the script and counter keys out of URL logs. One EVAL checks
    // limits and writes all counters, with no refund/rollback round trip.
    const { ok, status, payload: data, payloadError } = await kvJsonCommand(config, [
      'EVAL', BUDGET_TRANSACTION_SCRIPT, keys.length,
      ...keys.map(({ key }) => `plb:budget:${key}`),
      amount, limits ? 'reserve' : 'settle', limits?.cycle ?? 0,
      limits?.days ?? 1, limits?.owner ? 1 : 0, limits?.ip ?? 0, limits?.anonymous ?? 0,
      ...keys.map(({ ttlMs }) => ttlMs),
    ]);
    if (!ok) throw new Error(`Budget store returned ${status}`);
    if (payloadError) throw payloadError;
    if (data.error || !Array.isArray(data.result) || data.result.length !== 1
      || ![0, 1, 2, 3, 4].includes(data.result[0])) {
      throw new Error('Budget store returned an invalid transaction result');
    }
    return data.result[0];
  }
  if (requirePersistent) throw new Error('Persistent budget metering is required.');

  const now = Date.now();
  const totals = keys.map(({ key }) => {
    const entry = budgetTotals.get(key);
    return (entry && now < entry.resetAt ? entry.count : 0) + amount;
  });
  const scope = budgetRefusalScope(totals, limits);
  if (scope) return scope;
  keys.forEach(({ key, ttlMs }, index) => {
    budgetTotals.set(key, { count: totals[index], resetAt: now + ttlMs });
  });
  pruneMap(budgetTotals, now);
  return 0;
}

async function getBurstState(ip) {
  const limit = getBurstLimit();
  if (limit <= 0) {
    return { limited: false, remaining: null, resetAt: null, store: getRedisConfig() ? 'kv' : 'memory' };
  }

  const state = await incrementWindow('burst', ip, BURST_WINDOW_MS, burstHits);
  return {
    limit,
    limited: state.count > limit,
    remaining: Math.max(0, limit - state.count),
    resetAt: state.resetAt,
    store: state.store,
  };
}

async function getDemoState(callerKey) {
  const limit = getDemoDailyLimit();
  if (limit <= 0) {
    return { limited: false, remaining: null, resetAt: null, store: getRedisConfig() ? 'kv' : 'memory' };
  }

  const state = await incrementWindow('demo', callerKey, DEMO_WINDOW_MS, demoHits, {
    requirePersistent: process.env.NODE_ENV === 'production',
  });
  return {
    limit,
    limited: state.count > limit,
    remaining: Math.max(0, limit - state.count),
    resetAt: state.resetAt,
    store: state.store,
  };
}

// With `anonymous`, the smaller count that callers without an account share, so
// traffic from many addresses cannot use up the runs accounts rely on.
async function getGlobalDemoState({ anonymous = false } = {}) {
  const limit = anonymous
    ? Math.ceil((getGlobalDailyLimit() * readAnonymousPercent()) / 100)
    : getGlobalDailyLimit();
  if (limit <= 0) {
    return { limited: false, remaining: null, resetAt: null, store: getRedisConfig() ? 'kv' : 'memory' };
  }

  const state = await incrementWindow('global-demo', anonymous ? 'anonymous' : 'shared-key', DEMO_WINDOW_MS, globalDemoHits, {
    requirePersistent: process.env.NODE_ENV === 'production',
  });
  return {
    limit,
    limited: state.count > limit,
    remaining: Math.max(0, limit - state.count),
    resetAt: state.resetAt,
    store: state.store,
  };
}

function toIsoOrNull(resetAt) {
  return resetAt ? new Date(resetAt).toISOString() : null;
}

function getServerKey(host) {
  if (host === SUPPORTED_HOST) return process.env.ANTHROPIC_API_KEY || '';
  return '';
}

// Anthropic keeps validateTargetUrl. Any other host is an extra provider, or
// the same refusal the Anthropic-only proxy already returned.
function resolveTarget(targetUrl) {
  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    throw new Error('Invalid targetUrl');
  }
  if (
    parsed.origin === SUPPORTED_ORIGIN
    && parsed.pathname === SUPPORTED_PATH
    && !parsed.username
    && !parsed.password
    && !parsed.search
    && !parsed.hash
  ) {
    return { provider: 'anthropic', url: parsed, model: '' };
  }
  if (parsed.origin === SUPPORTED_ORIGIN || parsed.hostname === SUPPORTED_HOST) {
    throw new Error('Hosted Prompt Lab only supports the Anthropic Messages endpoint.');
  }
  const extra = resolveExtraTarget(parsed);
  if (extra) return extra;
  throw new Error('Hosted Prompt Lab only supports the Anthropic Messages endpoint.');
}

function jsonResponse(body, status, extraHeaders = {}, request = null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeadersForRequest(request),
      ...extraHeaders,
    },
  });
}

function textBlocks(content, label) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) throw new Error(`Hosted demo ${label} must be text.`);
  return content.map((block) => {
    if (block?.type !== 'text' || typeof block.text !== 'string') {
      throw new Error('Hosted demo requests support text content only. Add your own Anthropic key for other content.');
    }
    return { type: 'text', text: block.text };
  });
}

// Rebuilds a shared-key request from the fields the client sends, so cache
// writes, server tools and other paid extras cannot ride on the shared key.
function sharedKeyPayload(payload) {
  const next = {};
  for (const field of SHARED_KEY_BODY_FIELDS) {
    if (Object.hasOwn(payload, field)) next[field] = payload[field];
  }
  if (!Array.isArray(next.messages) || next.messages.length === 0) {
    throw new Error('Hosted demo requests need at least one message.');
  }
  next.messages = next.messages.map((message) => {
    if (message?.role !== 'user' && message?.role !== 'assistant') {
      throw new Error('Hosted demo messages must be user or assistant turns.');
    }
    return { role: message.role, content: textBlocks(message.content, 'messages') };
  });
  if (Object.hasOwn(next, 'system')) next.system = textBlocks(next.system, 'system prompts');
  return next;
}

const HOSTED_SHARED_FALLBACK_MODEL = 'claude-sonnet-5-5';
// Shared-key Fable runs only when the hosted output cap leaves this much room.
const HOSTED_FABLE_MIN_MAX_TOKENS = 8192;
const ENHANCE_SYSTEM_MARKER = 'You are a prompt editor. Rewrite the supplied prompt;';
const HOSTED_LEAN_METADATA_INSTRUCTION = 'Hosted responses have a small output limit. Put the complete enhanced prompt first, then keep the metadata short so the JSON object finishes: variants must be an empty array unless alternatives were explicitly requested; change_summary is one short sentence; changes lists at most 3 short labels; notes and reasoning are each one short sentence; assumptions and reversible_edits list at most 2 short entries each; tags lists at most 3 tags. Do not repeat the enhanced prompt text inside metadata fields.';

// Shared-key enhance requests ask for lean metadata so the transport object
// finishes inside the hosted output cap. Other requests are unchanged.
function leanHostedEnhanceSystem(system) {
  const lean = (text) => (typeof text === 'string' && text.startsWith(ENHANCE_SYSTEM_MARKER) && !text.includes(HOSTED_LEAN_METADATA_INSTRUCTION)
    ? `${text}
${HOSTED_LEAN_METADATA_INSTRUCTION}`
    : text);
  if (Array.isArray(system)) {
    return system.map(block => (block && typeof block === 'object' && typeof block.text === 'string' ? { ...block, text: lean(block.text) } : block));
  }
  return lean(system);
}

function sanitizeAnthropicBody(rawBody, { sharedKey = false } = {}) {
  const serializedBody = typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody);
  const maxInputChars = Math.max(1, getHostedMaxInputChars());
  if (typeof serializedBody !== 'string' || serializedBody.length > maxInputChars) {
    throw new Error(`Provider request body exceeds the hosted ${maxInputChars}-character limit.`);
  }

  let payload;

  try {
    payload = typeof rawBody === 'string' ? JSON.parse(serializedBody) : rawBody;
  } catch {
    throw new Error('Invalid provider request body');
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Invalid provider request body');
  }
  if (sharedKey) payload = sharedKeyPayload(payload);

  const allowedModels = getAllowedModels();
  const defaultModel = allowedModels[0];
  const requestedModel = typeof payload.model === 'string' ? payload.model.trim() : '';
  const requestedMaxTokens = Number(payload.max_tokens);

  if (!allowedModels.length) throw new Error('No priced hosted models are available.');
  if (requestedModel && !allowedModels.includes(requestedModel)) {
    throw new Error('This model is not available for hosted use. Choose a model in Provider Settings.');
  }
  payload.model = requestedModel || defaultModel;
  // Below an 8,192 shared-key output cap, Claude Fable 5.x spends much of the
  // cap thinking, so longer enhance runs stop before the prompt is complete.
  // While the shared-key cap is under HOSTED_FABLE_MIN_MAX_TOKENS, hosted
  // requests that name Fable, or name no model, run on the hosted fallback
  // model instead. At or above it, Fable runs as asked. Fable stays
  // selectable with a personal key either way.
  if (sharedKey && fableAlwaysThinks(payload.model)
    && getHostedMaxTokens(payload.model, true) < HOSTED_FABLE_MIN_MAX_TOKENS
    && allowedModels.includes(HOSTED_SHARED_FALLBACK_MODEL)) {
    payload.model = HOSTED_SHARED_FALLBACK_MODEL;
  }
  if (sharedKey) payload.system = leanHostedEnhanceSystem(payload.system);
  if (anthropicRejectsSamplingParams(payload.model)) {
    delete payload.temperature;
    delete payload.top_p;
    delete payload.top_k;
  }
  const hostedMaxTokens = Math.max(1, getHostedMaxTokens(payload.model, sharedKey));
  payload.max_tokens = Number.isFinite(requestedMaxTokens) && requestedMaxTokens > 0
    ? Math.min(Math.floor(requestedMaxTokens), hostedMaxTokens)
    : hostedMaxTokens;

  // Claude Fable 5.x always thinks, and thinking counts toward max_tokens.
  // Under the shared-key output cap a default (high) effort rewrite can spend
  // the whole cap thinking and return no text, so the run fails with empty
  // content. Low effort keeps thinking short enough to leave room for the
  // answer inside the cap. The client cannot send output_config itself.
  if (sharedKey && fableAlwaysThinks(payload.model)) {
    payload.output_config = { effort: HOSTED_FABLE_EFFORT };
  }

  const body = JSON.stringify(payload);
  return {
    body,
    bodyBytes: new TextEncoder().encode(body).length,
    model: payload.model,
    maxTokens: payload.max_tokens,
  };
}

function resolveAuth(headers, target) {
  const sanitized = stripPlaceholderAuth(normalizeHeaders(headers, target.provider));
  let usingSharedKey = !hasAuth(sanitized);
  if (target.provider === 'gemini') {
    const queryKey = target.url.searchParams.get('key');
    if (queryKey && !isPlaceholderValue(queryKey)) usingSharedKey = false;
  }
  return {
    headers: sanitized,
    usingSharedKey,
  };
}

function geminiUpstream(url, headers, key) {
  const next = new URL(url.toString());
  next.searchParams.delete('key');
  if (!key) throw new Error('Hosted Google Gemini key is not configured.');
  return {
    url: next.toString(),
    headers: { ...headers, 'x-goog-api-key': key },
  };
}

function injectServerKey(target, headers, usingSharedKey) {
  if (target.provider === 'gemini') {
    const queryKey = target.url.searchParams.get('key');
    const key = usingSharedKey
      ? hostedServerKey('gemini')
      : (queryKey && !isPlaceholderValue(queryKey) ? queryKey : '');
    return geminiUpstream(target.url, headers, key);
  }

  if (!usingSharedKey) {
    return { url: target.url.toString(), headers };
  }

  if (target.provider === 'anthropic') {
    const serverKey = getServerKey(target.url.hostname);
    if (!serverKey) throw new Error('Hosted Anthropic key is not configured.');
    return {
      url: target.url.toString(),
      headers: { ...headers, 'x-api-key': serverKey },
    };
  }

  const serverKey = hostedServerKey(target.provider);
  if (!serverKey) throw new Error(`Hosted ${target.provider} key is not configured.`);
  return {
    url: target.url.toString(),
    headers: { ...headers, authorization: `Bearer ${serverKey}` },
  };
}

function budgetRefusalResponse(refusal, request) {
  const resetAt = new Date(refusal.resetAt).toISOString();
  if (refusal.scope === 'ip') {
    // The caller's own share of today's budget: reported as their daily demo window.
    return jsonResponse(
      {
        error: 'Daily hosted demo limit reached. Add your own Anthropic key to keep going.',
        code: LIMIT_CODES.demo,
        reset_at: resetAt,
        demo_remaining: 0,
        demo_reset_at: resetAt,
      },
      429,
      { 'X-Demo-Remaining': '0', 'X-Demo-Reset': resetAt },
      request,
    );
  }
  return jsonResponse(
    {
      error: refusal.scope === 'cycle'
        ? 'Hosted service budget for this billing cycle is used up. Add your own Anthropic key to keep going.'
        : refusal.scope === 'anonymous'
          ? ANONYMOUS_LIMIT_MESSAGE
          : 'Hosted service budget for today is used up. Try again after the reset.',
      code: LIMIT_CODES.budget,
      scope: refusal.scope,
      reset_at: resetAt,
    },
    429,
    refusal.scope === 'day' ? { 'X-Global-Remaining': '0', 'X-Global-Reset': resetAt } : {},
    request,
  );
}

async function settleQuietly(hold, actualMicros) {
  try {
    await hold.settle(actualMicros);
  } catch (error) {
    // The reservation stands, so a failed settle can only overstate spend.
    console.warn(`[proxy] budget settle failed: ${error.message}`);
  }
}

// Passes the stream through untouched and settles the reservation from the
// final reported usage before the response closes. A cancelled stream never
// reaches flush, and a stream that ends without its closing usage settles
// nothing, so in both cases the reservation stands.
function meteredBody(body, hold, rates, provider) {
  const reader = provider === 'openai' || provider === 'openrouter'
    ? createChatSseUsageReader()
    : createSseUsageReader();
  const decoder = new TextDecoder();
  return body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      controller.enqueue(chunk);
      reader.push(decoder.decode(chunk, { stream: true }));
    },
    async flush() {
      reader.push(decoder.decode());
      // Only a complete final usage settles; otherwise the reservation stands.
      const usage = reader.finish();
      if (usage) await settleQuietly(hold, usageCostMicros(rates, usage));
    },
  }));
}

export default async function handler(request) {
  // Same-origin browser GETs omit Origin. This branch only exposes the public
  // priced catalogue; inference POSTs retain the existing origin requirement.
  const publicCatalogue = request.method === 'GET' && !request.headers.get('Origin');
  const corsRejection = publicCatalogue ? null : corsRejectionResponse(request);
  if (corsRejection) return corsRejection;

  if (!isFeatureEnabled('HOSTED_PROXY_ENABLED')) {
    return jsonResponse({ error: 'Hosted proxy is disabled.' }, 503, {}, request);
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeadersForRequest(request, {}, { allowMethods: 'GET, POST, OPTIONS' }),
    });
  }

  if (request.method === 'GET') {
    const allowed = getAllowedModels();
    const models = HOSTED_MODELS.filter(model => allowed.includes(model.id)).map(model => ({
      ...model, input: pricingFor(model.id).input, output: pricingFor(model.id).output,
    }));
    return jsonResponse({
      models,
      providers: buildProviderCapabilities({ anthropicModels: models }),
      freeDailyRuns: getDemoDailyLimit(),
    }, 200, { 'Cache-Control': 'no-store' }, request);
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, {}, request);
  }

  const clientIp =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || request.headers.get('x-real-ip')
    || 'unknown';

  const account = await readHostedAccount(request);
  const owner = Boolean(account?.owner);
  // Daily limits follow the signed-in account, so people sharing an office
  // address do not share one allowance. Without a verified session, the address
  // is all there is. The burst guard below always counts by address.
  const callerKey = account ? `user:${account.userId}` : clientIp;
  const burstState = owner
    ? { limited: false, remaining: null, resetAt: null, store: 'owner' }
    : await getBurstState(clientIp);
  if (burstState.limited) {
    return jsonResponse(
      {
        error: 'Rate limit exceeded. Try again shortly.',
        code: LIMIT_CODES.burst,
        limit: burstState.limit,
        reset_at: toIsoOrNull(burstState.resetAt),
      },
      429,
      {
        'X-RateLimit-Store': burstState.store,
        ...(burstState.resetAt ? { 'X-RateLimit-Reset': new Date(burstState.resetAt).toISOString() } : {}),
      },
      request,
    );
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400, {}, request);
  }

  const { targetUrl, headers = {}, body } = payload || {};

  if (!targetUrl) {
    return jsonResponse({ error: 'Missing targetUrl' }, 400, {}, request);
  }

  let target;
  try {
    target = resolveTarget(targetUrl);
  } catch (error) {
    return jsonResponse({ error: error.message || 'Invalid targetUrl' }, 403, {}, request);
  }

  const auth = resolveAuth(headers, target);

  if (auth.usingSharedKey && target.provider !== 'anthropic' && !hostedServerKey(target.provider)) {
    const provider = hostedProviderById(target.provider);
    return jsonResponse({
      error: `Hosted ${provider.label} is not configured. Add your own API key in Provider Settings.`,
    }, 403, {}, request);
  }

  const sharedKeyEnabled = isFeatureEnabled('HOSTED_SHARED_KEY_ENABLED');
  if (auth.usingSharedKey && !sharedKeyEnabled) {
    return jsonResponse({
      error: 'Hosted shared-key access is disabled. Add your own Anthropic key to continue.',
    }, 403, {}, request);
  }

  let sanitizedBody;
  try {
    sanitizedBody = target.provider === 'anthropic'
      ? sanitizeAnthropicBody(body, { sharedKey: auth.usingSharedKey })
      : shapeExtraBody(body, target, {
        allowedModels: allowedExtraModels(target.provider),
        sharedKey: auth.usingSharedKey,
        maxInputChars: Math.max(1, getHostedMaxInputChars()),
      });
  } catch (error) {
    return jsonResponse({ error: error.message || 'Invalid provider request body' }, 400, {}, request);
  }

  let injected;
  try {
    injected = injectServerKey(target, auth.headers, auth.usingSharedKey);
  } catch (error) {
    return jsonResponse({ error: error.message || 'Hosted provider key is unavailable.' }, 503, {}, request);
  }

  // Dollar budget for the shared key. Owners are metered too, so the cycle
  // total is every shared-key dollar, but only the cycle ceiling holds them.
  let budgetHold = null;
  let budgetRates = null;
  if (auth.usingSharedKey) {
    const budgetConfig = readBudgetConfig();
    if (budgetConfig) {
      budgetRates = pricingFor(sanitizedBody.model);
      if (!budgetRates) {
        return jsonResponse({ error: 'Hosted model has no budget pricing.' }, 503, {}, request);
      }
      try {
        budgetHold = await reserveBudget({
          config: budgetConfig,
          reserve: reservationMicros(budgetRates, {
            bodyBytes: sanitizedBody.bodyBytes,
            maxTokens: sanitizedBody.reserveTokens ?? sanitizedBody.maxTokens,
          }),
          caller: callerKey,
          owner,
          anonymous: !account,
          transact: transactBudget,
        });
      } catch {
        return jsonResponse({
          error: 'Hosted budget protection is unavailable. Try again shortly.',
        }, 503, {}, request);
      }
      if (budgetHold.refused) return budgetRefusalResponse(budgetHold, request);
    } else if (process.env.NODE_ENV === 'production') {
      return jsonResponse({ error: 'Hosted budget is not configured.' }, 503, {}, request);
    }
  }

  // The daily counters only move for a request that will actually be sent
  // upstream: an oversized or malformed body, a missing server key or a budget
  // refusal must not spend one of the caller's few daily demo requests. A
  // count refusal below releases the budget reservation made above. (The burst counter
  // above still counts every attempt; it is the flood guard.)
  let demoState = null;
  let globalDemoState = null;
  let anonymousLimited = false;
  if (auth.usingSharedKey && !owner) {
    try {
      demoState = await getDemoState(callerKey);
    } catch {
      if (budgetHold) await settleQuietly(budgetHold, 0);
      return jsonResponse({
        error: 'Hosted usage protection is unavailable. Try again shortly.',
      }, 503, {}, request);
    }
    if (demoState.limited) {
      if (budgetHold) await settleQuietly(budgetHold, 0);
      return jsonResponse(
        {
          error: 'Daily hosted demo limit reached. Add your own Anthropic key to keep going.',
          code: LIMIT_CODES.demo,
          limit: demoState.limit,
          reset_at: toIsoOrNull(demoState.resetAt),
          demo_remaining: 0,
          demo_reset_at: demoState.resetAt ? new Date(demoState.resetAt).toISOString() : null,
        },
        429,
        {
          'X-Demo-Limit': String(demoState.limit),
          'X-Demo-Remaining': '0',
          'X-RateLimit-Store': demoState.store,
          ...(demoState.resetAt ? { 'X-Demo-Reset': new Date(demoState.resetAt).toISOString() } : {}),
        },
        request,
      );
    }
  }

  if (auth.usingSharedKey) {
    try {
      if (!account && readAnonymousPercent() < 100) globalDemoState = await getGlobalDemoState({ anonymous: true });
      if (!globalDemoState?.limited) globalDemoState = await getGlobalDemoState();
      else anonymousLimited = true;
    } catch {
      if (budgetHold) await settleQuietly(budgetHold, 0);
      return jsonResponse({
        error: 'Hosted global usage protection is unavailable. Try again shortly.',
      }, 503, {}, request);
    }
    if (globalDemoState.limited) {
      if (budgetHold) await settleQuietly(budgetHold, 0);
      return jsonResponse(
        {
          error: anonymousLimited ? ANONYMOUS_LIMIT_MESSAGE : 'Hosted service daily budget reached. Try again after the reset window.',
          code: LIMIT_CODES.global,
          limit: globalDemoState.limit,
          reset_at: toIsoOrNull(globalDemoState.resetAt),
          global_remaining: 0,
          global_reset_at: globalDemoState.resetAt
            ? new Date(globalDemoState.resetAt).toISOString()
            : null,
        },
        429,
        {
          'X-Global-Limit': String(globalDemoState.limit),
          'X-Global-Remaining': '0',
          'X-RateLimit-Store': globalDemoState.store,
          ...(globalDemoState.resetAt
            ? { 'X-Global-Reset': new Date(globalDemoState.resetAt).toISOString() }
            : {}),
        },
        request,
      );
    }
  }

  try {
    const upstream = await fetchWithTimeout(injected.url, {
      method: 'POST',
      headers: injected.headers,
      body: sanitizedBody.body,
      signal: request.signal,
    }, {
      service: target.provider === 'anthropic' ? 'Anthropic' : target.provider,
      timeoutMs: target.provider === 'anthropic'
        ? readBoundedIntEnv('PROMPTLAB_ANTHROPIC_TIMEOUT_MS', PROVIDER_SILENCE_MS, { max: PROVIDER_SILENCE_MS })
        : PROVIDER_SILENCE_MS,
      maxDurationMs: PROVIDER_MAX_DURATION_MS,
    });

    const responseHeaders = {
      'Content-Type': upstream.headers.get('Content-Type') || 'application/json',
      ...corsHeadersForRequest(request),
      'X-Hosted-Provider': target.provider,
      'X-Hosted-Model': sanitizedBody.model,
      'X-Hosted-Max-Tokens': String(sanitizedBody.maxTokens),
      'X-Hosted-Access': owner ? 'owner' : 'standard',
      'X-RateLimit-Store': auth.usingSharedKey
        ? globalDemoState?.store || demoState?.store || burstState.store
        : burstState.store,
    };

    if (auth.usingSharedKey && demoState?.remaining != null) {
      responseHeaders['X-Demo-Limit'] = String(demoState.limit);
      responseHeaders['X-Demo-Remaining'] = String(demoState.remaining);
      if (demoState.resetAt) {
        responseHeaders['X-Demo-Reset'] = new Date(demoState.resetAt).toISOString();
      }
    }

    if (auth.usingSharedKey && globalDemoState?.remaining != null) {
      responseHeaders['X-Global-Limit'] = String(globalDemoState.limit);
      responseHeaders['X-Global-Remaining'] = String(globalDemoState.remaining);
      if (globalDemoState.resetAt) {
        responseHeaders['X-Global-Reset'] = new Date(globalDemoState.resetAt).toISOString();
      }
    }

    if (budgetHold && !upstream.ok) {
      // Anthropic does not bill a refused request.
      await settleQuietly(budgetHold, 0);
    } else if (budgetHold) {
      const streamed = (upstream.headers.get('Content-Type') || '').includes('text/event-stream');
      if (streamed && upstream.body) {
        return new Response(meteredBody(upstream.body, budgetHold, budgetRates, target.provider), {
          status: upstream.status,
          headers: responseHeaders,
        });
      }
      const text = await upstream.text();
      let usage = null;
      try { usage = reportedUsage(target.provider, JSON.parse(text)); } catch { usage = null; }
      if (usage) await settleQuietly(budgetHold, usageCostMicros(budgetRates, usage));
      return new Response(text, { status: upstream.status, headers: responseHeaders });
    }

    if (upstream.body) {
      return new Response(upstream.body, {
        status: upstream.status,
        headers: responseHeaders,
      });
    }

    const responseBody = await upstream.arrayBuffer();
    return new Response(responseBody, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch (error) {
    return jsonResponse(
      { error: error.message || 'Upstream fetch failed' },
      isExternalFetchTimeout(error) ? 504 : 502,
      { 'X-RateLimit-Store': auth.usingSharedKey ? globalDemoState?.store || demoState?.store || burstState.store : burstState.store },
      request,
    );
  }
}
