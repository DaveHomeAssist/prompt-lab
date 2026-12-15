import { activeProviderRoute, getProvider, migrateLegacyDefaults, VALID_PROVIDERS } from './providerRegistry.js';
import { hostedProviderChoice } from './hostedModels.js';
import { PROVIDER_SETTINGS_CHANGED } from './providerSettingsEvents.js';

export const PROVIDER_SETTINGS_KEY = 'pl2-provider-settings';

const DISPLAY_ORDER = Object.freeze(['anthropic', 'openai', 'gemini', 'openrouter', 'ollama']);

function isHostedWeb() {
  return typeof import.meta !== 'undefined' && import.meta.env?.VITE_WEB_MODE === 'true';
}

export function readProviderSettings(storage) {
  try {
    const store = storage || globalThis.localStorage;
    const parsed = JSON.parse(store?.getItem(PROVIDER_SETTINGS_KEY) || 'null');
    return migrateLegacyDefaults(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {});
  } catch {
    return {};
  }
}

/** Providers the current surface can actually call. Hosted web has no Ollama. */
export function providerChoices() {
  const allowed = new Set(isHostedWeb() ? ['anthropic', 'openai', 'gemini', 'openrouter'] : VALID_PROVIDERS);
  return DISPLAY_ORDER.filter(id => allowed.has(id)).map(id => ({ id, label: getProvider(id).label }));
}

export function modelChoicesFor(provider) {
  const descriptor = getProvider(provider);
  const hosted = descriptor.id === 'anthropic' || descriptor.id === 'openai' || descriptor.id === 'gemini' || descriptor.id === 'openrouter';
  const models = [];
  const push = (id, label = id) => {
    const value = String(id || '').trim();
    if (!value || models.some(item => item.id === value)) return;
    models.push({ id: value, label: label || value });
  };
  push(descriptor.defaultModel, descriptor.defaultModel);
  if (hosted) {
    // Known catalogue ids stay selectable alongside a saved custom slug.
    const catalogue = {
      anthropic: ['claude-sonnet-4-6', 'claude-opus-4-6', 'claude-haiku-4-5', 'claude-sonnet-5-5'],
      openai: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1'],
      gemini: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
      openrouter: ['anthropic/claude-sonnet-4.6', 'openai/gpt-4o-mini', 'google/gemini-2.5-flash'],
    };
    (catalogue[descriptor.id] || []).forEach(id => push(id));
  }
  return models;
}

export function readProviderChoice(storage) {
  const settings = readProviderSettings(storage);
  const requested = isHostedWeb() ? hostedProviderChoice(settings.provider) : settings.provider;
  const route = activeProviderRoute(requested ? { ...settings, provider: requested } : settings);
  return { provider: route.provider, model: route.model };
}

/**
 * Save the selected provider and its model without dropping keys or the other
 * providers' saved models. Returns the choice that will be used on the next run.
 */
export function writeProviderChoice({ provider, model } = {}, storage) {
  const current = readProviderSettings(storage);
  const requested = isHostedWeb() ? hostedProviderChoice(provider || current.provider) : provider;
  const nextProvider = VALID_PROVIDERS.includes(requested) ? requested : readProviderChoice(storage).provider;
  const descriptor = getProvider(nextProvider);
  const saved = typeof current[descriptor.modelField] === 'string' ? current[descriptor.modelField].trim() : '';
  const explicit = model == null ? '' : String(model).trim();
  const nextModel = explicit || saved || descriptor.defaultModel;
  const next = { ...current, provider: nextProvider, [descriptor.modelField]: nextModel };
  try {
    const store = storage || globalThis.localStorage;
    store?.setItem(PROVIDER_SETTINGS_KEY, JSON.stringify(next));
  } catch { /* The in-memory choice still applies to this session. */ }
  try {
    const set = globalThis.chrome?.storage?.local?.set;
    if (typeof set === 'function') set({ provider: nextProvider, [descriptor.modelField]: nextModel });
  } catch { /* Extension storage is optional in desktop tests. */ }
  try {
    globalThis.window?.dispatchEvent(new Event(PROVIDER_SETTINGS_CHANGED));
  } catch { /* Non-browser callers only need the stored value. */ }
  return { provider: nextProvider, model: nextModel };
}
