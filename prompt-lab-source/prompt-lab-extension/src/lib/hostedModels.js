import { FLAGSHIP_MODELS } from '../../extension/lib/modelDefaults.js';

// This is the only hosted model list. Prices stay in the server budget table.
export const HOSTED_DEFAULT_PROVIDER = 'anthropic';
export const HOSTED_DEFAULT_MODEL = FLAGSHIP_MODELS.anthropic;
export const HOSTED_MODELS = Object.freeze([
  { id: HOSTED_DEFAULT_MODEL, label: 'Claude Fable 5.2' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
  { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5' },
  { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
  { id: 'claude-opus-4-6', label: 'Claude Opus 4.6' },
]);

export const HOSTED_PROVIDER_CATALOGUE = Object.freeze([
  Object.freeze({
    id: 'anthropic',
    label: 'Anthropic',
    envVar: 'ANTHROPIC_API_KEY',
    defaultModel: HOSTED_DEFAULT_MODEL,
    models: HOSTED_MODELS,
  }),
  Object.freeze({
    id: 'openai',
    label: 'OpenAI',
    envVar: 'OPENAI_API_KEY',
    defaultModel: FLAGSHIP_MODELS.openai,
    models: Object.freeze([
      Object.freeze({ id: FLAGSHIP_MODELS.openai, label: 'GPT-6.2 Astra' }),
      Object.freeze({ id: 'gpt-4o-mini', label: 'GPT-4o mini' }),
      Object.freeze({ id: 'gpt-4o', label: 'GPT-4o' }),
    ]),
  }),
  Object.freeze({
    id: 'gemini',
    label: 'Google Gemini',
    envVar: 'GEMINI_API_KEY',
    defaultModel: FLAGSHIP_MODELS.gemini,
    models: Object.freeze([
      Object.freeze({ id: FLAGSHIP_MODELS.gemini, label: 'Gemini 4 Carbon' }),
      Object.freeze({ id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' }),
      Object.freeze({ id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' }),
    ]),
  }),
  Object.freeze({
    id: 'openrouter',
    label: 'OpenRouter',
    envVar: 'OPENROUTER_API_KEY',
    defaultModel: FLAGSHIP_MODELS.openrouter,
    models: Object.freeze([
      Object.freeze({ id: FLAGSHIP_MODELS.openrouter, label: 'Claude Fable 5.2' }),
      Object.freeze({ id: 'openai/gpt-4o-mini', label: 'GPT-4o mini' }),
    ]),
  }),
]);

export const HOSTED_PROVIDER_IDS = Object.freeze(HOSTED_PROVIDER_CATALOGUE.map(provider => provider.id));

export const HOSTED_MODEL_FIELDS = Object.freeze({
  anthropic: 'anthropicModel',
  openai: 'openaiModel',
  gemini: 'geminiModel',
  openrouter: 'openrouterModel',
});

export const HOSTED_KEY_FIELDS = Object.freeze({
  anthropic: 'apiKey',
  openai: 'openaiApiKey',
  gemini: 'geminiApiKey',
  openrouter: 'openrouterApiKey',
});

export function hostedProviderById(id) {
  return HOSTED_PROVIDER_CATALOGUE.find(provider => provider.id === id) || null;
}

export function isHostedProviderId(id) {
  return HOSTED_PROVIDER_IDS.includes(id);
}

/** A hosted provider id, or Anthropic when the value is missing or not hosted. */
export function hostedProviderChoice(provider) {
  return isHostedProviderId(provider) ? provider : HOSTED_DEFAULT_PROVIDER;
}

/**
 * Live providers are the only ones the picker offers. A catalogue without a
 * `providers` list is the older Anthropic-only response.
 */
export function splitHostedProviders(data) {
  if (Array.isArray(data?.providers)) {
    const providers = data.providers.filter(provider => provider && typeof provider.id === 'string');
    return {
      live: providers.filter(provider => (provider.live === true || provider.requiresKey === true) && Array.isArray(provider.models) && provider.models.length > 0),
      unavailable: providers.filter(provider => provider.live !== true && provider.requiresKey !== true),
    };
  }
  const models = Array.isArray(data?.models) ? data.models : [];
  if (!models.length) return { live: [], unavailable: [] };
  return {
    live: [{
      id: HOSTED_DEFAULT_PROVIDER,
      label: 'Anthropic',
      live: true,
      default: true,
      defaultModel: HOSTED_DEFAULT_MODEL,
      models,
    }],
    unavailable: [],
  };
}

/** A saved model when it is listed, otherwise a default that is actually listed. */
export function hostedListedModel(entry, current) {
  const models = Array.isArray(entry?.models) ? entry.models : [];
  if (current && models.some(model => model.id === current)) return current;
  if (entry?.defaultModel && models.some(model => model.id === entry.defaultModel)) return entry.defaultModel;
  return models[0]?.id || current || '';
}

/** Keep a saved hosted provider when it is live. Otherwise return to Anthropic. */
export function applyHostedCatalogue(settings, data) {
  const current = settings && typeof settings === 'object' ? settings : {};
  const provider = hostedProviderChoice(current.provider);
  if (!data) return { ...current, provider };
  const { live } = splitHostedProviders(data);
  const selected = live.some(entry => entry.id === provider)
    ? provider
    : (live.some(entry => entry.id === HOSTED_DEFAULT_PROVIDER)
      ? HOSTED_DEFAULT_PROVIDER
      : (live[0]?.id || HOSTED_DEFAULT_PROVIDER));
  const entry = live.find(candidate => candidate.id === selected) || null;
  const field = HOSTED_MODEL_FIELDS[selected] || HOSTED_MODEL_FIELDS.anthropic;
  const configured = typeof current[field] === 'string' ? current[field].trim() : '';
  const nextModel = hostedListedModel(entry, configured);
  return {
    ...current,
    provider: selected,
    [field]: nextModel || current[field],
  };
}

async function readCatalogue(signal) {
  const response = await fetch('/api/proxy', { signal, cache: 'no-store' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Hosted models are unavailable.');
  if (!Array.isArray(data.models) || !data.models.length) throw new Error('No hosted models are available.');
  return data;
}

export async function loadHostedModels(signal) {
  const data = await readCatalogue(signal);
  return data.models;
}

export async function loadHostedCatalogue(signal) {
  return readCatalogue(signal);
}
