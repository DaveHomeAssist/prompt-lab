import { needsReasoningTestBudget } from './lib/modelDefaults.js';
import { DEFAULTS, PROVIDER_SETTINGS_KEYS, VALID_PROVIDERS, migrateLegacyDefaults } from './lib/providerRegistry.js';

const els = {
  // Provider chips
  chips: document.querySelectorAll('.provider-chip'),
  // Sections
  anthropicSection: document.getElementById('anthropicSection'),
  openaiSection: document.getElementById('openaiSection'),
  geminiSection: document.getElementById('geminiSection'),
  openrouterSection: document.getElementById('openrouterSection'),
  ollamaSection: document.getElementById('ollamaSection'),
  // Anthropic
  anthropicKey: document.getElementById('anthropicKey'),
  anthropicModel: document.getElementById('anthropicModel'),
  // OpenAI
  openaiKey: document.getElementById('openaiKey'),
  openaiModel: document.getElementById('openaiModel'),
  // Gemini
  geminiKey: document.getElementById('geminiKey'),
  geminiModel: document.getElementById('geminiModel'),
  // OpenRouter
  openrouterKey: document.getElementById('openrouterKey'),
  openrouterModel: document.getElementById('openrouterModel'),
  // Ollama
  ollamaBaseUrl: document.getElementById('ollamaBaseUrl'),
  ollamaModel: document.getElementById('ollamaModel'),
  ollamaModelManual: document.getElementById('ollamaModelManual'),
  ollamaRefreshBtn: document.getElementById('ollamaRefreshBtn'),
  ollamaStatus: document.getElementById('ollamaStatus'),
  // Buttons & status
  saveBtn: document.getElementById('saveBtn'),
  testBtn: document.getElementById('testBtn'),
  status: document.getElementById('status'),
  highlightMenu: document.getElementById('highlightMenu'),
};

let currentProvider = DEFAULTS.provider;
// The saved Ollama model, applied the first time the model list is fetched.
// Ollama is probed only while it is the selected provider, so users of a
// hosted provider never see a local-connection error.
let savedOllamaModelPref = DEFAULTS.ollamaModel;
let ollamaModelsLoaded = false;
let storedKeys = { apiKey: '', openaiApiKey: '', geminiApiKey: '', openrouterApiKey: '' };
// Guards against a rapid second Test activation billing a duplicate provider
// call: `testPending` covers the save-then-test delay, `testInFlight` the
// request itself.
let testInFlight = false;
let testPending = false;

// ── Helpers ──────────────────────────────────────────────────────────────────

function normalizeProvider(p) { return VALID_PROVIDERS.includes(p) ? p : DEFAULTS.provider; }
function normalizeUrl(url, fallback) { return (url || fallback).trim().replace(/\/+$/, ''); }

function setStatus(message, type = 'ok') {
  els.status.textContent = message;
  els.status.className = `status ${type}`;
}

function clearStatus() {
  els.status.textContent = '';
  els.status.className = 'status';
}

// ── Ollama model discovery ───────────────────────────────────────────────────

function getOllamaBaseUrl() {
  return normalizeUrl(els.ollamaBaseUrl.value, DEFAULTS.ollamaBaseUrl);
}

function getOllamaModelValue() {
  // Manual input takes priority; fall back to dropdown selection
  const manual = (els.ollamaModelManual.value || '').trim();
  if (manual) return manual;
  return els.ollamaModel.value || DEFAULTS.ollamaModel;
}

function setOllamaStatus(text, type = '') {
  els.ollamaStatus.textContent = text;
  els.ollamaStatus.style.color = type === 'ok' ? 'var(--green)' : type === 'err' ? 'var(--red)' : 'var(--text-muted)';
}

// Model names come from a user-configured server. Build options with the DOM
// so a name cannot be parsed as HTML on the page that holds API keys.
function setOllamaModelChoices(choices) {
  els.ollamaModel.replaceChildren(...choices.map((choice) => new Option(choice.label, choice.value)));
}

