import { describe, expect, it } from 'vitest';
import { normalizeError } from '../lib/errorTaxonomy.js';

describe('stream error taxonomy', () => {
  it.each([
    'BodyStreamBuffer was aborted',
    'The response stream was terminated',
  ])('classifies an interrupted provider stream as retryable network failure: %s', (message) => {
    expect(normalizeError(new TypeError(message), 'anthropic')).toMatchObject({
      name: 'AppError',
      category: 'network',
      retryable: true,
      source: 'anthropic',
    });
  });

  it('says the response stopped, not that the provider was unreachable, once text arrived', () => {
    const cut = Object.assign(new TypeError('network error'), { interrupted: true, partialText: 'Half an answer' });
    const error = normalizeError(cut, 'anthropic');
    expect(error).toMatchObject({
      category: 'network',
      code: 'stream_interrupted',
      retryable: true,
      userMessage: 'The response stopped before it finished. The text that arrived is kept.',
    });
    expect(error.actions).toEqual(['continue', 'retry']);
    expect([error.userMessage, ...error.suggestions].join(' ')).not.toMatch(/connection|VPN|firewall/i);
  });

  it('still points at the connection when nothing arrived', () => {
    const failed = Object.assign(new TypeError('network error'), { interrupted: true, partialText: '' });
    expect(normalizeError(failed, 'anthropic').userMessage).toBe('Could not reach anthropic. Check your connection.');
  });
});
