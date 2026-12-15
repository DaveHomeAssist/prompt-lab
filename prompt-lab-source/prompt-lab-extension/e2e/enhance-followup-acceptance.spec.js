import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test } from '@playwright/test';
import {
  ENHANCED,
  FOLLOW_UP_PROMPT,
  VIEWPORTS,
  fixtureResponseFor,
  runEnhanceFollowUpJourney,
} from '../../tests/enhance-followup-matrix.mjs';

const extensionPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');

// The packaged extension does not consult the dev-only provider fixture, so
// the page answers MODEL_REQUEST locally. Other extension messages still go
// to the worker. External URLs are aborted, so a missed model call cannot
// leave the machine.

for (const viewport of VIEWPORTS) {
  test(`enhance input to follow-up acceptance at ${viewport.width}px`, async () => {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'promptlab-enhance-followup-'));
    const context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      headless: true,
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
      ],
    });
    try {
      const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.addInitScript(() => {
        localStorage.setItem('pl_telemetry_consent', 'denied');
        localStorage.setItem('pl2-telemetry', JSON.stringify({ consent: 'denied' }));
        localStorage.setItem('pl2-write-onboarding-dismissed', 'true');
      });
      await page.route('**/*', async (route) => {
        const url = route.request().url();
        if (url.startsWith('chrome-extension://') || url.startsWith('data:') || url.startsWith('blob:')) {
          await route.continue();
          return;
        }
        await route.abort();
      });
      await page.goto(`chrome-extension://${new URL(worker.url()).host}/panel.html`);
      await page.evaluate((responses) => {
        const original = chrome.runtime.sendMessage.bind(chrome.runtime);
        window.__fixtureCalls = [];
        chrome.runtime.sendMessage = (message, callback) => {
          if (message?.type === 'MODEL_REQUEST') {
            const system = String(message.payload?.system || '');
            const kind = system.includes('FOLLOW-UP') ? 'follow-up' : 'enhance';
            window.__fixtureCalls.push(kind);
            const data = responses[kind];
            setTimeout(() => callback?.({ data }), 0);
            return undefined;
          }
          if (message?.type === 'MODEL_ABORT') {
            callback?.({ ok: true });
            return undefined;
          }
          return original(message, callback);
        };
      }, {
        enhance: fixtureResponseFor({ system: '' }),
        'follow-up': fixtureResponseFor({ system: 'FOLLOW-UP prompts' }),
      });

      const shot = `${process.env.PROMPT_LAB_ARTIFACT_DIR || '/opt/cursor/artifacts'}/enhance-followup-extension-${viewport.width}.png`;
      const result = await runEnhanceFollowUpJourney(page, { screenshotPath: shot });

      expect(result.enhanced).toBe(ENHANCED);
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
    } finally {
      await context.close();
      fs.rmSync(profile, { recursive: true, force: true });
    }
  });
}