function fetchOllamaModels(selectModel) {
  const baseUrl = getOllamaBaseUrl();
  setOllamaStatus('checking…');
  els.ollamaRefreshBtn.disabled = true;

  chrome.runtime.sendMessage(
    { type: 'OLLAMA_LIST_MODELS', baseUrl },
    (resp) => {
      els.ollamaRefreshBtn.disabled = false;

      if (chrome.runtime.lastError || resp?.error) {
        const errMsg = resp?.error || chrome.runtime.lastError?.message || 'Cannot reach Ollama';
        setOllamaStatus('offline', 'err');
        setOllamaModelChoices([{ label: '— Ollama not reachable —', value: '' }]);
        // The user may have switched to another provider while this was pending.
        if (currentProvider === 'ollama') setStatus(`Ollama: ${errMsg}`, 'err');
        return;
      }

      const models = resp.models || [];
      if (models.length === 0) {
        setOllamaStatus('no models', 'err');
        setOllamaModelChoices([{ label: '— no models installed —', value: '' }]);
        return;
      }

      setOllamaStatus(`${models.length} model${models.length > 1 ? 's' : ''}`, 'ok');
      ollamaModelsLoaded = true;

      setOllamaModelChoices(models.map((model) => {
        const sizeLabel = model.paramSize ? ` (${model.paramSize})` : '';
        return { label: `${model.name}${sizeLabel}`, value: model.name };
      }));

      // Select the right model
      const target = selectModel || DEFAULTS.ollamaModel;
      const found = models.some(m => m.name === target);
      if (found) {
        els.ollamaModel.value = target;
      }
      // Clear manual input if dropdown has the model
      if (found && els.ollamaModelManual.value.trim() === target) {
        els.ollamaModelManual.value = '';
      }
    }
  );
}

function maskKey(key) {
  if (!key) return '';
  const prefix = key.slice(0, Math.min(8, Math.floor(key.length * 0.3)));
  const suffix = key.slice(-4);
  return `${prefix}${'•'.repeat(6)}${suffix}`;
}

// ── Section visibility ───────────────────────────────────────────────────────

const sectionMap = {
  anthropic: 'anthropicSection',
  openai: 'openaiSection',
  gemini: 'geminiSection',
  openrouter: 'openrouterSection',
  ollama: 'ollamaSection',
};

function renderSections() {
  // Hide all sections
  Object.values(sectionMap).forEach(id => els[id].classList.add('hidden'));
  // Show active
  const activeSection = sectionMap[currentProvider];
  if (activeSection) els[activeSection].classList.remove('hidden');
  // Update chips
  els.chips.forEach(chip => {
    chip.classList.toggle('active', chip.dataset.provider === currentProvider);
  });
}

// ── Load settings ────────────────────────────────────────────────────────────

function loadSettings() {
  chrome.storage.local.get(
    [...PROVIDER_SETTINGS_KEYS, 'pl2-highlight-context-menu'],
    (stored) => {
      if (els.highlightMenu) els.highlightMenu.checked = stored['pl2-highlight-context-menu'] !== false;
      const store = migrateLegacyDefaults(stored);
      currentProvider = normalizeProvider(store.provider);

      // Stash stored keys so we don't clear them accidentally
      storedKeys.apiKey = store.apiKey || '';
      storedKeys.openaiApiKey = store.openaiApiKey || '';
      storedKeys.geminiApiKey = store.geminiApiKey || '';
      storedKeys.openrouterApiKey = store.openrouterApiKey || '';

      // Anthropic
      if (storedKeys.apiKey) els.anthropicKey.placeholder = maskKey(storedKeys.apiKey);
      els.anthropicModel.value = store.anthropicModel || DEFAULTS.anthropicModel;

      // OpenAI
      if (storedKeys.openaiApiKey) els.openaiKey.placeholder = maskKey(storedKeys.openaiApiKey);
      els.openaiModel.value = store.openaiModel || DEFAULTS.openaiModel;

      // Gemini
      if (storedKeys.geminiApiKey) els.geminiKey.placeholder = maskKey(storedKeys.geminiApiKey);
      els.geminiModel.value = store.geminiModel || DEFAULTS.geminiModel;

      // OpenRouter
      if (storedKeys.openrouterApiKey) els.openrouterKey.placeholder = maskKey(storedKeys.openrouterApiKey);
      els.openrouterModel.value = store.openrouterModel || DEFAULTS.openrouterModel;

      // Ollama
      els.ollamaBaseUrl.value = normalizeUrl(store.ollamaBaseUrl, DEFAULTS.ollamaBaseUrl);
      const savedOllamaModel = (store.ollamaModel || DEFAULTS.ollamaModel).trim();
      savedOllamaModelPref = savedOllamaModel;
      // Probe the local Ollama server only when it is the selected provider;
      // if offline, the user can fall back to manual input.
      if (currentProvider === 'ollama') fetchOllamaModels(savedOllamaModel);
      else setOllamaStatus('');

      renderSections();
    }
  );
}

