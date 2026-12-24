import { describe, expect, it } from 'vitest';
import { decodeShare } from '../promptUtils.js';
import { buildShareUrl, shareNeedsWarning } from '../lib/shareLink.js';

const entry = { title: 'Brief', original: 'Draft {{topic}}', enhanced: 'Write a brief on {{topic}}', variants: [], tags: ['ops'], notes: '' };
const payloadOf = (url) => decodeShare(url.split('#share=')[1]);

describe('buildShareUrl', () => {
  it('keeps the current address on the hosted app', () => {
    const url = buildShareUrl(entry, { isWeb: true, location: { origin: 'https://promptlab.tools', pathname: '/app/' } });
    expect(url).toMatch(/^https:\/\/promptlab\.tools\/app\/#share=/);
    expect(payloadOf(url)).toMatchObject({ title: 'Brief', original: entry.original, enhanced: entry.enhanced, tags: ['ops'] });
  });

  it.each([
    ['extension', { origin: 'chrome-extension://abcdef', pathname: '/panel.html' }],
    ['desktop app', { origin: 'tauri://localhost', pathname: '/' }],
    ['Windows desktop app', { origin: 'http://tauri.localhost', pathname: '/' }],
  ])('points at the hosted app from the %s, where the local address opens for nobody else', (_surface, location) => {
    const url = buildShareUrl(entry, { isWeb: false, location });
    expect(url).toMatch(/^https:\/\/promptlab\.tools\/app\/#share=/);
    expect(payloadOf(url).title).toBe('Brief');
  });

  it('returns null without a prompt', () => {
    expect(buildShareUrl(null)).toBeNull();
  });
});

describe('shareNeedsWarning', () => {
  it.each([
    ['title', { title: 'password reset for ops' }],
    ['prompt text', { original: 'api_key: abc' }],
    ['result', { enhanced: `Use sk-ant-${'x'.repeat(40)}` }],
    ['notes', { notes: 'secret client detail' }],
    ['variant', { variants: [{ label: 'B', content: 'Bearer token goes here' }] }],
    ['email address', { notes: 'Send to pat@example.com' }],
  ])('flags a sensitive value in the %s', (_field, patch) => {
    expect(shareNeedsWarning({ ...entry, ...patch })).toBe(true);
  });

  it('stays quiet for an ordinary prompt', () => {
    expect(shareNeedsWarning(entry)).toBe(false);
  });
});
