// Dollar budget for the hosted shared Anthropic key.
//
// The shared key draws on a monthly API credit grant, so the real limit is
// money, not request counts. Every shared-key request reserves its worst-case
// cost before it is sent, and settles to the cost Anthropic reports once the
// response finishes. A request whose usage never arrives (client abort,
// upstream timeout) keeps its reservation, so the meter only errs high.
//
// Amounts are integer micro-dollars. A rate of $X per million tokens is
// exactly X micro-dollars per token.

import { estimatedOutputCharge } from '../../shared/outputLimits.js';

const DAY_MS = 24 * 60 * 60_000;
const CACHE_WRITE_5M = 1.25;
const CACHE_WRITE_1H = 2;

// USD per million tokens, checked against
// https://platform.claude.com/docs/en/about-claude/pricing on 2026-10-14.
// `cacheRead` is the cache-hit multiplier on input. `longPrompt` bills a whole
// request at higher rates once its prompt exceeds `aboveTokens`.
export const BUDGET_PRICING = Object.freeze({
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.025 },
  'gpt-6.2-astra': { input: 8, output: 40, cacheRead: 0.1 },
  'gemini-4-carbon': { input: 4, output: 20, cacheRead: 0.05 },
  'anthropic/claude-fable-5.2': { input: 8, output: 40, cacheRead: 0.025 },
  'claude-fable-5-1': { input: 10, output: 50, cacheRead: 0.025 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.05 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.05 },
  'claude-haiku-5-5': {
    input: 0.1, output: 0.5, cacheRead: 0.1,
    longPrompt: { aboveTokens: 100_000, input: 0.5, output: 2.5 },
  },
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.1 },
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.1 },
  'claude-opus-4-7': { input: 5, output: 25, cacheRead: 0.1 },
  'claude-opus-4-6': { input: 5, output: 25, cacheRead: 0.1 },
  'claude-opus-4-5': { input: 5, output: 25, cacheRead: 0.1 },
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-sonnet-4-6': { input: 3, output: 15, cacheRead: 0.1 },
  'claude-sonnet-4-5': { input: 3, output: 15, cacheRead: 0.1 },
  'claude-haiku-4-5': { input: 1, output: 5, cacheRead: 0.1 },
  // Hosted OpenAI and OpenRouter. OpenAI rates match shared/modelPriceEstimates.js
  // (checked 2026-11-17). OpenRouter uses the underlying model's rate; the
  // byte-level reservation stays the high side. cacheRead 0 means a response
  // with no cache tokens adds nothing.
  'gpt-4o-mini': { input: 0.15, output: 0.6, cacheRead: 0 },
  'gpt-4o': { input: 2.5, output: 10, cacheRead: 0 },
  // Gemini 2.5 Flash standard text rates, checked 2026-11-30 at
  // https://ai.google.dev/gemini-api/docs/pricing. Output includes thinking
  // tokens. The same text rates are published for Gemini 3.5 Flash-Lite, which
  // is where gemini-2.5-flash requests are billed from 2026-12-01.
  'gemini-2.5-flash': { input: 0.3, output: 2.5, cacheRead: 0 },
  // Gemini 2.5 Pro, prompts at or under 200k tokens. Longer prompts cost more;
  // the reservation treats every body byte as an input token, which stays above
  // the 200k-token step for the hosted input cap.
  'gemini-2.5-pro': { input: 1.25, output: 10, cacheRead: 0 },
  'openai/gpt-4o-mini': { input: 0.15, output: 0.6, cacheRead: 0 },
});

/** Rates for an exact catalogue id or its dated snapshot; null when unpriced. */
export function pricingFor(model) {
  if (typeof model !== 'string') return null;
  if (Object.hasOwn(BUDGET_PRICING, model)) return BUDGET_PRICING[model];
  const dated = model.match(/^(.+)-\d{8}$/);
  return dated && Object.hasOwn(BUDGET_PRICING, dated[1]) ? BUDGET_PRICING[dated[1]] : null;
}

function readUsd(env, name) {
  const raw = typeof env[name] === 'string' ? env[name].trim() : '';
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.round(value * 1e6) : null;
}

const DEFAULT_ANONYMOUS_PERCENT = 25;

export function readAnonymousPercent(env = process.env) {
  const raw = String(env.HOSTED_ANONYMOUS_SHARE_PERCENT || '').trim();
  return /^\d+$/.test(raw) ? Math.min(100, Math.max(1, Number(raw))) : DEFAULT_ANONYMOUS_PERCENT;
}

