// Extra hosted providers. Anthropic stays on the path in api/proxy.js.
// A provider is live only when its server env var is set and at least one
// priced catalogue model is allowed. This module never returns key values.

import { readListEnv } from './runtimeSafety.js';
import { pricingFor } from './hostedBudget.js';
import { HOSTED_PROVIDER_CATALOGUE } from '../../prompt-lab-extension/src/lib/hostedModels.js';
import { FLAGSHIP_MODELS, openAiUsesCompletionTokenLimit } from '../../prompt-lab-extension/extension/lib/modelDefaults.js';
import { hostedSharedOutputCap } from '../../shared/outputLimits.js';

const CHAT_ROUTES = Object.freeze({
  openai: Object.freeze({
    origin: 'https://api.openai.com',
    path: '/v1/chat/completions',
    allowEnv: 'HOSTED_ALLOWED_OPENAI_MODELS',
  }),
  openrouter: Object.freeze({
    origin: 'https://openrouter.ai',
    path: '/api/v1/chat/completions',
    allowEnv: 'HOSTED_ALLOWED_OPENROUTER_MODELS',
  }),
});

const GEMINI_ORIGIN = 'https://generativelanguage.googleapis.com';
const GEMINI_PATH = /^\/v1beta\/models\/([A-Za-z0-9._-]+):generateContent$/;
const CHAT_FIELDS = new Set(['model', 'max_tokens', 'max_completion_tokens', 'messages', 'stream', 'temperature', 'stream_options']);
const GEMINI_FIELDS = new Set(['contents', 'systemInstruction', 'generationConfig']);
const CHAT_ROLES = new Set(['system', 'user', 'assistant']);

export function hostedEnvConfigured(name, env = process.env) {
  return typeof env[name] === 'string' && env[name].trim().length > 0;
}

/** The server key for a hosted provider, or '' when it is unset. Never log this. */
export function hostedServerKey(providerId, env = process.env) {
  const entry = catalogueEntry(providerId);
  if (!entry) return '';
  const value = env[entry.envVar];
  return typeof value === 'string' ? value.trim() : '';
}

function catalogueEntry(id) {
  return HOSTED_PROVIDER_CATALOGUE.find(provider => provider.id === id);
}

function pricedModels(providerId, env) {
  const entry = catalogueEntry(providerId);
  const route = providerId === 'gemini'
    ? { allowEnv: 'HOSTED_ALLOWED_GEMINI_MODELS' }
    : CHAT_ROUTES[providerId];
  const fallback = entry.models.map(model => model.id);
  const allowed = readListEnv(route.allowEnv, fallback, { env })
    .filter(id => entry.models.some(model => model.id === id) && pricingFor(id));
  return entry.models
    .filter(model => allowed.includes(model.id))
    .map(model => {
      const rates = pricingFor(model.id);
      return { id: model.id, label: model.label, input: rates.input, output: rates.output };
    });
}

function providerRecord(entry, { live, models, reason, requiresKey = false }) {
  const visible = live || requiresKey ? models : [];
  const defaultModel = visible.some(model => model.id === entry.defaultModel)
    ? entry.defaultModel
    : (visible[0]?.id || entry.defaultModel);
  return {
    id: entry.id,
    label: entry.label,
    live,
    default: entry.id === 'anthropic',
    defaultModel,
    models: visible,
    ...(requiresKey ? { requiresKey: true } : {}),
    ...(live || requiresKey ? {} : { reason }),
  };
}

/** Public capability list. `anthropicModels` is the existing priced catalogue. */
export function buildProviderCapabilities({ anthropicModels, env = process.env }) {
  return HOSTED_PROVIDER_CATALOGUE.map(entry => {
    if (entry.id === 'anthropic') {
      const live = hostedEnvConfigured(entry.envVar, env) && anthropicModels.length > 0;
      return providerRecord(entry, {
        live,
        models: anthropicModels,
        reason: 'Hosted Anthropic is not configured.',
      });
    }
    const configured = hostedEnvConfigured(entry.envVar, env);
    const models = pricedModels(entry.id, env);
    const live = configured && models.length > 0;
    return providerRecord(entry, {
      live,
      models,
      requiresKey: !configured && models.length > 0,
      reason: configured
        ? `Hosted ${entry.label} has no priced models.`
        : `Hosted ${entry.label} is not configured.`,
    });
  });
}

function endpointError(message) {
  const error = new Error(message);
  error.statusCode = 403;
  return error;
}

/**
 * Match a non-Anthropic hosted URL. Returns null when the host is not one of
 * the extra providers, so the caller can keep the existing Anthropic refusal.
 * Authentication and model eligibility are checked after target resolution.
 */
