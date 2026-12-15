import { expect, test } from '@playwright/test';
import { ARTIFACT_DIR } from './artifact-dir.js';
import {
  ENHANCED,
  FOLLOW_UP_PROMPT,
  VIEWPORTS,
  fixtureTextFor,
  runEnhanceFollowUpJourney,
} from '../../../tests/enhance-followup-matrix.mjs';

// Hosted /app uses the dev server, where the provider fixture is consulted
// before any network transport. POST /api/proxy is aborted so a missed fixture
// cannot become a live provider call. GET stays local and returns no models.

for (const viewport of VIEWPORTS) {
  test(`enhance input to follow-up acceptance at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const leaked = [];
    await page.addInitScript(({ texts }) => {
      localStorage.setItem('pl_telemetry_consent', 'denied');
      localStorage.setItem('pl2-telemetry', JSON.stringify({ consent: 'denied' }));
      localStorage.setItem('pl2-write-onboarding-dismissed', 'true');
      window.__fixtureCalls = [];
      window.__PROMPTLAB_PROVIDER_FIXTURE__ = async (payload, options) => {
        const system = String(payload?.system || '');
        const kind = system.includes('FOLLOW-UP') ? 'follow-up' : 'enhance';
        window.__fixtureCalls.push(kind);
        const text = texts[kind];
        if (typeof options?.onChunk === 'function') options.onChunk(text, text);
        return {
          content: [{ type: 'text', text }],
          provider: 'fixture',
          model: 'fixture-model',
          usage: { input: 24, output: 48, total: 72 },
        };
      };
    }, {
      texts: {
        enhance: fixtureTextFor({ system: '' }),
        'follow-up': fixtureTextFor({ system: 'FOLLOW-UP prompts' }),
      },
    });
    await page.route('**/api/**', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({ json: { models: [] } });
        return;
      }
      leaked.push(route.request().url());
      await route.abort();
    });

    await page.goto('/app/');
    const shot = `${ARTIFACT_DIR}/enhance-followup-web-${viewport.width}.png`;
    const result = await runEnhanceFollowUpJourney(page, { screenshotPath: shot });

    expect(result.enhanced).toBe(ENHANCED);
    expect(await page.getByTestId('prompt-input').inputValue()).toBe(FOLLOW_UP_PROMPT);
    expect(result.draftAfterUse).toBe(FOLLOW_UP_PROMPT);
    expect(result.liveText.join('\n')).toMatch(/Enhancement complete/);
    expect(result.focusAfterEnhance.inResult, JSON.stringify(result.focusAfterEnhance)).toBe(true);
    expect(result.focusAfterSuggest.inPanel, JSON.stringify(result.focusAfterSuggest)).toBe(true);
    expect(result.focusAfterUse).toBe('prompt-input');
    expect(result.labels).toEqual({
      suggest: true, use: true, composer: true, copy: true, save: true, source: true,
    });
    expect(result.layout.problems, JSON.stringify(result.layout, null, 2)).toEqual([]);
    expect(result.layout.count).toBeGreaterThanOrEqual(5);
    expect(result.horizontalOverflow).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => window.__fixtureCalls)).toEqual(['enhance', 'follow-up']);
    expect(leaked, 'fixture provider must answer Enhance and follow-up; no proxy POST').toEqual([]);
  });
}
