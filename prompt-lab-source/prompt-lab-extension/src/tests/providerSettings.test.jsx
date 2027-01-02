import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { loadHostedCatalogue } = vi.hoisted(() => ({ loadHostedCatalogue: vi.fn() }));
vi.mock('../lib/hostedModels.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, loadHostedCatalogue };
});

import { LEGACY_OPENROUTER_MODEL, OLLAMA_ENDPOINTS } from '../lib/providerRegistry.js';

const {
  loadProviderSettings,
  saveProviderSettings,
  listOllamaModels,
  testProviderConnection,
} = vi.hoisted(() => ({
  loadProviderSettings: vi.fn(),
  saveProviderSettings: vi.fn(),
  listOllamaModels: vi.fn(),
  testProviderConnection: vi.fn(),
}));

const theme = {
  input: 'bg-slate-900',
  border: 'border-slate-700',
  text: 'text-white',
  textAlt: 'text-slate-200',
  textMuted: 'text-slate-400',
  btn: 'bg-slate-800',
  bg: 'bg-slate-950',
};

async function renderModal(props = {}) {
  const onClose = vi.fn();
  const notify = vi.fn();
  vi.resetModules();
  delete globalThis.chrome;
  vi.doMock('../lib/platform.js', () => ({
    isExtension: false,
    callModel: async (payload, options) => {
      if (
        typeof globalThis.chrome !== 'undefined' &&
        typeof globalThis.chrome.runtime?.sendMessage === 'function'
      ) {
        return new Promise((resolve, reject) => {
          globalThis.chrome.runtime.sendMessage(
            { type: 'MODEL_REQUEST', payload },
            (response) => {
              if (!response) return reject(new Error('No response from background.'));
              if (response.error) return reject(new Error(response.error));
              resolve(response.data);
            }
          );
        });
      }
      const { callModelDirect } = await import('../lib/desktopApi.js');
      return callModelDirect(payload, options);
    },
    loadProviderSettings,
    saveProviderSettings,
    listOllamaModels,
    testProviderConnection,
  }));
  const { default: DesktopSettingsModal } = await import('../DesktopSettingsModal.jsx');
  const view = render(
    <DesktopSettingsModal
      show
      onClose={onClose}
      m={theme}
      notify={notify}
      {...props}
    />
  );
  return { ...view, onClose, notify };
}

// The modal first renders the default provider and only switches once the
// stored settings load, so wait for OpenRouter before reading its Model field.
async function openRouterModelField() {
  const provider = await screen.findByRole('combobox', { name: 'Provider' });
  await waitFor(() => expect(provider).toHaveValue('openrouter'));
  return screen.getByRole('textbox', { name: 'Model' });
}

