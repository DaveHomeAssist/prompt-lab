import { describe, expect, it } from 'vitest';
import {
  HOSTED_DEFAULT_MODEL,
  HOSTED_DEFAULT_PROVIDER,
  HOSTED_PROVIDER_CATALOGUE,
  applyHostedCatalogue,
  hostedProviderChoice,
  splitHostedProviders,
} from '../lib/hostedModels.js';

const anthropic = {
  id: 'anthropic',
  label: 'Anthropic',
  live: true,
  default: true,
  defaultModel: HOSTED_DEFAULT_MODEL,
  models: [{ id: HOSTED_DEFAULT_MODEL, label: 'Claude Sonnet 4.6', input: 3, output: 15 }],
};
const openai = {
  id: 'openai',
  label: 'OpenAI',
  live: true,
  default: false,
  defaultModel: 'gpt-4o-mini',
  models: [{ id: 'gpt-4o-mini', label: 'GPT-4o mini', input: 0.15, output: 0.6 }],
};

describe('hosted catalogue selection', () => {
  it('keeps Anthropic as the only hosted provider when the catalogue is the older model list', () => {
    const split = splitHostedProviders({ models: anthropic.models });
    expect(split.live.map(provider => provider.id)).toEqual(['anthropic']);
    expect(split.unavailable).toEqual([]);
    expect(applyHostedCatalogue({ provider: 'openai', openaiModel: 'gpt-4o' }, { models: anthropic.models })).toMatchObject({
      provider: 'anthropic',
    });
  });

  it('keeps a live saved provider and returns anything else to Anthropic', () => {
    const data = {
      providers: [
        anthropic,
        openai,
        { id: 'gemini', label: 'Google Gemini', live: false, reason: 'Hosted Google Gemini is not configured.' },
      ],
    };
    expect(splitHostedProviders(data).live.map(provider => provider.id)).toEqual(['anthropic', 'openai']);
    expect(splitHostedProviders(data).unavailable.map(provider => provider.reason)).toEqual([
      'Hosted Google Gemini is not configured.',
    ]);
    expect(applyHostedCatalogue({ provider: 'openai', openaiModel: 'gpt-4o-mini' }, data)).toMatchObject({
      provider: 'openai',
      openaiModel: 'gpt-4o-mini',
    });
    expect(applyHostedCatalogue({ provider: 'gemini', geminiModel: 'gemini-2.5-pro' }, data)).toMatchObject({
      provider: 'anthropic',
      anthropicModel: HOSTED_DEFAULT_MODEL,
    });
    expect(applyHostedCatalogue({ provider: 'ollama' }, data).provider).toBe(HOSTED_DEFAULT_PROVIDER);
    expect(hostedProviderChoice('ollama')).toBe('anthropic');
    expect(hostedProviderChoice('openrouter')).toBe('openrouter');
  });

  it('uses the cheap hosted default when a live provider has no listed model saved', () => {
    const data = { providers: [anthropic, openai] };
    expect(applyHostedCatalogue({ provider: 'openai', openaiModel: 'gpt-4.1' }, data).openaiModel).toBe('gpt-4o-mini');
  });

  it('does not keep a default the filtered catalogue removed', () => {
    const data = {
      providers: [{
        id: 'openai',
        label: 'OpenAI',
        live: true,
        defaultModel: 'gpt-4o-mini',
        models: [{ id: 'gpt-4o', label: 'GPT-4o', input: 2.5, output: 10 }],
      }],
    };
    expect(applyHostedCatalogue({ provider: 'openai' }, data).openaiModel).toBe('gpt-4o');
  });

  it('lists every hosted provider once, with Anthropic first and its existing default', () => {
    expect(HOSTED_PROVIDER_CATALOGUE.map(provider => provider.id)).toEqual(['anthropic', 'openai', 'gemini', 'openrouter']);
    expect(HOSTED_PROVIDER_CATALOGUE[0].defaultModel).toBe(HOSTED_DEFAULT_MODEL);
    expect(HOSTED_PROVIDER_CATALOGUE.find(provider => provider.id === 'openai').defaultModel).toBe('gpt-6.2-astra');
    expect(HOSTED_PROVIDER_CATALOGUE.find(provider => provider.id === 'gemini').defaultModel).toBe('gemini-4-carbon');
    expect(HOSTED_PROVIDER_CATALOGUE.find(provider => provider.id === 'openrouter').defaultModel).toBe('anthropic/claude-fable-5.2');
    expect(HOSTED_PROVIDER_CATALOGUE.map(provider => provider.envVar)).toEqual([
      'ANTHROPIC_API_KEY',
      'OPENAI_API_KEY',
      'GEMINI_API_KEY',
      'OPENROUTER_API_KEY',
    ]);
  });
});