export function resolveExtraTarget(parsed) {
  for (const [id, route] of Object.entries(CHAT_ROUTES)) {
    if (parsed.origin !== route.origin) continue;
    if (parsed.username || parsed.password || parsed.hash || parsed.search || parsed.pathname !== route.path) {
      throw endpointError(`Hosted ${catalogueEntry(id).label} only supports ${route.path}.`);
    }
    return { provider: id, url: parsed, model: '' };
  }

  if (parsed.origin !== GEMINI_ORIGIN) return null;
  const match = GEMINI_PATH.exec(parsed.pathname);
  const queryKeys = [...parsed.searchParams.keys()];
  const keyOnly = queryKeys.length === 0 || (queryKeys.length === 1 && queryKeys[0] === 'key');
  if (!match || !keyOnly || parsed.username || parsed.password || parsed.hash) {
    throw endpointError('Hosted Google Gemini only supports the generateContent endpoint.');
  }
  return { provider: 'gemini', url: parsed, model: match[1] };
}

export function allowedExtraModels(providerId, env = process.env) {
  return pricedModels(providerId, env).map(model => model.id);
}

function readPayload(rawBody, maxInputChars) {
  const serializedBody = typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody);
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
  return payload;
}

function textContent(content, label) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) throw new Error(`Hosted demo ${label} must be text.`);
  return content.map((block) => {
    if (typeof block === 'string') return block;
    if (block?.type === 'text' && typeof block.text === 'string') return block.text;
    throw new Error('Hosted demo requests support text content only. Add your own key for other content.');
  }).join('');
}

function clampTokens(requested, cap) {
  const hostedMaxTokens = Math.max(1, cap);
  return Number.isFinite(requested) && requested > 0
    ? Math.min(Math.floor(requested), hostedMaxTokens)
    : hostedMaxTokens;
}

function chooseModel(requested, allowedModels, fallback) {
  if (!allowedModels.length) throw new Error('No priced hosted models are available.');
  const model = requested || (allowedModels.includes(fallback) ? fallback : allowedModels[0]);
  if (!allowedModels.includes(model)) {
    throw new Error('This model is not available for hosted use. Choose a model in Provider Settings.');
  }
  return model;
}

function finish(payload, maxTokens) {
  const body = JSON.stringify(payload);
  return {
    body,
    bodyBytes: new TextEncoder().encode(body).length,
    model: payload.model,
    maxTokens,
  };
}

function shapeChat(payload, { provider, allowedModels, sharedKey, env }) {
  const source = sharedKey
    ? Object.fromEntries([...CHAT_FIELDS].filter(field => Object.hasOwn(payload, field)).map(field => [field, payload[field]]))
    : { ...payload };
  const requested = typeof source.model === 'string' ? source.model.trim() : '';
  source.model = chooseModel(requested, allowedModels, catalogueEntry(provider).defaultModel);
  const cap = sharedKey
    ? hostedSharedOutputCap(provider, source.model, env.HOSTED_MAX_TOKENS)
    : hostedSharedOutputCap(provider, source.model, String(Number.MAX_SAFE_INTEGER));
  const reasoning = provider === 'openai' && openAiUsesCompletionTokenLimit(source.model);
  const maxTokens = clampTokens(Number(source.max_completion_tokens ?? source.max_tokens), cap);
  delete source.max_tokens;
  delete source.max_completion_tokens;
  source[reasoning ? 'max_completion_tokens' : 'max_tokens'] = maxTokens;
  if (reasoning || source.model === FLAGSHIP_MODELS.openrouter) delete source.temperature;
  if (!sharedKey) return finish(source, maxTokens);

  if (Object.hasOwn(source, 'stream') && typeof source.stream !== 'boolean') {
    throw new Error('Hosted demo stream must be a boolean.');
  }
  if (!Array.isArray(source.messages) || source.messages.length === 0) {
    throw new Error('Hosted demo requests need at least one message.');
  }
  source.messages = source.messages.map((message) => {
    if (!CHAT_ROLES.has(message?.role)) {
      throw new Error('Hosted demo messages must be system, user, or assistant turns.');
    }
    return { role: message.role, content: textContent(message.content, 'messages') };
  });
  if (Object.hasOwn(source, 'temperature') && typeof source.temperature !== 'number') {
    throw new Error('Hosted demo temperature must be a number.');
  }
  if (Object.hasOwn(source, 'stream_options')) {
    const options = source.stream_options;
    const keys = options && typeof options === 'object' && !Array.isArray(options) ? Object.keys(options) : [];
    if (!(source.stream === true && keys.length === 1 && keys[0] === 'include_usage' && options.include_usage === true)) {
      throw new Error('Hosted demo streams can only request usage reporting.');
    }
    source.stream_options = { include_usage: true };
  }
  return finish(source, maxTokens);
}

