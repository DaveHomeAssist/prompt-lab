import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test } from '@playwright/test';
import { ENHANCED, fixtureResponseFor } from '../../tests/enhance-followup-matrix.mjs';

const extensionPath = fileURLToPath(new URL('../dist', import.meta.url));

test('Enhance opens in Split Pane and remembers the layout setting', async ({}, testInfo) => {
  const profile = await mkdtemp(path.join(tmpdir(), 'promptlab-enhance-split-'));
  let context;

  try {
    context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.addInitScript(() => {
      localStorage.setItem('pl_telemetry_consent', 'denied');
      localStorage.setItem('pl2-write-onboarding-dismissed', 'true');
    });
    await page.route(/^https?:/, route => route.abort());
    await page.setViewportSize({ width: 1100, height: 800 });
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/panel.html`);

    const source = page.getByRole('region', { name: 'Source prompt', exact: true });
    const result = page.getByRole('region', { name: 'Enhanced result', exact: true });
    const switcher = page.getByRole('group', { name: 'Workspace pane' });
    await expect(source).toBeVisible();
    await expect(result).toBeVisible();
    await expect(switcher).toBeHidden();
    expect((await result.boundingBox()).x).toBeGreaterThan((await source.boundingBox()).x);
    await page.screenshot({ path: testInfo.outputPath('enhance-wide.png'), animations: 'disabled' });

    await page.setViewportSize({ width: 400, height: 800 });
    await expect(switcher).toBeVisible();
    await expect(source).toBeVisible();
    await expect(result).toBeHidden();
    await page.evaluate(response => {
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = (message, callback) => {
        if (message?.type !== 'MODEL_REQUEST') return send(message, callback);
        setTimeout(() => callback({ data: response }), 0);
      };
    }, fixtureResponseFor({ system: '' }));
    const draft = 'Write a concise release checklist for a small software team.';
    await page.getByTestId('prompt-input').fill(draft);
    await page.getByTestId('refine-action').click();
    await expect(switcher.getByRole('button', { name: 'Result' })).toHaveAttribute('aria-pressed', 'true');
    await expect(result.getByTestId('output-textarea')).toHaveValue(ENHANCED);
    await page.screenshot({ path: testInfo.outputPath('enhance-narrow.png'), animations: 'disabled' });
    await switcher.getByRole('button', { name: 'Source' }).click();
    await expect(source.getByTestId('prompt-input')).toHaveValue(draft);

    const settings = page.getByRole('button', { name: 'Settings', exact: true });
    const toggle = page.getByRole('checkbox', { name: /Two-pane Create workspace/ });
    await settings.click();
    await expect(toggle).toBeChecked();
    await toggle.uncheck();
    await page.reload();
    await expect(page.getByTestId('prompt-input')).toBeVisible();
    await expect(switcher).toHaveCount(0);
    await settings.click();
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    await expect(switcher).toBeVisible();
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  }
});