// ── Save settings ────────────────────────────────────────────────────────────

function saveSettings() {
  clearStatus();
  const next = { provider: currentProvider };

  switch (currentProvider) {
    case 'anthropic': {
      const key = els.anthropicKey.value.trim();
      if (key && !key.startsWith('sk-ant-')) {
        setStatus('Anthropic key should start with sk-ant-.', 'err');
        return;
      }
      if (!key && !storedKeys.apiKey) {
        setStatus('Enter an Anthropic API key.', 'err');
        return;
      }
      if (key) { next.apiKey = key; storedKeys.apiKey = key; }
      next.anthropicModel = els.anthropicModel.value;
      break;
    }
    case 'openai': {
      const key = els.openaiKey.value.trim();
      if (!key && !storedKeys.openaiApiKey) {
        setStatus('Enter an OpenAI API key.', 'err');
        return;
      }
      if (key) { next.openaiApiKey = key; storedKeys.openaiApiKey = key; }
      next.openaiModel = els.openaiModel.value;
      break;
    }
    case 'gemini': {
      const key = els.geminiKey.value.trim();
      if (!key && !storedKeys.geminiApiKey) {
        setStatus('Enter a Gemini API key.', 'err');
        return;
      }
      if (key) { next.geminiApiKey = key; storedKeys.geminiApiKey = key; }
      next.geminiModel = els.geminiModel.value;
      break;
    }
    case 'openrouter': {
      const key = els.openrouterKey.value.trim();
      if (!key && !storedKeys.openrouterApiKey) {
        setStatus('Enter an OpenRouter API key.', 'err');
        return;
      }
      if (key) { next.openrouterApiKey = key; storedKeys.openrouterApiKey = key; }
      const model = els.openrouterModel.value.trim();
      if (!model) {
        setStatus('Enter an OpenRouter model slug.', 'err');
        return;
      }
      next.openrouterModel = model;
      break;
    }
    case 'ollama': {
      const url = normalizeUrl(els.ollamaBaseUrl.value, DEFAULTS.ollamaBaseUrl);
      if (!/^https?:\/\//.test(url)) {
        setStatus('Ollama URL must start with http:// or https://', 'err');
        return;
      }
      const model = getOllamaModelValue();
      if (!model) {
        setStatus('Select or enter an Ollama model.', 'err');
        return;
      }
      next.ollamaBaseUrl = url;
      next.ollamaModel = model;
      break;
    }
  }

  chrome.storage.local.set(next, () => {
    if (chrome.runtime.lastError) {
      setStatus(chrome.runtime.lastError.message || 'Failed to save.', 'err');
      return;
    }
    // Clear password fields and update placeholders
    els.anthropicKey.value = '';
    els.openaiKey.value = '';
    els.geminiKey.value = '';
    els.openrouterKey.value = '';

    if (storedKeys.apiKey) els.anthropicKey.placeholder = maskKey(storedKeys.apiKey);
    if (storedKeys.openaiApiKey) els.openaiKey.placeholder = maskKey(storedKeys.openaiApiKey);
    if (storedKeys.geminiApiKey) els.geminiKey.placeholder = maskKey(storedKeys.geminiApiKey);
    if (storedKeys.openrouterApiKey) els.openrouterKey.placeholder = maskKey(storedKeys.openrouterApiKey);

    setStatus('Saved ✓', 'ok');
  });
}