/**
 * Budget settings, or null when no cycle budget is configured.
 * HOSTED_CYCLE_BUDGET_USD: shared-key spend allowed per billing cycle.
 * HOSTED_BUDGET_CYCLE_DAY: day of month (UTC, 1 to 28) the cycle starts.
 * HOSTED_IP_DAILY_BUDGET_USD: optional spend one non-owner caller (a signed-in
 *   account, or an address without one) may use per UTC day.
 * HOSTED_ANONYMOUS_SHARE_PERCENT: the part of each day's allowance that all
 *   callers without an account may use together. 100 removes the cap.
 */
export function readBudgetConfig(env = process.env) {
  const cycleBudgetMicros = readUsd(env, 'HOSTED_CYCLE_BUDGET_USD');
  if (cycleBudgetMicros == null) return null;
  const day = Number.parseInt(String(env.HOSTED_BUDGET_CYCLE_DAY || '').trim(), 10);
  return {
    cycleBudgetMicros,
    cycleDay: Number.isInteger(day) ? Math.min(28, Math.max(1, day)) : 1,
    ipDailyMicros: readUsd(env, 'HOSTED_IP_DAILY_BUDGET_USD'),
    anonymousPercent: readAnonymousPercent(env),
  };
}

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

/** The billing cycle and UTC day containing `now`. */
export function budgetWindow(now, cycleDay) {
  const date = new Date(now);
  const year = date.getUTCFullYear();
  let month = date.getUTCMonth();
  if (now < Date.UTC(year, month, cycleDay)) month -= 1;
  const cycleStart = Date.UTC(year, month, cycleDay);
  const cycleEnd = Date.UTC(year, month + 1, cycleDay);
  const dayStart = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return {
    cycleId: isoDay(cycleStart),
    dayId: isoDay(dayStart),
    cycleEnd,
    dayEnd: dayStart + DAY_MS,
    daysRemaining: Math.max(1, Math.ceil((cycleEnd - dayStart) / DAY_MS)),
  };
}

/**
 * Worst-case cost of a text-only request: every body byte billed as an input
 * token (byte-level tokens never cover less than a byte) plus a full max_tokens.
 */
export function reservationMicros(rates, { bodyBytes, maxTokens }) {
  const input = Math.max(rates.input, rates.longPrompt?.input ?? 0);
  const output = Math.max(rates.output, rates.longPrompt?.output ?? 0);
  return Math.ceil(bodyBytes * input + estimatedOutputCharge(output, maxTokens));
}

const count = (value) => (Number.isFinite(value) && value > 0 ? value : 0);

// Validate every counter before writing: Redis scripts isolate commands but
// do not roll back writes if a later command fails. Refusals write nothing.
export const BUDGET_TRANSACTION_SCRIPT = `
local amount = tonumber(ARGV[1])
local totals = {}
for i, key in ipairs(KEYS) do
  local raw = redis.call('GET', key)
  local current = 0
  if raw then current = tonumber(raw) end
  if raw and (not current or current < 0 or current ~= math.floor(current)) then
    return redis.error_reply('Invalid budget counter')
  end
  totals[i] = current + amount
  if totals[i] < 0 or totals[i] > 9007199254740991 then
    return redis.error_reply('Invalid budget adjustment')
  end
end
if ARGV[2] == 'reserve' then
  local cycle = tonumber(ARGV[3])
  local days = tonumber(ARGV[4])
  local owner = ARGV[5] == '1'
  local ip = tonumber(ARGV[6])
  if totals[1] > cycle then return {1} end
  local allowance = math.floor((cycle - (totals[1] - totals[2])) / days)
  if not owner and totals[2] > allowance then return {2} end
  if not owner and ip > 0 and totals[3] > ip then return {3} end
  local anonymous = tonumber(ARGV[7])
  if anonymous > 0 and totals[#KEYS] > math.floor(allowance * anonymous / 100) then return {4} end
end
for i, key in ipairs(KEYS) do
  redis.call('SET', key, string.format('%.0f', totals[i]), 'PX', ARGV[7 + i])
end
return {0}
`;

// The local development store applies the same check before any writes.
export function budgetRefusalScope(totals, limits) {
  if (!limits) return 0;
  const { cycle, days, owner, ip, anonymous } = limits;
  if (totals[0] > cycle) return 1;
  const allowance = Math.floor((cycle - (totals[0] - totals[1])) / days);
  if (!owner && totals[1] > allowance) return 2;
  if (!owner && ip && totals[2] > ip) return 3;
  if (anonymous && totals[totals.length - 1] > Math.floor((allowance * anonymous) / 100)) return 4;
  return 0;
}

