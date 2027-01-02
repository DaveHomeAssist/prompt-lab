import { needsReasoningTestBudget } from '../extension/lib/modelDefaults.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Ic from './icons';
import { DEFAULTS, getOllamaEndpoint, OLLAMA_ENDPOINTS } from './lib/providerRegistry.js';
import useDialogA11y from './hooks/useDialogA11y.js';
import HostedQuotaBadge from './HostedQuotaBadge.jsx';
import {
  HOSTED_KEY_FIELDS,
  HOSTED_MODEL_FIELDS,
  applyHostedCatalogue,
  hostedListedModel,
  loadHostedCatalogue,
  splitHostedProviders,
} from './lib/hostedModels.js';
import {
  isExtension,
  listOllamaModels,
  loadProviderSettings,
  saveProviderSettings,
  testProviderConnection,
} from './lib/platform.js';
import { isDesktopAppSurface } from './lib/billing.js';
import {
  defaultHighlightAccelerator,
  formatHighlightAccelerator,
  isMacPlatform,
  parseHighlightAccelerator,
  readHighlightSettings,
  writeHighlightSettings,
} from './lib/highlight/shortcutSettings.js';

const IS_WEB = typeof import.meta !== 'undefined'
  && import.meta.env?.VITE_WEB_MODE === 'true';

const DEFAULT_SETTINGS = {
  provider: 'anthropic',
  apiKey: '',
  anthropicModel: DEFAULTS.anthropicModel,
  openaiApiKey: '',
  openaiModel: DEFAULTS.openaiModel,
  geminiApiKey: '',
  geminiModel: DEFAULTS.geminiModel,
  openrouterApiKey: '',
  openrouterModel: DEFAULTS.openrouterModel,
  ollamaBaseUrl: DEFAULTS.ollamaBaseUrl,
  ollamaModel: DEFAULTS.ollamaModel,
};

