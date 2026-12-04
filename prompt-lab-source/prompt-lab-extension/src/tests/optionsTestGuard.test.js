import { needsReasoningTestBudget } from '../../extension/lib/modelDefaults.js';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  EXTENSION_SOURCE_ROOTS,
  PACKAGED_FILES,
  resolveExtensionSource,
} from '../../scripts/assemble.js';
import {
  DEFAULTS,
  LEGACY_OPENROUTER_MODEL,
  PROVIDER_SETTINGS_KEYS,
  VALID_PROVIDERS,
  migrateLegacyDefaults,
} from '../../extension/lib/providerRegistry.js';

// DHA-10 / PLB-014: the Options "Test" button sends a real MODEL_REQUEST through
// the background worker. Before the guard it had no in-flight protection, so
// every rapid click scheduled another delayed testConnection and each one
// reached the provider — one billed duplicate per click.
//
// M-3: this suite used to read `public/options.js`, which `scripts/assemble.js`
// never packages — `extension/options.js` shadows it — so the guard could pass
// here while the shipped extension had none. The source under test is now
// resolved through assemble.js's own lookup, so the test always covers exactly
// the bytes that ship.
const extensionRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

// Platform-independent repo-relative path, e.g. 'extension/options.js'.
const asPosixPath = (absolute) => relative(extensionRoot, absolute).split(sep).join('/');
const OPTIONS_SOURCE_PATH = resolveExtensionSource('options.js');

// The packaged file is a plain script whose `./lib/providerRegistry.js` import
// only resolves after assemble.js copies `extension/lib` alongside it, so it
// cannot be imported directly. It is loaded here with that single import line
// replaced by the same constants the assembled bundle supplies — everything
// else executes verbatim, including the guard under test.
const OPTIONS_SOURCE = readFileSync(OPTIONS_SOURCE_PATH, 'utf8')
  .replace(/^import\s+\{[^}]*\}\s+from\s+'\.\/lib\/(?:providerRegistry|modelDefaults)\.js';\s*$/gm, '');

const ELEMENT_IDS = [
  'anthropicSection', 'openaiSection', 'geminiSection', 'openrouterSection', 'ollamaSection',
  'anthropicKey', 'anthropicModel',
  'openaiKey', 'openaiModel',
  'geminiKey', 'geminiModel',
  'openrouterKey', 'openrouterModel',
  'ollamaBaseUrl', 'ollamaModel', 'ollamaModelManual', 'ollamaRefreshBtn', 'ollamaStatus',
  'saveBtn', 'testBtn', 'status',
];

let sendMessage;

function loadOptionsScript({ chips = [] } = {}) {
  document.body.innerHTML = ELEMENT_IDS
    .map((id) => {
      if (id.endsWith('Btn')) return `<button id="${id}"></button>`;
      if (id === 'ollamaModel') return `<select id="${id}"></select>`;
      return `<input id="${id}" value="" />`;
    })
    .join('') + chips
    .map((provider) => `<button class="provider-chip" data-provider="${provider}"></button>`)
    .join('');

  // eslint-disable-next-line no-new-func
  const run = new Function(
    'DEFAULTS', 'PROVIDER_SETTINGS_KEYS', 'VALID_PROVIDERS', 'migrateLegacyDefaults', 'needsReasoningTestBudget', 'document', 'chrome',
    OPTIONS_SOURCE,
  );
  run(DEFAULTS, PROVIDER_SETTINGS_KEYS, VALID_PROVIDERS, migrateLegacyDefaults, needsReasoningTestBudget, document, globalThis.chrome);
}

beforeEach(() => {
  vi.useFakeTimers();

  sendMessage = vi.fn((_message, callback) => {
    // Answer asynchronously, the way the real background worker does.
    setTimeout(() => callback({ data: { content: [{ text: 'ok' }] } }), 50);
  });

  globalThis.chrome = {
    runtime: { sendMessage, lastError: null },
    storage: {
      local: {
        get: vi.fn((_keys, callback) => callback({})),
        set: vi.fn((_next, callback) => callback && callback()),
      },
    },
  };

  loadOptionsScript();
});

afterEach(() => {
  vi.useRealTimers();
  delete globalThis.chrome;
});

function modelRequestCount() {
  return sendMessage.mock.calls.filter(([message]) => message?.type === 'MODEL_REQUEST').length;
}

// M-3 regression: without this the suite can silently drift back onto a source
// file that never reaches the packaged extension.
describe('options source under test is the packaged source', () => {
  it('resolves options.js to the file assemble.js copies into dist', () => {
    expect(asPosixPath(OPTIONS_SOURCE_PATH)).toBe('extension/options.js');
  });

  it('keeps exactly one options.js source across the packaging roots', () => {
    const copies = EXTENSION_SOURCE_ROOTS
      .map((root) => join(root, 'options.js'))
      .filter((candidate) => existsSync(candidate))
      .map(asPosixPath);

    expect(copies).toEqual(['extension/options.js']);
  });

  it('packages options.js as part of the extension', () => {
    expect(PACKAGED_FILES).toContain('options.js');
  });
});