/** Cost of one response from the usage Anthropic reports. */
export function usageCostMicros(rates, usage) {
  const input = count(usage?.input_tokens);
  const output = count(usage?.output_tokens);
  const cacheRead = count(usage?.cache_read_input_tokens);
  const cacheWrite = count(usage?.cache_creation_input_tokens);
  const cacheWrite1h = Math.min(cacheWrite, count(usage?.cache_creation?.ephemeral_1h_input_tokens));
  const long = rates.longPrompt && input + cacheRead + cacheWrite > rates.longPrompt.aboveTokens;
  const inRate = long ? rates.longPrompt.input : rates.input;
  const outRate = long ? rates.longPrompt.output : rates.output;
  return Math.ceil(
    input * inRate
    + output * outRate
    + cacheRead * inRate * rates.cacheRead
    + (cacheWrite - cacheWrite1h) * inRate * CACHE_WRITE_5M
    + cacheWrite1h * inRate * CACHE_WRITE_1H,
  );
}

/**
 * Reserve `reserve` against the cycle, today's pace and (for non-owners) the
 * caller's own share. `transact({ keys, amount, limits })` checks limits and adjusts
 * every counter atomically, returning 0 or the refused scope's number.
 * `anonymous` callers also share one slice of today, whose counter comes last.
 * Owners count toward spend but are held only by the cycle ceiling.
 */
export async function reserveBudget({ config, reserve, caller, owner, anonymous = false, now = Date.now(), transact }) {
  const window = budgetWindow(now, config.cycleDay);
  const anonymousShare = anonymous && config.anonymousPercent < 100 ? config.anonymousPercent : 0;
  const ttl = (end) => Math.max(DAY_MS, end - now + 2 * DAY_MS);
  const keys = [
    { key: `cycle:${window.cycleId}`, ttlMs: ttl(window.cycleEnd) },
    { key: `day:${window.dayId}`, ttlMs: ttl(window.dayEnd) },
    ...(!owner && config.ipDailyMicros ? [{ key: `ip:${window.dayId}:${caller}`, ttlMs: ttl(window.dayEnd) }] : []),
    ...(anonymousShare ? [{ key: `anonymous:${window.dayId}`, ttlMs: ttl(window.dayEnd) }] : []),
  ];
  const scope = await transact({ keys, amount: reserve, limits: {
    cycle: config.cycleBudgetMicros, days: window.daysRemaining,
    owner, ip: config.ipDailyMicros, anonymous: anonymousShare,
  } });
  if (scope !== 0) {
    if (![1, 2, 3, 4].includes(scope)) throw new Error('Invalid budget transaction result');
    return { refused: true, scope: ['cycle', 'day', 'ip', 'anonymous'][scope - 1], resetAt: scope === 1 ? window.cycleEnd : window.dayEnd };
  }
  let settled = false;
  return {
    refused: false,
    reserve,
    /** Replace the reservation with the reported cost. Runs at most once. */
    async settle(actualMicros) {
      if (settled) return;
      settled = true;
      const delta = Math.ceil(actualMicros) - reserve;
      if (delta !== 0) await transact({ keys, amount: delta });
    },
  };
}

/**
 * Collects usage from Anthropic Messages SSE text, chunk by chunk. `finish`
 * returns it only once the closing `message_delta` usage arrived: a stream cut
 * short after `message_start` reports too few output tokens to settle on.
 */
export function createSseUsageReader() {
  let buffer = '';
  let usage = null;
  let final = false;
  const readLine = (line) => {
    if (!line.startsWith('data:')) return;
    let event;
    try { event = JSON.parse(line.slice(5).trim()); } catch { return; }
    if (event?.type === 'message_start' && event.message?.usage) usage = { ...event.message.usage };
    else if (event?.type === 'message_delta' && event.usage) {
      usage = { ...(usage || {}), ...event.usage };
      final = true;
    }
  };
  return {
    push(text) {
      buffer += text;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) readLine(line.replace(/\r$/, ''));
    },
    finish() {
      if (buffer) readLine(buffer.replace(/\r$/, ''));
      buffer = '';
      return final ? usage : null;
    },
  };
}

/**
 * Collects usage from an OpenAI-compatible SSE stream. Settles only after a
 * chunk actually carries `usage`, which `stream_options.include_usage` puts on
 * the final event. A stream cut short keeps the reservation.
 */
export function createChatSseUsageReader() {
  let buffer = '';
  let usage = null;
  let final = false;
  const readLine = (line) => {
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    let event;
    try { event = JSON.parse(payload); } catch { return; }
    const reported = event?.usage;
    if (!reported || typeof reported !== 'object') return;
    if (reported.prompt_tokens == null && reported.completion_tokens == null) return;
    usage = {
      input_tokens: reported.prompt_tokens,
      output_tokens: reported.completion_tokens,
    };
    final = true;
  };
  return {
    push(text) {
      buffer += text;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) readLine(line.replace(/\r$/, ''));
    },
    finish() {
      if (buffer) readLine(buffer.replace(/\r$/, ''));
      buffer = '';
      return final ? usage : null;
    },
  };
}
