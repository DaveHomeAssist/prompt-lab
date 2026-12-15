import { FLAGSHIP_MODELS } from './modelDefaults.js';

export const DEFAULT_PROVIDER = 'anthropic';

export const DEFAULTS = Object.freeze({
  provider: DEFAULT_PROVIDER,
  ollamaBaseUrl: 'http://localhost:11434',
  ollamaModel: 'llama3.2:3b',
  anthropicModel: FLAGSHIP_MODELS.anthropic,
  openaiModel: FLAGSHIP_MODELS.openai,
  geminiModel: FLAGSHIP_MODELS.gemini,
  openrouterModel: FLAGSHIP_MODELS.openrouter,
});

// Before 2026-10 the OpenRouter default was a slug OpenRouter does not list.
// The settings forms pre-fill the default and save whatever the field holds, so
// it can sit in storage as though the user had chosen it. Only a stored value
// that exactly equals it is migrated; every other value is left alone. Keep the
// string exactly as older builds saved it.
export const LEGACY_OPENROUTER_MODEL = 'anthropic/claude-sonnet-4-20250514';

const MODEL_FIELDS = Object.freeze({
  anthropic: 'anthropicModel',
  openai: 'openaiModel',
  gemini: 'geminiModel',
  openrouter: 'openrouterModel',
  ollama: 'ollamaModel',
});

/** The provider the user selected, not the first configured key in registry order. */
export function activeProviderRoute(settings = {}) {
  const requested = typeof settings.provider === 'string' ? settings.provider : '';
  const provider = VALID_PROVIDERS.includes(requested) ? requested : DEFAULT_PROVIDER;
  const field = MODEL_FIELDS[provider] || 'anthropicModel';
  const configured = typeof settings[field] === 'string' ? settings[field].trim() : '';
  return { provider, model: configured || DEFAULTS[field] };
}

export function migrateLegacyDefaults(settings) {
  if (settings?.openrouterModel !== LEGACY_OPENROUTER_MODEL) return settings;
  return { ...settings, openrouterModel: DEFAULTS.openrouterModel };
}

export const VALID_PROVIDERS = Object.freeze([
  'anthropic',
  'ollama',
  'openai',
  'gemini',
  'openrouter',
]);

export const PROVIDER_SETTINGS_KEYS = Object.freeze([
  'provider',
  'apiKey',
  'anthropicModel',
  'ollamaBaseUrl',
  'ollamaModel',
  'openaiApiKey',
  'openaiModel',
  'geminiApiKey',
  'geminiModel',
  'openrouterApiKey',
  'openrouterModel',
]);

export function normalizeProvider(provider) {
  return VALID_PROVIDERS.includes(provider) ? provider : DEFAULT_PROVIDER;
}

const MODEL_FIELD = Object.freeze({
  anthropic: 'anthropicModel',
  ollama: 'ollamaModel',
  openai: 'openaiModel',
  gemini: 'geminiModel',
  openrouter: 'openrouterModel',
});

/** The selected provider and model. Never includes API keys or other secrets. */
export function activeProviderSelection(settings = {}) {
  const provider = normalizeProvider(settings?.provider);
  const field = MODEL_FIELD[provider];
  const model = String(settings?.[field] || DEFAULTS[field] || '').trim() || DEFAULTS[field];
  return { provider, model };
}

export function normalizeBaseUrl(baseUrl, fallback = DEFAULTS.ollamaBaseUrl) {
  const raw = String(baseUrl || fallback).trim();
  return raw.replace(/\/+$/, '');
}

export function anthropicBlocksToText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((block) => (typeof block?.text === 'string' ? block.text : ''))
    .join('');
}

export function toAnthropicMessages(payload) {
  const messages = [];
  for (const msg of payload?.messages || []) {
    if (msg?.role === 'system') continue;
    messages.push({
      role: msg?.role === 'assistant' ? 'assistant' : 'user',
      content: anthropicBlocksToText(msg?.content),
    });
  }
  return messages;
}

// Anthropic dropped sampling params (temperature/top_p/top_k) starting with
// Opus 4.7; Opus 4.8 and Fable 5 / Mythos 5 also reject them with a 400.
// Opus 4.6 and earlier, Sonnet, and Haiku still accept them.
export function anthropicRejectsSamplingParams(model) {
  const id = String(model || '');
  if (/^claude-(fable|mythos)-5\b/.test(id)) return true;
  const opus = id.match(/^claude-opus-4-(\d+)/);
  return Boolean(opus) && Number(opus[1]) >= 7;
}

export function toChatMessages(payload) {
  const out = [];
  if (typeof payload?.system === 'string' && payload.system.trim()) {
    out.push({ role: 'system', content: payload.system });
  }
  for (const msg of payload?.messages || []) {
    const role = ['system', 'assistant', 'user'].includes(msg?.role) ? msg.role : 'user';
    out.push({ role, content: anthropicBlocksToText(msg?.content) });
  }
  return out;
}

export function toGeminiContents(payload) {
  const contents = [];
  for (const msg of payload?.messages || []) {
    contents.push({
      role: msg?.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: anthropicBlocksToText(msg?.content) }],
    });
  }
  return contents;
}