// The Options page pre-fills the model field with the default and saves whatever
// the field holds, so the retired OpenRouter default can sit in storage as though
// the user had chosen it. Re-run the script against a given storage state.
describe('options OpenRouter model field', () => {
  const CURRENT_DEFAULT = 'anthropic/claude-fable-5.2';

  function openWithStorage(stored) {
    globalThis.chrome.storage.local.get = vi.fn((_keys, callback) => callback(stored));
    loadOptionsScript();
    return document.getElementById('openrouterModel');
  }

  it('starts at the current default when no model is saved', () => {
    expect(openWithStorage({}).value).toBe(CURRENT_DEFAULT);
  });

  it('shows the current default in place of the retired one earlier versions saved', () => {
    const field = openWithStorage({
      provider: 'openrouter',
      openrouterApiKey: 'sk-or-test',
      openrouterModel: LEGACY_OPENROUTER_MODEL,
    });

    expect(field.value).toBe(CURRENT_DEFAULT);
  });

  it('keeps a model the user chose', () => {
    const field = openWithStorage({
      provider: 'openrouter',
      openrouterApiKey: 'sk-or-test',
      openrouterModel: 'openai/gpt-4o',
    });

    expect(field.value).toBe('openai/gpt-4o');
  });

  it('saves the current default, not the retired one, once the user saves', () => {
    openWithStorage({
      provider: 'openrouter',
      openrouterApiKey: 'sk-or-test',
      openrouterModel: LEGACY_OPENROUTER_MODEL,
    });

    document.getElementById('saveBtn').click();

    expect(globalThis.chrome.storage.local.set).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'openrouter', openrouterModel: CURRENT_DEFAULT }),
      expect.any(Function),
    );
  });
});

describe('options Test button dispatch guard', () => {
  it('sends one provider request for a burst of rapid activations', async () => {
    const testBtn = document.getElementById('testBtn');

    testBtn.click();
    testBtn.click();
    testBtn.click();

    // Drain the save-then-test delay and the simulated worker round trip.
    await vi.advanceTimersByTimeAsync(400);

    expect(modelRequestCount()).toBe(1);
  });

  it('re-enables the button so a later test still dispatches', async () => {
    const testBtn = document.getElementById('testBtn');

    testBtn.click();
    expect(testBtn.disabled).toBe(true);

    await vi.advanceTimersByTimeAsync(400);
    expect(testBtn.disabled).toBe(false);
    expect(modelRequestCount()).toBe(1);

    testBtn.click();
    await vi.advanceTimersByTimeAsync(400);

    expect(modelRequestCount()).toBe(2);
  });
});

// CWS screenshot 5 / gap G3: the page used to probe Ollama on every load and
// show "Ollama: Failed to fetch" in red to anyone without a local server, even
// with a hosted provider selected.
describe('options Ollama probe', () => {
  function ollamaProbeCount() {
    return sendMessage.mock.calls.filter(([message]) => message?.type === 'OLLAMA_LIST_MODELS').length;
  }

  function openWith(stored, { chips } = {}) {
    sendMessage.mockClear();
    sendMessage.mockImplementation((message, callback) => {
      if (message?.type === 'OLLAMA_LIST_MODELS') {
        setTimeout(() => callback({ error: 'Failed to fetch' }), 50);
        return;
      }
      setTimeout(() => callback({ data: { content: [{ text: 'ok' }] } }), 50);
    });
    globalThis.chrome.storage.local.get = vi.fn((_keys, callback) => callback(stored));
    loadOptionsScript({ chips });
  }

  it('does not contact Ollama or show an error when a hosted provider is selected', async () => {
    openWith({});
    await vi.advanceTimersByTimeAsync(200);

    expect(ollamaProbeCount()).toBe(0);
    expect(document.getElementById('status').textContent).toBe('');
    expect(document.getElementById('ollamaStatus').textContent).toBe('');
  });

  it('probes Ollama and reports an unreachable server when Ollama is selected', async () => {
    openWith({ provider: 'ollama', ollamaModel: 'llama3.2:3b' });
    await vi.advanceTimersByTimeAsync(200);

    expect(ollamaProbeCount()).toBe(1);
    expect(document.getElementById('ollamaStatus').textContent).toBe('offline');
    expect(document.getElementById('status').textContent).toBe('Ollama: Failed to fetch');
  });

  it('inserts Ollama model names as text, so markup in a name is not parsed', async () => {
    const hostile = '"><img src=x onerror=alert(1)>';
    sendMessage.mockClear();
    sendMessage.mockImplementation((message, callback) => {
      if (message?.type === 'OLLAMA_LIST_MODELS') {
        setTimeout(() => callback({
          models: [
            { name: hostile, paramSize: '7B' },
            { name: 'llama3.2', paramSize: '' },
          ],
        }), 50);
        return;
      }
      setTimeout(() => callback({ data: { content: [{ text: 'ok' }] } }), 50);
    });
    globalThis.chrome.storage.local.get = vi.fn((_keys, callback) => callback({ provider: 'ollama' }));
    loadOptionsScript();
    await vi.advanceTimersByTimeAsync(200);

    const select = document.getElementById('ollamaModel');
    const option = select.options[0];
    expect(select.querySelector('img')).toBeNull();
    expect(option.childNodes).toHaveLength(1);
    expect(option.childNodes[0].nodeType).toBe(Node.TEXT_NODE);
    expect(option.text).toBe(`${hostile} (7B)`);
    expect(option.value).toBe(hostile);
    expect(select.options[1].value).toBe('llama3.2');
    expect(select.options[1].text).toBe('llama3.2');
  });

  it('probes when the user switches to Ollama and drops a stale error after switching away', async () => {
    openWith({}, { chips: ['anthropic', 'ollama'] });
    const [anthropicChip, ollamaChip] = document.querySelectorAll('.provider-chip');

    ollamaChip.click();
    expect(ollamaProbeCount()).toBe(1);
    anthropicChip.click();
    await vi.advanceTimersByTimeAsync(200);

    expect(document.getElementById('status').textContent).toBe('');
  });
});
