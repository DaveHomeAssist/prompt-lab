/**
 * @vitest-environment jsdom
 * @vitest-environment-options {"url": "https://promptlab.tools/"}
 */
// AN-04: GA4 loads only on production hosts, so these behaviour tests run as
// https://promptlab.tools. googleAnalyticsHostGate.test.js covers other hosts.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const script = readFileSync(resolve(
  process.cwd(),
  '../prompt-lab-web/public/google-analytics.js',
), 'utf8');
const measurementId = 'G-NDPSYQES8R';
const globalKeys = [
  'PromptLabGoogleAnalytics',
  'dataLayer',
  'gtag',
  `ga-disable-${measurementId}`,
];

function loadGoogleAnalytics() {
  window.eval(script);
}

function dataLayerEntries() {
  return window.dataLayer.map((entry) => Array.from(entry));
}

afterEach(() => {
  window.__promptLabUsageListener?.abort?.();
  delete window.__promptLabUsageListener;
  localStorage.clear();
  document.getElementById('promptlab-google-analytics')?.remove();
  document.getElementById('promptlab-analytics-consent')?.remove();
  document.getElementById('promptlab-analytics-consent-style')?.remove();
  globalKeys.forEach((key) => delete window[key]);
  window.history.replaceState({}, '', '/');
});

describe('Prompt Lab Google Analytics loader', () => {
  it('blocks the tag until consent is granted, then configures the configured stream', () => {
    loadGoogleAnalytics();

    expect(document.getElementById('promptlab-google-analytics')).toBeNull();
    expect(window[`ga-disable-${measurementId}`]).toBe(true);
    expect(dataLayerEntries()).toContainEqual([
      'consent',
      'default',
      expect.objectContaining({ analytics_storage: 'denied' }),
    ]);

    window.PromptLabGoogleAnalytics.setConsent(true);

    expect(window[`ga-disable-${measurementId}`]).toBe(false);
    expect(document.getElementById('promptlab-google-analytics')).toHaveAttribute(
      'src',
      `https://www.googletagmanager.com/gtag/js?id=${measurementId}`,
    );
    expect(dataLayerEntries()).toContainEqual([
      'config',
      measurementId,
    ]);
  });

  it('uses previously granted consent when the page loads', () => {
    localStorage.setItem('pl_telemetry_consent', 'granted');

    loadGoogleAnalytics();

    expect(document.getElementById('promptlab-google-analytics')).not.toBeNull();
    expect(window[`ga-disable-${measurementId}`]).toBe(false);
    expect(dataLayerEntries()).toContainEqual([
      'consent',
      'update',
      expect.objectContaining({ analytics_storage: 'granted' }),
    ]);
  });

  it('offers an explicit choice on public pages and activates GA4 only after approval', () => {
    loadGoogleAnalytics();

    const prompt = document.getElementById('promptlab-analytics-consent');
    expect(prompt).not.toBeNull();
    expect(document.getElementById('promptlab-google-analytics')).toBeNull();

    prompt.querySelector('[data-action="allow"]').click();

    expect(localStorage.getItem('pl_telemetry_consent')).toBe('granted');
    expect(document.getElementById('promptlab-google-analytics')).not.toBeNull();
    expect(document.getElementById('promptlab-analytics-consent')).toBeNull();
  });

  it('leaves the existing app consent prompt as the only choice on /app/', () => {
    window.history.replaceState({}, '', '/app/');

    loadGoogleAnalytics();

    expect(document.getElementById('promptlab-analytics-consent')).toBeNull();
  });

  it('does not send signup_started before consent, and sends it once after', async () => {
    window.history.replaceState({}, '', '/app/');
    const calls = [];
    window.fetch = (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) });
      return Promise.resolve({ ok: true });
    };
    document.body.innerHTML = '<button type="button">Sign up</button>';
    loadGoogleAnalytics();

    document.querySelector('button').click();
    expect(calls).toEqual([]);

    localStorage.setItem('pl_telemetry_consent', 'granted');
    document.querySelector('button').click();
    document.querySelector('button').click();

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('/api/telemetry');
    expect(calls[0].body).toMatchObject({
      event: 'signup_started',
      surface: 'web',
      telemetryEnabled: true,
      context: {},
    });
    expect(calls[0].body.deviceId).toMatch(/^pldev-/);
    expect(JSON.stringify(calls[0].body)).not.toContain('@');
    document.body.innerHTML = '';
  });
});
