import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getConfiguredProvidersDirect, loadSettings, saveSettings } from '../lib/desktopApi.js';
import { providerConfigured } from '../lib/modelAssist.js';
import { providerKeysReady, refreshProviderKeys, connectNativeProviderKeys } from '../lib/providerKeyStore.js';
import { PROVIDER_SECRET_FIELDS } from '../lib/providerRegistry.js';
import { PROVIDER_SETTINGS_CHANGED } from '../lib/providerSettingsEvents.js';

const KEY = 'pl2-provider-settings';
const FAKE = 'fake-key-for-tests';
const stored = () => JSON.parse(localStorage.getItem(KEY));

function keychain(initial = {}) {
  const chain = {
    value: { ...initial },
    read: vi.fn(async () => ({ ...chain.value })),
    write: vi.fn(async (keys) => { chain.value = { ...keys }; }),
  };
  return chain;
}

describe('desktop provider keys in the system keychain', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => { connectNativeProviderKeys(null); localStorage.clear(); });

  it('moves a stored key to the keychain, then removes the plaintext copy', async () => {
    localStorage.setItem(KEY, JSON.stringify({ provider: 'openai', openaiApiKey: FAKE, openaiModel: 'gpt-x' }));
    const chain = keychain();
    const changed = vi.fn();
    window.addEventListener(PROVIDER_SETTINGS_CHANGED, changed);
    await connectNativeProviderKeys(chain);
    window.removeEventListener(PROVIDER_SETTINGS_CHANGED, changed);
    expect(chain.value).toEqual({ openaiApiKey: FAKE });
    expect(stored()).toEqual({ provider: 'openai', openaiModel: 'gpt-x' });
    expect(loadSettings()).toMatchObject({ provider: 'openai', openaiApiKey: FAKE });
    expect(changed).toHaveBeenCalled();
    expect(providerConfigured()).toBe(true);
  });

  it.each([
    ['the write fails', (chain) => { chain.write.mockRejectedValue(new Error('keychain write failed')); }],
    ['the key does not read back', (chain) => { chain.write.mockResolvedValue(undefined); }],
    ['the keychain cannot be read', (chain) => { chain.read.mockRejectedValue(new Error('keychain read failed')); }],
  ])('keeps the plaintext key working when %s', async (_name, breakIt) => {
    localStorage.setItem(KEY, JSON.stringify({ provider: 'anthropic', apiKey: FAKE }));
    const chain = keychain();
    breakIt(chain);
    await connectNativeProviderKeys(chain);
    expect(stored().apiKey).toBe(FAKE);
    expect(loadSettings().apiKey).toBe(FAKE);
  });

  it('saves keys to the keychain only, and removes a cleared key', async () => {
    const chain = keychain({ apiKey: FAKE, openaiApiKey: `${FAKE}-2` });
    await connectNativeProviderKeys(chain);
    await saveSettings({ ...loadSettings(), provider: 'gemini', geminiApiKey: `${FAKE}-3`, openaiApiKey: '' });
    expect(chain.value).toEqual({ apiKey: FAKE, geminiApiKey: `${FAKE}-3` });
    expect(localStorage.getItem(KEY)).not.toContain(FAKE);
    expect(loadSettings()).toMatchObject({ provider: 'gemini', apiKey: FAKE, geminiApiKey: `${FAKE}-3` });
    expect(loadSettings().openaiApiKey || '').toBe('');
  });

  it('never falls back to plaintext when a save is refused, and says so', async () => {
    const chain = keychain();
    await connectNativeProviderKeys(chain);
    chain.write.mockRejectedValue(new Error('keychain write failed'));
    await expect(saveSettings({ provider: 'anthropic', apiKey: FAKE })).rejects.toThrow(/keychain/i);
    expect(stored()).toEqual({ provider: 'anthropic' });
    expect(loadSettings().apiKey).toBe(FAKE);
  });

  it('does not erase keychain keys it was not allowed to read', async () => {
    const chain = keychain({ apiKey: FAKE });
    chain.read.mockRejectedValue(new Error('keychain read failed'));
    await connectNativeProviderKeys(chain);
    await expect(saveSettings({ provider: 'openai', apiKey: '' })).rejects.toThrow(/keychain/i);
    expect(chain.write).not.toHaveBeenCalled();
    expect(chain.value).toEqual({ apiKey: FAKE });
    expect(stored().provider).toBe('openai');
  });

  it('makes readers wait until the keychain has answered', async () => {
    let answer;
    const chain = keychain();
    chain.read.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    connectNativeProviderKeys(chain);
    let settled = false;
    const providers = getConfiguredProvidersDirect().then((list) => { settled = true; return list; });
    await Promise.resolve();
    expect(settled).toBe(false);
    answer({ apiKey: FAKE });
    expect((await providers).map((entry) => entry.provider)).toContain('anthropic');
    await providerKeysReady();
  });

  it('picks up a key another window saved', async () => {
    const chain = keychain();
    await connectNativeProviderKeys(chain);
    chain.value = { apiKey: FAKE };
    await refreshProviderKeys();
    expect(loadSettings().apiKey).toBe(FAKE);
  });

  it('keeps the extension and hosted web on their own storage', () => {
    saveSettings({ provider: 'anthropic', apiKey: FAKE });
    expect(stored().apiKey).toBe(FAKE);
  });

  it('allows the same secret fields in the desktop app', () => {
    const rust = readFileSync(resolve(process.cwd(), '../prompt-lab-desktop/src-tauri/src/provider_keys.rs'), 'utf8');
    const list = rust.match(/const FIELDS: [^=]+= \[([^\]]+)\]/)[1].match(/"([^"]+)"/g).map((name) => name.slice(1, -1));
    expect(list.sort()).toEqual([...PROVIDER_SECRET_FIELDS].sort());
  });
});
