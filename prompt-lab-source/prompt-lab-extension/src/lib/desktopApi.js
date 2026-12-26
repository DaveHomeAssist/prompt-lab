import { PROVIDER_SETTINGS_CHANGED } from './providerSettingsEvents.js';
/**
 * Desktop-mode API adapter — thin wrapper around the shared provider layer.
 *
 * Provider settings are read from localStorage (key: pl2-provider-settings).
 * In the desktop app the API keys come from the system keychain instead
 * (./providerKeyStore.js).
 * All provider logic lives in ./providers.js (shared with the extension).
 */
import { callProvider, listOllamaModels as listModels } from './providers.js';
import { DEFAULTS, migrateLegacyDefaults, normalizeProvider } from './providerRegistry.js';
import {
  HOSTED_KEY_FIELDS,
  HOSTED_MODEL_FIELDS,
  hostedProviderById,
  hostedProviderChoice,
} from './hostedModels.js';
import {
  providerKeysManaged,
  providerKeysReady,
  saveWithProviderKeys,
  withProviderKeys,
} from './providerKeyStore.js';
import { createProxyFetch } from './proxyFetch.js';
import { clearHostedQuota } from './hostedQuota.js';
import { diagnostics, registerDiagnosticSource } from './diagnostics.js';
registerDiagnosticSource(import.meta.url);

const SETTINGS_KEY = 'pl2-provider-settings';
export const HOSTED_KEY_PLACEHOLDER = '__plb_hosted_shared_key__';

const IS_WEB = typeof import.meta !== 'undefined'
  && import.meta.env?.VITE_WEB_MODE === 'true';

function getFetchImpl(provider) {
  if (!IS_WEB || provider === 'ollama') return globalThis.fetch;
  return createProxyFetch();
}

function normalizeHostedSettings(settings = {}) {
  if (!IS_WEB) return settings;
  const provider = hostedProviderChoice(settings.provider);
  const field = HOSTED_MODEL_FIELDS[provider] || HOSTED_MODEL_FIELDS.anthropic;
  const fallback = hostedProviderById(provider)?.defaultModel || DEFAULTS[field] || DEFAULTS.anthropicModel;
  return {
    ...settings,
    provider,
    [field]: settings[field] || fallback,
  };
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return normalizeHostedSettings(migrateLegacyDefaults(withProviderKeys(parsed)));
  } catch {
    return normalizeHostedSettings(withProviderKeys({}));
  }
}

/** Load settings once the desktop keychain has answered. */
export async function loadSettingsReady() {
  await providerKeysReady();
  return loadSettings();
}

/** Returns a promise in the desktop app, which rejects if the keychain refuses the keys. */
export function saveSettings(settings) {
  if (providerKeysManaged()) {
    return saveWithProviderKeys(settings).then(({ refused, message }) => {
      settingsSaved();
      if (refused) throw new Error(message);
    });
  }
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(normalizeHostedSettings(settings)));
  settingsSaved();
  return undefined;
}

function settingsSaved() {
  // A personal key added or removed changes which hosted windows apply.
  clearHostedQuota();
  window.dispatchEvent(new Event(PROVIDER_SETTINGS_CHANGED));
}

/**
 * In web demo mode the proxy injects real keys server-side,
 * but providers.js still checks for a truthy key before calling fetch.
 * Inject a sentinel placeholder so the validation passes — the proxy strips
 * it and injects the shared hosted key only when no personal key is present.
 */
function withDemoKeys(settings, provider) {
  if (!IS_WEB) return settings;
  const s = { ...settings };
  const field = HOSTED_KEY_FIELDS[provider];
  if (field && !s[field]) s[field] = HOSTED_KEY_PLACEHOLDER;
  return s;
}

export async function callModelDirect(payload, { settingsOverride, onChunk, signal } = {}) {
  if (!settingsOverride && providerKeysManaged()) await providerKeysReady();
  const s = normalizeHostedSettings(settingsOverride || loadSettings());
  // A payload-level provider (e.g. an arena column) overrides the settings default.
  // Hosted web stays on a proxied provider. Ollama and unknown ids stay on Anthropic.
  const provider = IS_WEB
    ? hostedProviderChoice(payload?.provider || s.provider)
    : normalizeProvider(payload?.provider || s.provider);
  const finish = diagnostics().begin('model', { provider });
  try {
    const result = await callProvider({
    provider,
    payload,
    settings: withDemoKeys(s, provider),
    fetchImpl: getFetchImpl(provider),
    onChunk,
    signal,
    });
    finish('operation_end');
    return result;
  } catch (error) {
    finish(error?.name === 'AbortError' ? 'operation_cancel' : 'operation_error', { status: typeof error?.status === 'number' ? error.status : undefined });
    throw error;
  }
}

export async function getConfiguredProvidersDirect() {
  await providerKeysReady();
  const s = loadSettings();
  if (IS_WEB) {
    const provider = hostedProviderChoice(s.provider);
    const field = HOSTED_MODEL_FIELDS[provider] || HOSTED_MODEL_FIELDS.anthropic;
    const fallback = hostedProviderById(provider)?.defaultModel || DEFAULTS.anthropicModel;
    return [{ provider, model: s[field] || fallback }];
  }
  const providers = [];
  if (s.apiKey) providers.push({ provider: 'anthropic', model: s.anthropicModel || DEFAULTS.anthropicModel });
  if (s.openaiApiKey) providers.push({ provider: 'openai', model: s.openaiModel || DEFAULTS.openaiModel });
  if (s.geminiApiKey) providers.push({ provider: 'gemini', model: s.geminiModel || DEFAULTS.geminiModel });
  if (s.openrouterApiKey) providers.push({ provider: 'openrouter', model: s.openrouterModel || DEFAULTS.openrouterModel });
  if (s.ollamaBaseUrl) providers.push({ provider: 'ollama', model: s.ollamaModel || DEFAULTS.ollamaModel });
  return providers;
}

export async function listOllamaModelsDirect(baseUrl) {
  if (IS_WEB) {
    return { error: 'Ollama is unavailable in hosted web mode.' };
  }
  try {
    const models = await listModels(baseUrl);
    return { models };
  } catch (e) {
    return { error: e.message || 'Cannot reach Ollama' };
  }
}