export default function DesktopSettingsModal({ show, onClose, m, colorMode, notify }) {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [ollamaModels, setOllamaModels] = useState([]);
  const [ollamaStatus, setOllamaStatus] = useState('');
  const [ollamaStatusType, setOllamaStatusType] = useState('neutral');
  const [connectionStatus, setConnectionStatus] = useState('');
  const [connectionStatusType, setConnectionStatusType] = useState('neutral');
  const [isRefreshingModels, setIsRefreshingModels] = useState(false);
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [hostedCatalogue, setHostedCatalogue] = useState(null);
  const [hostedModelsError, setHostedModelsError] = useState('');
  // The form takes no input until the stored settings are in it. A late load
  // would undo a choice, and an early Save would write defaults over stored keys.
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const desktopSurface = isDesktopAppSurface();
  const [highlightEnabled, setHighlightEnabled] = useState(true);
  const [highlightAccelerator, setHighlightAccelerator] = useState('');
  const [highlightMessage, setHighlightMessage] = useState('');
  const [highlightTone, setHighlightTone] = useState('neutral');
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const hostedCatalogueRef = useRef(null);
  hostedCatalogueRef.current = hostedCatalogue;
  const closeDialog = useCallback(() => closeRef.current?.(), []);
  const dialogRef = useDialogA11y({
    open: !isExtension && Boolean(show),
    onClose: closeDialog,
  });

  const inputClass = `min-h-11 w-full px-3 py-2 rounded-lg border text-sm ${m.input} ${m.border} ${m.text}`;
  const buttonClass = `min-h-11 px-4 py-2 rounded-lg text-sm font-medium ${m.btn} ${m.textAlt}`;
  const isHostedWeb = !isExtension && IS_WEB;
  const hostedSplit = useMemo(() => splitHostedProviders(hostedCatalogue), [hostedCatalogue]);
  const hostedModelField = HOSTED_MODEL_FIELDS[settings.provider] || HOSTED_MODEL_FIELDS.anthropic;
  const hostedKeyField = HOSTED_KEY_FIELDS[settings.provider] || HOSTED_KEY_FIELDS.anthropic;
  const hostedProvider = hostedSplit.live.find(provider => provider.id === settings.provider);
  const hostedModels = hostedProvider?.models || [];
  const hostedSelectionAvailable = hostedModels.some(model => model.id === settings[hostedModelField]);
  const missingHostedKey = hostedProvider?.requiresKey && !settings[hostedKeyField]?.trim();

  useEffect(() => {
    if (!show || !desktopSurface) return;
    const settings = readHighlightSettings();
    setHighlightEnabled(settings.enabled);
    setHighlightAccelerator(formatHighlightAccelerator(settings.accelerator));
    setHighlightMessage('');
    setHighlightTone('neutral');
  }, [show, desktopSurface]);

  useEffect(() => {
    if (!show || !isHostedWeb) return;
    const controller = new AbortController();
    setHostedCatalogue(null);
    setHostedModelsError('');
    loadHostedCatalogue(controller.signal).then(catalogue => {
      if (!controller.signal.aborted) setHostedCatalogue(catalogue);
    }).catch(error => {
      if (!controller.signal.aborted) setHostedModelsError(error.message);
    });
    return () => controller.abort();
  }, [show, isHostedWeb]);

  useEffect(() => {
    if (!show) return;
    let cancelled = false;
    setConnectionStatus('');
    setConnectionStatusType('neutral');
    setOllamaStatus('');
    setOllamaStatusType('neutral');
    setOllamaModels([]);
    loadProviderSettings()
      .then((stored) => {
        if (!cancelled) {
          const nextSettings = {
            ...DEFAULT_SETTINGS,
            ...(stored && typeof stored === 'object' ? stored : {}),
          };
          setSettings(isHostedWeb ? applyHostedCatalogue(nextSettings, hostedCatalogueRef.current) : nextSettings);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSettings(isHostedWeb ? applyHostedCatalogue(DEFAULT_SETTINGS, hostedCatalogueRef.current) : DEFAULT_SETTINGS);
        }
      })
      .finally(() => { if (!cancelled) setSettingsLoaded(true); });
    return () => {
      cancelled = true;
      setSettingsLoaded(false);
    };
  }, [isHostedWeb, show]);

  useEffect(() => {
    if (!show || !isHostedWeb || !hostedCatalogue) return;
    setSettings(prev => applyHostedCatalogue(prev, hostedCatalogue));
  }, [hostedCatalogue, isHostedWeb, show]);

  const currentModel = useMemo(() => {
    switch (settings.provider) {
      case 'openai':
        return settings.openaiModel || DEFAULT_SETTINGS.openaiModel;
      case 'gemini':
        return settings.geminiModel || DEFAULT_SETTINGS.geminiModel;
      case 'openrouter':
        return settings.openrouterModel || DEFAULT_SETTINGS.openrouterModel;
      case 'ollama':
        return settings.ollamaModel || DEFAULT_SETTINGS.ollamaModel;
      case 'anthropic':
      default:
        return settings.anthropicModel || DEFAULT_SETTINGS.anthropicModel;
    }
  }, [settings]);

  const ollamaEndpoint = useMemo(
    () => getOllamaEndpoint(settings.ollamaBaseUrl),
    [settings.ollamaBaseUrl],
  );

  if (isExtension || !show) return null;

  function updateSetting(key, value) {
    setSettings(prev => ({ ...prev, [key]: value }));
  }

  function selectHostedProvider(providerId) {
    const entry = hostedSplit.live.find(provider => provider.id === providerId);
    if (!entry) return;
    const field = HOSTED_MODEL_FIELDS[providerId] || HOSTED_MODEL_FIELDS.anthropic;
    setSettings(prev => {
      const current = typeof prev[field] === 'string' ? prev[field] : '';
      return {
        ...prev,
        provider: providerId,
        [field]: hostedListedModel(entry, current),
      };
    });
  }

  async function applyHighlight(nextEnabled, nextAccelerator) {
    const mac = isMacPlatform(globalThis.navigator?.platform);
    const parsed = parseHighlightAccelerator(nextAccelerator, { mac });
    if (!parsed.ok) {
      setHighlightMessage(parsed.error);
      setHighlightTone('error');
      return;
    }
    const saved = writeHighlightSettings({ enabled: nextEnabled, accelerator: parsed.accelerator });
    if (!saved.ok) {
      setHighlightMessage(saved.error || 'The shortcut could not be saved.');
      setHighlightTone('error');
      return;
    }
    try {
      await globalThis.PromptLabHighlightNative?.configure?.({
        enabled: saved.value.enabled,
        accelerator: saved.value.accelerator,
      });
      setHighlightAccelerator(formatHighlightAccelerator(saved.value.accelerator));
      setHighlightMessage(saved.value.enabled
        ? `Shortcut ${formatHighlightAccelerator(saved.value.accelerator)} is on.`
        : 'Highlight shortcut is off.');
      setHighlightTone('success');
    } catch (error) {
      setHighlightMessage(error?.message || 'The shortcut could not be registered.');
      setHighlightTone('error');
    }
  }

  async function handleSave() {
    if (isHostedWeb && (!hostedSelectionAvailable || missingHostedKey)) return;
    try {
      await saveProviderSettings(settings);
      setConnectionStatus('Settings saved.');
      setConnectionStatusType('success');
      notify?.('Provider settings saved');
    } catch (error) {
      setConnectionStatus(error?.message || 'Failed to save settings.');
      setConnectionStatusType('error');
    }
  }

  function ollamaEndpointLabel(baseUrl) {
    return getOllamaEndpoint(baseUrl) ? 'this computer' : 'custom Ollama server';
  }

  async function fetchAndApplyOllamaModels(baseUrl) {
    const resolvedBaseUrl = baseUrl || DEFAULT_SETTINGS.ollamaBaseUrl;
    const models = await listOllamaModels(resolvedBaseUrl);
    setOllamaModels(models);
    const modelNames = models.map((model) => model.name);
    if (modelNames.length > 0 && !modelNames.includes(settings.ollamaModel)) {
      updateSetting('ollamaModel', modelNames[0]);
    }
    const target = ollamaEndpointLabel(resolvedBaseUrl);
    if (modelNames.length === 0) {
      setOllamaStatus(`Ollama is running on ${target}, but no models are installed.`);
      setOllamaStatusType('warning');
    } else {
      setOllamaStatus(`${modelNames.length} model${modelNames.length === 1 ? '' : 's'} found on ${target}`);
      setOllamaStatusType('success');
    }
    return models;
  }

  async function refreshOllamaModels(baseUrl) {
    setIsRefreshingModels(true);
    setOllamaStatus('');
    setOllamaStatusType('neutral');
    try {
      await fetchAndApplyOllamaModels(baseUrl);
    } catch (error) {
      setOllamaModels([]);
      setOllamaStatus(error?.message || 'Failed to load models');
      setOllamaStatusType('error');
    } finally {
      setIsRefreshingModels(false);
    }
  }

  function handleOllamaEndpointChange(endpointId) {
    if (endpointId === 'custom') {
      updateSetting('ollamaBaseUrl', '');
      setOllamaModels([]);
      setOllamaStatus('Enter the Ollama server URL, then refresh models.');
      setOllamaStatusType('neutral');
      return;
    }
    const endpoint = OLLAMA_ENDPOINTS.find((candidate) => candidate.id === endpointId);
    if (!endpoint) return;
    updateSetting('ollamaBaseUrl', endpoint.baseUrl);
    setOllamaModels([]);
    void refreshOllamaModels(endpoint.baseUrl);
  }

  async function handleTestConnection() {
    setIsTestingConnection(true);
    setConnectionStatus('');
    setConnectionStatusType('neutral');
    try {
      let model = currentModel;
      let settingsForTest = settings;
      if (settings.provider === 'ollama') {
        const models = await fetchAndApplyOllamaModels(settings.ollamaBaseUrl);
        if (models.length === 0) {
          throw new Error(`No models are installed on ${ollamaEndpointLabel(settings.ollamaBaseUrl)}. Pull a model, then refresh.`);
        }
        const names = models.map((candidate) => candidate.name);
        model = names.includes(settings.ollamaModel) ? settings.ollamaModel : names[0];
        settingsForTest = { ...settings, ollamaModel: model };
        if (model !== settings.ollamaModel) updateSetting('ollamaModel', model);
      }
      await testProviderConnection({
        model,
        max_tokens: needsReasoningTestBudget(model) ? 2048 : 10,
        messages: [{ role: 'user', content: 'Say "ok"' }],
      }, settingsForTest);
      setConnectionStatus(settings.provider === 'ollama'
        ? `Connected to ${ollamaEndpointLabel(settings.ollamaBaseUrl)}.`
        : 'Connected!');
      setConnectionStatusType('success');
    } catch (error) {
      setConnectionStatus(error?.message || 'Connection failed.');
      setConnectionStatusType('error');
    } finally {
      setIsTestingConnection(false);
    }
  }

  const statusClass = connectionStatusType === 'success'
    ? 'text-emerald-400'
    : connectionStatusType === 'error'
      ? 'text-red-400'
      : m.textMuted;

  const ollamaStatusClass = ollamaStatusType === 'success'
    ? 'text-emerald-400'
    : ollamaStatusType === 'error'
      ? 'text-red-400'
      : ollamaStatusType === 'warning'
        ? 'text-amber-400'
      : m.textMuted;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4"
      onClick={closeDialog}
    >
      <div
        ref={dialogRef}
        className={`w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border p-5 shadow-2xl ${m.bg} ${m.border} ${m.text}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="provider-settings-title"
        aria-describedby="provider-settings-description"
        tabIndex={-1}
        onClick={event => event.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="provider-settings-title" className={`text-base font-semibold ${m.text}`}>Provider Settings</h2>
          <button
            type="button"
            onClick={closeDialog}
            className={`min-h-11 min-w-11 rounded-lg p-2 ${m.btn} ${m.textAlt}`}
            aria-label="Close provider settings"
          >
            <Ic n="X" size={15} />
          </button>
        </div>
        <p id="provider-settings-description" className="sr-only">
          Configure the model provider and test its connection. API keys are stored using the current Prompt Lab platform settings.
        </p>

        <fieldset disabled={!settingsLoaded} aria-busy={!settingsLoaded} className="min-w-0 space-y-4">
          {isHostedWeb ? (
            <>
              <div className={`space-y-2 rounded-xl border p-3 ${m.border} ${m.btn}`}>
                <p className={`text-sm font-semibold ${m.text}`}>Hosted access</p>
                <p className={`text-xs ${m.textMuted}`}>
                  Choose an API provider and model. Providers without a shared key require your own API key.
                  Prompt Lab applies usage and spending limits to shared keys.
                </p>
                <HostedQuotaBadge m={m} colorMode={colorMode} />
              </div>
              <label className="block space-y-1">
                <span className={`text-xs font-medium uppercase tracking-wide ${m.textMuted}`}>Provider</span>
                <select
                  value={hostedSplit.live.some(provider => provider.id === settings.provider) ? settings.provider : ''}
                  onChange={event => selectHostedProvider(event.target.value)}
                  disabled={!hostedSplit.live.length}
                  className={inputClass}
                >
                  {hostedSplit.live.map(provider => (
                    <option key={provider.id} value={provider.id}>
                      {provider.default ? `${provider.label} (hosted default)` : provider.label}
                    </option>
                  ))}
                </select>
              </label>
              {hostedSplit.unavailable.map(provider => (
                <p key={provider.id} role="status" className={`text-xs ${m.textMuted}`}>
                  {provider.reason || `${provider.label} is not available for hosted use.`}
                </p>
              ))}
              <label className="block space-y-1">
                <span className={`text-xs font-medium uppercase tracking-wide ${m.textMuted}`}>
                  {hostedProvider?.requiresKey ? 'Personal API Key (required)' : 'Personal API Key (optional)'}
                </span>
                <input
                  type="password"
                  placeholder={hostedProvider?.requiresKey ? 'Enter a provider API key' : 'Optional personal override'}
                  value={settings[hostedKeyField] || ''}
                  onChange={event => updateSetting(hostedKeyField, event.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="block space-y-1">
                <span className={`text-xs font-medium uppercase tracking-wide ${m.textMuted}`}>Model</span>
                <select
                  value={settings[hostedModelField] || ''}
                  onChange={event => updateSetting(hostedModelField, event.target.value)}
                  disabled={!hostedModels.length}
                  className={inputClass}
                >
                  {!hostedSelectionAvailable && settings[hostedModelField] && <option value={settings[hostedModelField]} disabled>
                    {settings[hostedModelField]} (unavailable)
                  </option>}
                  {hostedModels.map(model => <option key={model.id} value={model.id}>
                    {model.label} · ${model.input} input / ${model.output} output
                  </option>)}
                </select>
              </label>
              <p className={`text-xs ${m.textMuted}`}>
                Prices shown are base USD rates per million tokens. Cache and large-context rates may differ.
                {' '}Save to use this model for your next run. Your choice stays in this browser.
              </p>
              {hostedModelsError && <p role="alert">{hostedModelsError} Reopen settings to retry.</p>}
              {!hostedModelsError && !hostedCatalogue && <p role="status">Loading hosted models…</p>}
            </>
          ) : (
            <label className="block space-y-1">
              <span className={`text-xs font-medium uppercase tracking-wide ${m.textMuted}`}>Provider</span>
              <select
                value={settings.provider}
                onChange={event => updateSetting('provider', event.target.value)}
                className={inputClass}
              >
                <option value="anthropic">Anthropic</option>
                <option value="openai">OpenAI</option>
                <option value="gemini">Google Gemini</option>
                <option value="openrouter">OpenRouter</option>
                <option value="ollama">Ollama</option>
              </select>
            </label>
          )}

          {!isHostedWeb && settings.provider === 'anthropic' && (
            <>
              <label className="block space-y-1">
                <span className={`text-xs font-medium uppercase tracking-wide ${m.textMuted}`}>
                  API Key
                </span>
                <input
                  type="password"
                  placeholder={isHostedWeb ? 'Optional personal override' : 'sk-ant-...'}
                  value={settings.apiKey}
                  onChange={event => updateSetting('apiKey', event.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="block space-y-1">
                <span className={`text-xs font-medium uppercase tracking-wide ${m.textMuted}`}>Model</span>
                <input
                  type="text"
                  value={settings.anthropicModel}
                  onChange={event => updateSetting('anthropicModel', event.target.value)}
                  className={inputClass}
                />
              </label>
            </>
          )}

          {!isHostedWeb && settings.provider === 'openai' && (
            <>
              <label className="block space-y-1">
                <span className={`text-xs font-medium uppercase tracking-wide ${m.textMuted}`}>API Key</span>
                <input
                  type="password"
                  value={settings.openaiApiKey}
                  onChange={event => updateSetting('openaiApiKey', event.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="block space-y-1">
                <span className={`text-xs font-medium uppercase tracking-wide ${m.textMuted}`}>Model</span>
                <input
                  type="text"
                  value={settings.openaiModel}
                  onChange={event => updateSetting('openaiModel', event.target.value)}
                  className={inputClass}
                />
              </label>
            </>
          )}

          {!isHostedWeb && settings.provider === 'gemini' && (
            <>
              <label className="block space-y-1">
                <span className={`text-xs font-medium uppercase tracking-wide ${m.textMuted}`}>API Key</span>
                <input
                  type="password"
                  value={settings.geminiApiKey}
                  onChange={event => updateSetting('geminiApiKey', event.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="block space-y-1">
                <span className={`text-xs font-medium uppercase tracking-wide ${m.textMuted}`}>Model</span>
                <input
                  type="text"
                  value={settings.geminiModel}
                  onChange={event => updateSetting('geminiModel', event.target.value)}
                  className={inputClass}
                />
              </label>
            </>
          )}

          {!isHostedWeb && settings.provider === 'openrouter' && (
            <>
              <label className="block space-y-1">
                <span className={`text-xs font-medium uppercase tracking-wide ${m.textMuted}`}>API Key</span>
                <input
                  type="password"
                  value={settings.openrouterApiKey}
                  onChange={event => updateSetting('openrouterApiKey', event.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="block space-y-1">
                <span className={`text-xs font-medium uppercase tracking-wide ${m.textMuted}`}>Model</span>
                <input
                  type="text"
                  value={settings.openrouterModel}
                  onChange={event => updateSetting('openrouterModel', event.target.value)}
                  className={inputClass}
                />
              </label>
            </>
          )}

          {!isHostedWeb && settings.provider === 'ollama' && (
            <>
              <label className="block space-y-1">
                <span className={`text-xs font-medium uppercase tracking-wide ${m.textMuted}`}>Ollama Server</span>
                <select
                  value={ollamaEndpoint?.id || 'custom'}
                  onChange={event => handleOllamaEndpointChange(event.target.value)}
                  className={inputClass}
                >
                  {OLLAMA_ENDPOINTS.map((endpoint) => (
                    <option key={endpoint.id} value={endpoint.id}>{endpoint.label}</option>
                  ))}
                  <option value="custom">Custom URL</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className={`text-xs font-medium uppercase tracking-wide ${m.textMuted}`}>Base URL</span>
                <input
                  type="text"
                  value={settings.ollamaBaseUrl}
                  placeholder="http://host:11434"
                  onChange={event => updateSetting('ollamaBaseUrl', event.target.value)}
                  className={inputClass}
                />
              </label>
              <p className={`text-xs ${m.textMuted}`}>
                The packaged desktop app can reach Ollama on this computer. A custom URL works only in a build that allows that address. Requests go only to the selected Ollama server.
              </p>
              <label className="block space-y-1">
                <span className={`text-xs font-medium uppercase tracking-wide ${m.textMuted}`}>Model</span>
                <input
                  type="text"
                  value={settings.ollamaModel}
                  onChange={event => updateSetting('ollamaModel', event.target.value)}
                  className={inputClass}
                />
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => refreshOllamaModels(settings.ollamaBaseUrl)}
                  disabled={isRefreshingModels}
                  className={`${buttonClass} shrink-0`}
                >
                  {isRefreshingModels ? 'Refreshing...' : 'Refresh Models'}
                </button>
                <span role="status" aria-live="polite" className={`text-xs ${ollamaStatusClass}`}>{ollamaStatus || 'Load models from the selected server'}</span>
              </div>
              {ollamaStatusType === 'warning' && (
                <p className={`text-xs ${m.textMuted}`}>
                  Install the default model with <code className={`rounded px-1 py-0.5 ${m.btn}`}>ollama pull {DEFAULT_SETTINGS.ollamaModel}</code>
                </p>
              )}
              {ollamaModels.length > 0 && (
                <label className="block space-y-1">
                  <span className={`text-xs font-medium uppercase tracking-wide ${m.textMuted}`}>Available Models</span>
                  <select
                    value={settings.ollamaModel}
                    onChange={event => updateSetting('ollamaModel', event.target.value)}
                    className={inputClass}
                  >
                    {ollamaModels.map((model) => (
                      <option key={model.name} value={model.name}>
                        {model.paramSize ? `${model.name} (${model.paramSize})` : model.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}

          {desktopSurface && (
            <fieldset className={`space-y-2 border-t ${m.border} pt-4`}>
              <legend className={`text-sm font-semibold ${m.text}`}>Highlight to enhance</legend>
              <p className={`text-xs ${m.textMuted}`}>
                {isMacPlatform(globalThis.navigator?.platform)
                  ? `Default ${formatHighlightAccelerator(defaultHighlightAccelerator(true))}. Copies the selection, enhances it, and pastes over it.`
                  : `Default ${formatHighlightAccelerator(defaultHighlightAccelerator(false))}. Copies the selection, enhances it, and pastes over it.`}
                {' '}A macOS Services menu entry is a follow-up and is not in this version.
              </p>
              <label className={`flex items-center gap-2 text-sm ${m.text}`}>
                <input
                  type="checkbox"
                  checked={highlightEnabled}
                  onChange={(event) => {
                    const enabled = event.target.checked;
                    setHighlightEnabled(enabled);
                    void applyHighlight(enabled, highlightAccelerator);
                  }}
                />
                Enable the highlight shortcut
              </label>
              <label className="block space-y-1">
                <span className={`text-xs font-medium uppercase tracking-wide ${m.textMuted}`}>Shortcut</span>
                <input
                  type="text"
                  value={highlightAccelerator}
                  aria-label="Highlight shortcut"
                  disabled={!highlightEnabled}
                  onChange={(event) => setHighlightAccelerator(event.target.value)}
                  onBlur={() => { if (highlightEnabled) void applyHighlight(true, highlightAccelerator); }}
                  className={inputClass}
                />
              </label>
              <p role="status" className={`text-xs ${highlightTone === 'error' ? 'text-red-400' : highlightTone === 'success' ? 'text-emerald-400' : m.textMuted}`}>
                {highlightMessage || 'Use Alt, Shift, Ctrl or Command, plus a letter or digit.'}
              </p>
            </fieldset>
          )}

          <div className={`space-y-3 border-t ${m.border} pt-4`}>
            <p
              role="status"
              aria-live={connectionStatusType === 'error' ? 'assertive' : 'polite'}
              className={`text-sm ${statusClass} ${connectionStatus ? '' : 'sr-only'}`}
            >
              {connectionStatus}
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={isTestingConnection || (isHostedWeb && (!hostedSelectionAvailable || missingHostedKey))}
                className={buttonClass}
              >
                {isTestingConnection ? 'Testing...' : 'Test Connection'}
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={isHostedWeb && (!hostedSelectionAvailable || missingHostedKey)}
                className="min-h-11 rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500"
              >
                Save
              </button>
            </div>
          </div>
        </fieldset>
      </div>
    </div>
  );
}