// ── Test connection ──────────────────────────────────────────────────────────

async function testConnection() {
  // Every test sends a real MODEL_REQUEST through the background worker, so a
  // second activation while one is pending bills a duplicate provider call.
  // The flag is set synchronously, before any await, and released in finally.
  if (testInFlight) return;
  testInFlight = true;
  els.testBtn.disabled = true;
  setStatus('Testing…', 'warn');

  try {
    const model = getActiveModel();
    const payload = {
      model,
      max_tokens: needsReasoningTestBudget(model) ? 2048 : 16,
      messages: [{ role: 'user', content: 'Reply with exactly: ok' }],
    };

    const response = await new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(
        { type: 'MODEL_REQUEST', payload },
        (resp) => {
          if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
          if (!resp) return reject(new Error('No response from background worker.'));
          if (resp.error) return reject(new Error(resp.error));
          resolve(resp.data);
        }
      );
    });

    // Check if we got text back
    const text = extractText(response);
    if (text.toLowerCase().includes('ok')) {
      setStatus(`Connected ✓  (${currentProvider} / ${getActiveModel()})`, 'ok');
    } else {
      setStatus(`Got a response but unexpected content. Provider may be working.`, 'warn');
    }
  } catch (e) {
    setStatus(`Connection failed: ${e.message}`, 'err');
  } finally {
    testInFlight = false;
    els.testBtn.disabled = false;
  }
}

function getActiveModel() {
  switch (currentProvider) {
    case 'anthropic': return els.anthropicModel.value;
    case 'openai': return els.openaiModel.value;
    case 'gemini': return els.geminiModel.value;
    case 'openrouter': return els.openrouterModel.value.trim() || DEFAULTS.openrouterModel;
    case 'ollama': return getOllamaModelValue();
    default: return DEFAULTS.anthropicModel;
  }
}

function extractText(data) {
  if (!data) return '';
  if (Array.isArray(data.content)) {
    return data.content.map(b => b?.text || '').join('');
  }
  if (typeof data.content === 'string') return data.content;
  return '';
}

// ── Events ───────────────────────────────────────────────────────────────────

els.chips.forEach(chip => {
  chip.addEventListener('click', () => {
    currentProvider = normalizeProvider(chip.dataset.provider);
    clearStatus();
    renderSections();
    if (currentProvider === 'ollama') {
      fetchOllamaModels(ollamaModelsLoaded ? getOllamaModelValue() : savedOllamaModelPref);
    }
  });
});

els.highlightMenu?.addEventListener('change', () => {
  chrome.storage.local.set({ 'pl2-highlight-context-menu': Boolean(els.highlightMenu.checked) }, () => {
    void chrome.runtime.lastError;
  });
});

els.saveBtn.addEventListener('click', saveSettings);
els.testBtn.addEventListener('click', () => {
  // Ignore activations while a test is already queued or running; without this
  // each click schedules its own delayed testConnection and every one of them
  // reaches the provider.
  if (testPending || testInFlight) return;
  testPending = true;
  els.testBtn.disabled = true;
  // Save first, then test
  saveSettings();
  // Small delay to let storage write complete
  setTimeout(() => {
    testPending = false;
    testConnection();
  }, 200);
});

// Ollama: refresh button fetches model list
els.ollamaRefreshBtn.addEventListener('click', () => {
  clearStatus();
  fetchOllamaModels(getOllamaModelValue());
});

// Ollama: re-fetch models when base URL changes (on blur)
els.ollamaBaseUrl.addEventListener('blur', () => {
  if (currentProvider === 'ollama') fetchOllamaModels(getOllamaModelValue());
});

// Ollama: clear manual input when dropdown is used
els.ollamaModel.addEventListener('change', () => {
  els.ollamaModelManual.value = '';
});

loadSettings();