describe('DesktopSettingsModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const hostedModels = [{ id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', input: 3, output: 15 }, { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', input: 2, output: 10 }];
    loadHostedCatalogue.mockResolvedValue({
      models: hostedModels,
      providers: [{
        id: 'anthropic', label: 'Anthropic', live: true, default: true,
        defaultModel: 'claude-sonnet-4-6', models: hostedModels,
      }],
    });
    loadProviderSettings.mockResolvedValue({
      provider: 'anthropic',
      apiKey: 'sk-ant',
      anthropicModel: 'claude-sonnet-4-6',
      openaiApiKey: 'sk-openai',
      openaiModel: 'gpt-4o',
      ollamaBaseUrl: 'http://localhost:11434',
      ollamaModel: 'llama3.2:3b',
    });
    saveProviderSettings.mockResolvedValue(undefined);
    listOllamaModels.mockResolvedValue([]);
    testProviderConnection.mockResolvedValue({ ok: true });
    localStorage.clear();
  });

  afterEach(() => {
    vi.resetModules();
    vi.doUnmock('../lib/platform.js');
    vi.doUnmock('../lib/desktopApi.js');
    vi.doUnmock('../lib/providers.js');
    vi.doUnmock('../lib/providerRegistry.js');
    vi.doUnmock('../lib/proxyFetch.js');
    vi.unstubAllEnvs();
  });

  it('provider_selection_persists_and_rehydrates', async () => {
    const firstView = await renderModal();

    const providerSelect = await screen.findByRole('combobox', { name: 'Provider' });
    fireEvent.change(providerSelect, { target: { value: 'openai' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(saveProviderSettings).toHaveBeenCalledWith(expect.objectContaining({
        provider: 'openai',
        openaiApiKey: 'sk-openai',
        openaiModel: 'gpt-4o',
      }));
    });

    loadProviderSettings.mockResolvedValueOnce({
      provider: 'openai',
      openaiApiKey: 'sk-openai',
      openaiModel: 'gpt-4o-mini',
    });

    firstView.unmount();
    await renderModal();

    const rehydratedProvider = await screen.findByRole('combobox', { name: 'Provider' });
    fireEvent.change(rehydratedProvider, { target: { value: 'openai' } });

    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: 'Model' })).toHaveValue('gpt-4o-mini');
    });
  });

  it('connection_test_sets_success_state', async () => {
    await renderModal();

    fireEvent.click(await screen.findByRole('button', { name: 'Test Connection' }));

    expect(await screen.findByText('Connected!')).toBeInTheDocument();
    expect(testProviderConnection).toHaveBeenCalledTimes(1);
    // Verify the test payload includes the resolved model and minimal messages
    expect(testProviderConnection).toHaveBeenCalledWith(
      expect.objectContaining({
        model: expect.any(String),
        messages: expect.arrayContaining([expect.objectContaining({ role: 'user' })]),
      }),
      expect.objectContaining({ provider: 'anthropic' }),
    );
  });

  it('ollama_refresh_updates_model_list_only', async () => {
    loadProviderSettings.mockResolvedValueOnce({
      provider: 'ollama',
      openaiApiKey: 'sk-openai-preserved',
      openaiModel: 'gpt-4o',
      ollamaBaseUrl: 'http://localhost:11434',
      ollamaModel: 'llama3.2:3b',
    });
    listOllamaModels.mockResolvedValueOnce([
      { name: 'llama3.2:8b', paramSize: '8B' },
      { name: 'mistral:7b', paramSize: '7B' },
    ]);

    await renderModal();
    const providerSelect = await screen.findByRole('combobox', { name: 'Provider' });

    await waitFor(() => {
      expect(providerSelect).toHaveValue('ollama');
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Refresh Models' }));

    expect(await screen.findByRole('option', { name: /llama3\.2:8b/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Base URL' })).toHaveValue('http://localhost:11434');
    expect(saveProviderSettings).not.toHaveBeenCalled();

    fireEvent.change(providerSelect, { target: { value: 'openai' } });

    await waitFor(() => {
      expect(screen.getByDisplayValue('sk-openai-preserved')).toBeInTheDocument();
    });
  });

  it('ships only this computer as a named Ollama server', () => {
    expect(OLLAMA_ENDPOINTS.map(({ id, label, baseUrl }) => ({ id, label, baseUrl }))).toEqual([
      { id: 'local', label: 'This computer', baseUrl: 'http://localhost:11434' },
    ]);
  });

  it('keeps a saved custom Ollama address and loads its models', async () => {
    loadProviderSettings.mockResolvedValueOnce({
      provider: 'ollama',
      ollamaBaseUrl: 'http://ollama-box:11434',
      ollamaModel: 'llama3.2:3b',
    });
    listOllamaModels.mockResolvedValueOnce([
      { name: 'qwen3-coder:30b', paramSize: '30.5B' },
      { name: 'gpt-oss:20b', paramSize: '20.9B' },
    ]);

    await renderModal();
    const serverSelect = await screen.findByRole('combobox', { name: 'Ollama Server' });
    expect(within(serverSelect).getAllByRole('option').map((option) => option.textContent)).toEqual(['This computer', 'Custom URL']);
    expect(serverSelect).toHaveValue('custom');
    expect(screen.getByRole('textbox', { name: 'Base URL' })).toHaveValue('http://ollama-box:11434');

    fireEvent.click(screen.getByRole('button', { name: 'Refresh Models' }));
    await waitFor(() => {
      expect(listOllamaModels).toHaveBeenCalledWith('http://ollama-box:11434');
    });
    expect(await screen.findByText('2 models found on custom Ollama server')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /qwen3-coder:30b/i })).toBeInTheDocument();

    fireEvent.change(serverSelect, { target: { value: 'local' } });
    expect(screen.getByRole('textbox', { name: 'Base URL' })).toHaveValue('http://localhost:11434');
  });

  it('ollama_connection_test_requires_an_installed_model', async () => {
    loadProviderSettings.mockResolvedValueOnce({
      provider: 'ollama',
      ollamaBaseUrl: 'http://localhost:11434',
      ollamaModel: 'llama3.2:3b',
    });
    listOllamaModels.mockResolvedValue([]);

    await renderModal();
    fireEvent.click(await screen.findByRole('button', { name: 'Test Connection' }));

    expect(await screen.findByText(/No models are installed on this computer/i)).toBeInTheDocument();
    expect(screen.getByText(/ollama pull llama3\.2:3b/i)).toBeInTheDocument();
    expect(testProviderConnection).not.toHaveBeenCalled();
  });

  it('hosted mode keeps Anthropic but persists the chosen priced model', async () => {
    vi.stubEnv('VITE_WEB_MODE', 'true');
    loadProviderSettings.mockResolvedValueOnce({
      provider: 'openai',
      openaiApiKey: 'sk-openai',
      openaiModel: 'gpt-4o',
      apiKey: '',
      anthropicModel: 'claude-sonnet-4-6',
    });

    await renderModal();

    expect(await screen.findByText('Hosted access')).toBeInTheDocument();
    const provider = await screen.findByRole('combobox', { name: 'Provider' });
    await waitFor(() => expect(provider).toHaveValue('anthropic'));
    expect(screen.getByRole('option', { name: 'Anthropic (hosted default)' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'OpenAI' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Personal API Key (optional)')).toHaveValue('');
    const selector = await screen.findByRole('combobox', { name: 'Model' });
    await waitFor(() => expect(selector).toBeEnabled());
    fireEvent.change(selector, { target: { value: 'claude-sonnet-5-5' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(saveProviderSettings).toHaveBeenCalledWith(expect.objectContaining({
        provider: 'anthropic',
        anthropicModel: 'claude-sonnet-5-5',
      }));
    });
  });


  it('takes no input until the stored settings have loaded, so a late load cannot undo a choice', async () => {
    vi.stubEnv('VITE_WEB_MODE', 'true');
    let finishLoad;
    loadProviderSettings.mockReturnValue(new Promise((resolve) => { finishLoad = resolve; }));
    await renderModal();
    const model = await screen.findByLabelText('Model');
    await waitFor(() => expect(model).toHaveValue('claude-sonnet-4-6'));
    expect(model).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Close provider settings' })).toBeEnabled();

    finishLoad({ provider: 'anthropic', anthropicModel: 'claude-sonnet-5-5' });
    await waitFor(() => expect(model).toBeEnabled());
    expect(model).toHaveValue('claude-sonnet-5-5');
  });

  it('hosted picker lists only live providers and keeps Anthropic as the default', async () => {
    vi.stubEnv('VITE_WEB_MODE', 'true');
    const anthropicModels = [{ id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', input: 3, output: 15 }];
    const openaiModels = [{ id: 'gpt-4o-mini', label: 'GPT-4o mini', input: 0.15, output: 0.6 }];
    loadHostedCatalogue.mockResolvedValueOnce({
      models: anthropicModels,
      providers: [
        { id: 'anthropic', label: 'Anthropic', live: true, default: true, defaultModel: 'claude-sonnet-4-6', models: anthropicModels },
        { id: 'openai', label: 'OpenAI', live: true, default: false, defaultModel: 'gpt-4o-mini', models: openaiModels },
        { id: 'gemini', label: 'Google Gemini', live: false, reason: 'Hosted Google Gemini is not configured.' },
        { id: 'openrouter', label: 'OpenRouter', live: false, reason: 'Hosted OpenRouter is not configured.' },
      ],
    });

    await renderModal();

    const provider = await screen.findByRole('combobox', { name: 'Provider' });
    await waitFor(() => expect(provider).toBeEnabled());
    expect(provider).toHaveValue('anthropic');
    expect(screen.getByRole('option', { name: 'Anthropic (hosted default)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'OpenAI' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Google Gemini' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'OpenRouter' })).not.toBeInTheDocument();
    expect(screen.getByText('Hosted Google Gemini is not configured.')).toBeInTheDocument();
    expect(screen.getByText('Hosted OpenRouter is not configured.')).toBeInTheDocument();

    fireEvent.change(provider, { target: { value: 'openai' } });
    const model = screen.getByRole('combobox', { name: 'Model' });
    await waitFor(() => expect(model).toHaveValue('gpt-4o-mini'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(saveProviderSettings).toHaveBeenCalledWith(expect.objectContaining({
        provider: 'openai',
        openaiModel: 'gpt-4o-mini',
      }));
    });
  });

  it('does not save or test when the hosted catalogue is unavailable', async () => {
    vi.stubEnv('VITE_WEB_MODE', 'true');
    loadHostedCatalogue.mockRejectedValueOnce(new Error('Catalogue unavailable'));
    await renderModal();
    expect(await screen.findByRole('alert')).toHaveTextContent('Catalogue unavailable');
    expect(screen.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Test Connection' })).toBeDisabled();
    expect(saveProviderSettings).not.toHaveBeenCalled();
    expect(testProviderConnection).not.toHaveBeenCalled();
  });

  it('openrouter_model_field_starts_at_a_slug_openrouter_lists', async () => {
    loadProviderSettings.mockResolvedValueOnce({ provider: 'openrouter', openrouterApiKey: 'sk-or-test' });

    await renderModal();

    expect(await openRouterModelField()).toHaveValue('anthropic/claude-fable-5.2');
  });

  it('openrouter_retired_default_is_replaced_when_the_stored_settings_load', async () => {
    // Real loader over real storage: the replacement lives in desktopApi.loadSettings.
    localStorage.setItem('pl2-provider-settings', JSON.stringify({
      provider: 'openrouter',
      openrouterApiKey: 'sk-or-test',
      openrouterModel: LEGACY_OPENROUTER_MODEL,
    }));
    loadProviderSettings.mockImplementationOnce(async () => (await import('../lib/desktopApi.js')).loadSettings());

    await renderModal();

    expect(await openRouterModelField()).toHaveValue('anthropic/claude-fable-5.2');

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(saveProviderSettings).toHaveBeenCalledWith(expect.objectContaining({
        provider: 'openrouter',
        openrouterModel: 'anthropic/claude-fable-5.2',
      }));
    });
  });

  it('openrouter_custom_model_survives_load_and_save', async () => {
    localStorage.setItem('pl2-provider-settings', JSON.stringify({
      provider: 'openrouter',
      openrouterApiKey: 'sk-or-test',
      openrouterModel: 'openai/gpt-4o',
    }));
    loadProviderSettings.mockImplementationOnce(async () => (await import('../lib/desktopApi.js')).loadSettings());

    await renderModal();

    expect(await openRouterModelField()).toHaveValue('openai/gpt-4o');

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(saveProviderSettings).toHaveBeenCalledWith(expect.objectContaining({
        openrouterModel: 'openai/gpt-4o',
      }));
    });
  });

  it('platform_branch_behavior_matches_contract', async () => {
    const payload = {
      model: 'test-model',
      messages: [{ role: 'user', content: 'hello' }],
    };

    vi.doUnmock('../lib/platform.js');
    vi.resetModules();
    globalThis.chrome = {
      runtime: {
        sendMessage: vi.fn((_msg, cb) => cb({ data: { provider: 'anthropic', model: 'ext-model' } })),
        openOptionsPage: vi.fn(),
      },
      storage: {
        session: {
          get: vi.fn((_key, cb) => cb({})),
          set: vi.fn(),
        },
      },
    };
    const extensionPlatform = await import('../lib/platform.js');
    const extensionResult = await extensionPlatform.callModel(payload);
    expect(extensionResult).toEqual({ provider: 'anthropic', model: 'ext-model' });
    expect(globalThis.chrome.runtime.sendMessage).toHaveBeenCalledWith(
      { type: 'MODEL_REQUEST', payload, requestId: expect.any(String) },
      expect.any(Function),
    );

    vi.resetModules();
    delete globalThis.chrome;
    const callModelDirect = vi.fn().mockResolvedValue({ provider: 'openai', model: 'desktop-model' });
    vi.doMock('../lib/desktopApi.js', () => ({
      callModelDirect,
      listOllamaModelsDirect: vi.fn(),
      loadSettings: vi.fn(),
      saveSettings: vi.fn(),
    }));
    const desktopPlatform = await import('../lib/platform.js');
    const desktopResult = await desktopPlatform.callModel(payload);
    expect(desktopResult).toEqual({ provider: 'openai', model: 'desktop-model' });
    expect(callModelDirect).toHaveBeenCalledWith(payload, undefined);

    vi.resetModules();
    vi.stubEnv('VITE_WEB_MODE', 'true');
    vi.doMock('../lib/desktopApi.js', async (importOriginal) => importOriginal());
    const callProvider = vi.fn().mockResolvedValue({ provider: 'openai', model: 'web-model' });
    const listModels = vi.fn();
    const normalizeProvider = vi.fn((provider) => provider || 'anthropic');
    vi.doMock('../lib/providers.js', () => ({
      callProvider,
      listOllamaModels: listModels,
    }));
    vi.doMock('../lib/providerRegistry.js', () => ({
      DEFAULTS: { anthropicModel: 'claude-sonnet-4-6' },
      migrateLegacyDefaults: (settings) => settings,
      normalizeProvider,
    }));
    localStorage.setItem('pl2-provider-settings', JSON.stringify({
      provider: 'openai',
      openaiModel: 'gpt-4o',
    }));
    const desktopApi = await import('../lib/desktopApi.js');
    await desktopApi.callModelDirect(payload);

    expect(callProvider).toHaveBeenCalledWith(expect.objectContaining({
      provider: 'openai',
      payload,
      settings: expect.objectContaining({
        provider: 'openai',
        openaiModel: 'gpt-4o',
        openaiApiKey: '__plb_hosted_shared_key__',
      }),
      fetchImpl: expect.any(Function),
    }));

    localStorage.setItem('pl2-provider-settings', JSON.stringify({
      provider: 'anthropic',
      anthropicModel: 'claude-sonnet-4-6',
    }));
    await desktopApi.callModelDirect(payload);
    expect(callProvider).toHaveBeenLastCalledWith(expect.objectContaining({
      provider: 'anthropic',
      settings: expect.objectContaining({
        provider: 'anthropic',
        anthropicModel: 'claude-sonnet-4-6',
        apiKey: '__plb_hosted_shared_key__',
      }),
    }));
  });
});
