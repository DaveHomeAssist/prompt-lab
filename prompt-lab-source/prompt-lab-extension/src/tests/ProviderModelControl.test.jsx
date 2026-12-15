import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import ProviderModelControl from '../ProviderModelControl.jsx';
import { PROVIDER_SETTINGS_KEY, readProviderChoice, writeProviderChoice } from '../lib/activeProviderChoice.js';

const m = { input: 'bg-slate-900', text: 'text-slate-100', textMuted: 'text-slate-400' };

describe('API provider control', () => {
  beforeEach(() => localStorage.removeItem(PROVIDER_SETTINGS_KEY));

  it('shows the saved provider and model and keeps other providers and keys', () => {
    localStorage.setItem(PROVIDER_SETTINGS_KEY, JSON.stringify({
      provider: 'anthropic',
      apiKey: 'sk-ant-fake',
      anthropicModel: 'claude-sonnet-4-6',
      openaiApiKey: 'sk-openai-fake',
      openaiModel: 'gpt-4o-mini',
      geminiApiKey: 'gemini-fake',
      geminiModel: 'gemini-2.5-pro',
      openrouterApiKey: 'or-fake',
      openrouterModel: 'anthropic/claude-sonnet-4.6',
    }));
    render(<ProviderModelControl m={m} />);
    expect(screen.getByRole('radio', { name: 'Anthropic' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'OpenAI' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Gemini' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'OpenRouter' })).toBeInTheDocument();
    expect(screen.getByLabelText('API model')).toHaveValue('claude-sonnet-4-6');

    fireEvent.click(screen.getByRole('radio', { name: 'OpenAI' }));
    expect(screen.getByLabelText('API model')).toHaveValue('gpt-4o-mini');
    fireEvent.change(screen.getByLabelText('API model'), { target: { value: 'gpt-4o' } });
    const saved = JSON.parse(localStorage.getItem(PROVIDER_SETTINGS_KEY));
    expect(saved).toMatchObject({
      provider: 'openai',
      openaiModel: 'gpt-4o',
      apiKey: 'sk-ant-fake',
      openaiApiKey: 'sk-openai-fake',
      geminiApiKey: 'gemini-fake',
      geminiModel: 'gemini-2.5-pro',
      openrouterApiKey: 'or-fake',
      openrouterModel: 'anthropic/claude-sonnet-4.6',
      anthropicModel: 'claude-sonnet-4-6',
    });
    expect(readProviderChoice()).toEqual({ provider: 'openai', model: 'gpt-4o' });

    fireEvent.click(screen.getByRole('radio', { name: 'Gemini' }));
    expect(readProviderChoice()).toEqual({ provider: 'gemini', model: 'gemini-2.5-pro' });
    fireEvent.click(screen.getByRole('radio', { name: 'OpenRouter' }));
    expect(readProviderChoice().provider).toBe('openrouter');
    expect(readProviderChoice().model).toBe('anthropic/claude-sonnet-4.6');
  });

  it('writes a provider choice without a browser window', () => {
    const storage = { value: null, getItem: () => storage.value, setItem: (_key, text) => { storage.value = text; } };
    expect(writeProviderChoice({ provider: 'gemini', model: 'gemini-2.5-flash' }, storage)).toEqual({
      provider: 'gemini', model: 'gemini-2.5-flash',
    });
    expect(JSON.parse(storage.value).geminiApiKey).toBeUndefined();
    expect(readProviderChoice(storage)).toEqual({ provider: 'gemini', model: 'gemini-2.5-flash' });
  });
});