function geminiTextParts(parts, label) {
  if (!Array.isArray(parts) || parts.length === 0) throw new Error(`Hosted demo ${label} must be text.`);
  return parts.map((part) => {
    if (typeof part?.text !== 'string' || Object.keys(part).some(key => key !== 'text')) {
      throw new Error('Hosted demo requests support text content only. Add your own key for other content.');
    }
    return { text: part.text };
  });
}

function shapeGemini(payload, { model, allowedModels, sharedKey, env }) {
  const chosen = chooseModel(model, allowedModels, catalogueEntry('gemini').defaultModel);
  const cap = sharedKey
    ? hostedSharedOutputCap('gemini', chosen, env.HOSTED_MAX_TOKENS)
    : hostedSharedOutputCap('gemini', chosen, String(Number.MAX_SAFE_INTEGER));
  const source = sharedKey
    ? Object.fromEntries([...GEMINI_FIELDS].filter(field => Object.hasOwn(payload, field)).map(field => [field, payload[field]]))
    : { ...payload };
  const config = source.generationConfig && typeof source.generationConfig === 'object' && !Array.isArray(source.generationConfig)
    ? source.generationConfig
    : {};
  const maxOutputTokens = clampTokens(Number(config.maxOutputTokens), cap);
  if (!sharedKey) {
    source.generationConfig = { ...config, maxOutputTokens };
    const body = JSON.stringify(source);
    return {
      body,
      bodyBytes: new TextEncoder().encode(body).length,
      model: chosen,
      maxTokens: maxOutputTokens,
    };
  }

  if (!Array.isArray(source.contents) || source.contents.length === 0) {
    throw new Error('Hosted demo requests need at least one message.');
  }
  const next = {
    contents: source.contents.map((turn) => {
      if (turn?.role !== 'user' && turn?.role !== 'model') {
        throw new Error('Hosted demo messages must be user or model turns.');
      }
      return { role: turn.role, parts: geminiTextParts(turn.parts, 'messages') };
    }),
    generationConfig: { maxOutputTokens },
  };
  if (typeof config.temperature === 'number') next.generationConfig.temperature = config.temperature;
  else if (Object.hasOwn(config, 'temperature')) throw new Error('Hosted demo temperature must be a number.');
  let thinkingBudget = 0;
  if (config.thinkingConfig && chosen !== FLAGSHIP_MODELS.gemini) {
    const budget = Number(config.thinkingConfig.thinkingBudget);
    if (!Number.isFinite(budget) || budget < 0) throw new Error('Hosted demo thinking budget must be a number.');
    thinkingBudget = Math.min(Math.floor(budget), 1024);
    next.generationConfig.thinkingConfig = { thinkingBudget };
  }
  if (source.systemInstruction) {
    const parts = source.systemInstruction?.parts;
    next.systemInstruction = { parts: geminiTextParts(parts, 'system prompts') };
  }
  const body = JSON.stringify(next);
  return {
    body,
    bodyBytes: new TextEncoder().encode(body).length,
    model: chosen,
    maxTokens: maxOutputTokens,
    // Preserve the extra reservation for the legacy Gemini 2.5 thinking budget.
    reserveTokens: maxOutputTokens + thinkingBudget,
  };
}

export function shapeExtraBody(rawBody, target, { allowedModels, sharedKey, maxInputChars, env = process.env }) {
  const payload = readPayload(rawBody, maxInputChars);
  if (target.provider === 'gemini') {
    return shapeGemini(payload, { model: target.model, allowedModels, sharedKey, env });
  }
  return shapeChat(payload, { provider: target.provider, allowedModels, sharedKey, env });
}

/** Usage in the shape the Anthropic budget meter already prices. */
export function reportedUsage(provider, data) {
  if (!data || typeof data !== 'object') return null;
  if (provider === 'gemini') {
    const meta = data.usageMetadata;
    if (!meta || typeof meta !== 'object') return null;
    const thoughts = Number(meta.thoughtsTokenCount);
    const candidates = Number(meta.candidatesTokenCount);
    const outputTokens = (Number.isFinite(candidates) && candidates > 0 ? candidates : 0)
      + (Number.isFinite(thoughts) && thoughts > 0 ? thoughts : 0);
    return { input_tokens: meta.promptTokenCount, output_tokens: outputTokens };
  }
  if (provider === 'openai' || provider === 'openrouter') {
    const usage = data.usage;
    if (!usage || typeof usage !== 'object') return null;
    return { input_tokens: usage.prompt_tokens, output_tokens: usage.completion_tokens };
  }
  return data.usage ?? null;
}
