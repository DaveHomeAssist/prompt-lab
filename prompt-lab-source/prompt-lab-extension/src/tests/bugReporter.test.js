import { describe, expect, it, vi } from 'vitest';
import {
  redactReportField,
  resolveBugReportEndpoint,
  submitBugReport,
} from '../lib/bugReporter.js';
import { prepareBugReport } from '../../../shared/bugReportText.js';

const FAKE_KEY = 'sk-ant-api03-FAKEKEYONLY0001';

describe('bugReporter', () => {
  it('uses the page origin on the web and the hosted route everywhere else', () => {
    expect(resolveBugReportEndpoint({
      shell: 'web',
      locationOrigin: 'https://promptlab.tools',
    })).toBe('https://promptlab.tools/api/bug-report');
    expect(resolveBugReportEndpoint({
      shell: 'extension',
      locationOrigin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    })).toBe('https://promptlab.tools/api/bug-report');
    expect(resolveBugReportEndpoint({
      shell: 'desktop',
      locationOrigin: 'tauri://localhost',
    })).toBe('https://promptlab.tools/api/bug-report');
  });

  it('redacts a report before sending and leaves prompt text out until asked', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, url: 'https://github.com/DaveHomeAssist/prompt-lab/issues/9' }),
    });
    await submitBugReport({
      summary: 'Broken save',
      steps: `Contact steps-user@example.com and the key ${FAKE_KEY}`,
      email: 'reply-to@example.com',
      prompt: 'private-prompt-body',
      libraryItem: { title: 'Item', original: 'library-body', enhanced: '' },
      includeSensitive: false,
      context: { appVersion: '1.9.0', shell: 'web', browser: 'Browser', route: '#/create' },
    }, { fetchImpl, shell: 'web', locationOrigin: 'https://promptlab.tools' });

    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body.summary).toBe('Broken save');
    expect(body.steps.includes(FAKE_KEY)).toBe(false);
    expect(body.steps.includes('steps-user@example.com')).toBe(false);
    expect(body.email).toBe('reply-to@example.com');
    expect(body.attachment).toBeNull();
    expect(body.includeSensitive).toBe(false);
    expect(JSON.stringify(body).includes('private-prompt-body')).toBe(false);
    expect(JSON.stringify(body).includes('library-body')).toBe(false);
  });

  it('falls back to a prefilled GitHub issue URL when the route is not configured', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({ error: 'Bug reporting is not configured.', fallback: true, configured: false }),
    });
    const result = await submitBugReport({
      summary: 'Palette misses a command',
      steps: 'Open the command palette.',
      prompt: 'private-prompt-body',
      includeSensitive: false,
      context: { appVersion: '1.9.0', shell: 'web', browser: 'Browser', route: '#/create' },
    }, { fetchImpl, shell: 'web', locationOrigin: 'https://promptlab.tools' });

    expect(result.fallback).toBe(true);
    expect(result.url.startsWith('https://github.com/DaveHomeAssist/prompt-lab/issues/new?')).toBe(true);
    expect(result.url.includes('private-prompt-body')).toBe(false);
    expect(result.url.includes('labels=bug-report')).toBe(true);
  });

  it('falls back when the network request fails', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const result = await submitBugReport({
      summary: 'Offline report',
      steps: 'Turn the network off.',
      context: { appVersion: '1.9.0', shell: 'desktop', browser: 'Browser', route: '#/create' },
    }, { fetchImpl, shell: 'desktop', locationOrigin: 'tauri://localhost' });
    expect(result.fallback).toBe(true);
    expect(result.url.includes('Offline+report') || result.url.includes('Offline%20report')).toBe(true);
  });

  it('does not attach library contents until the box is ticked', () => {
    const hidden = prepareBugReport({
      summary: 'Library',
      steps: 'Open it.',
      libraryItem: { title: 'Secret title', original: 'library-body', enhanced: 'enhanced-body' },
      includeSensitive: false,
    }, redactReportField);
    expect(hidden.attachment).toBeNull();
    const shown = prepareBugReport({
      summary: 'Library',
      steps: 'Open it.',
      libraryItem: { title: 'Secret title', original: `library-body ${FAKE_KEY}`, enhanced: '' },
      includeSensitive: true,
    }, redactReportField);
    expect(shown.attachment.libraryTitle).toBe('Secret title');
    expect(shown.attachment.libraryOriginal.includes(FAKE_KEY)).toBe(false);
    expect(shown.attachment.libraryOriginal.includes('library-body')).toBe(true);
  });
});
