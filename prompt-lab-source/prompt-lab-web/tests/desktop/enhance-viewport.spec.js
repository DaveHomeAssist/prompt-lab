import { expect, test } from '@playwright/test';
import {
  DRAFT, ENHANCED, fixtureResponseFor, installQuietWorkspace,
} from '../../../tests/enhance-followup-matrix.mjs';

const sizes = [
  { width: 1100, height: 800 },
  { width: 1100, height: 600 },
  { width: 360, height: 600 },
  { width: 1440, height: 900 },
  { width: 360, height: 568, notices: true },
];

async function expectLockedViewport(page) {
  expect(await page.evaluate(() => {
    const { clientHeight, clientWidth, scrollHeight, scrollWidth } = document.documentElement;
    return [scrollHeight - clientHeight, scrollWidth - clientWidth, window.scrollY, window.scrollX];
  })).toEqual([0, 0, 0, 0]);
}

for (const viewport of sizes) {
  test(`Enhance fits the desktop window at ${viewport.width} × ${viewport.height}`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.addInitScript(installQuietWorkspace);
    await page.addInitScript(() => {
      localStorage.setItem('pl2-provider-settings', JSON.stringify({
        provider: 'anthropic', apiKey: 'local-fixture-key',
      }));
    });
    if (viewport.notices) {
      await page.addInitScript(() => {
        sessionStorage.setItem('pl2-draft-reset-recovery-v1', JSON.stringify({
          reason: 'navigation',
          editor: { raw: 'Disposable draft from before navigation.' },
        }));
      });
    }
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === baseURL) return route.continue();
      return route.abort();
    });
    await page.route('https://api.anthropic.com/v1/messages', route => {
      if (route.request().method() === 'OPTIONS') {
        return route.fulfill({
          status: 204,
          headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
        });
      }
      const payload = route.request().postDataJSON();
      const response = fixtureResponseFor(payload);
      const headers = { 'access-control-allow-origin': '*' };
      if (!payload.stream) return route.fulfill({ headers, json: response });
      const events = [
        { type: 'content_block_delta', delta: { type: 'text_delta', text: response.content[0].text } },
        { type: 'message_stop' },
      ];
      return route.fulfill({
        headers,
        contentType: 'text/event-stream',
        body: events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''),
      });
    });
    await page.goto('/');

    const editor = page.getByTestId('prompt-input');
    const refine = page.getByTestId('refine-action');
    const settings = page.getByRole('button', { name: 'Generation settings', exact: true });
    await editor.fill(DRAFT);
    await expect(editor).toBeInViewport({ ratio: 1 });
    if (!viewport.notices) expect((await editor.boundingBox()).height).toBeGreaterThanOrEqual(48);
    await expect(refine).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'Save as new prompt', exact: true })).toBeInViewport({ ratio: 1 });
    await expectLockedViewport(page);

    await settings.click();
    const settingsDialog = page.getByRole('dialog', { name: 'Generation settings', exact: true });
    await expect(settingsDialog.getByRole('radiogroup', { name: 'Task type' })).toBeVisible();
    await expect(settingsDialog.getByTestId('run-cost-estimate')).toBeVisible();
    await settingsDialog.getByRole('button', { name: 'Close settings' }).click();
    await expect(settings).toBeFocused();
    await page.screenshot({ path: testInfo.outputPath('enhance-source.png'), animations: 'disabled' });

    await refine.click();
    const result = page.getByRole('region', { name: 'Enhanced result', exact: true });
    await expect(result.getByTestId('output-textarea')).toHaveValue(ENHANCED);
    await expect(result.getByTestId('output-textarea')).toBeInViewport({ ratio: viewport.height === 600 ? 0.5 : 0.1 });
    await expect(result.getByTestId('save-to-library')).toBeInViewport({ ratio: 1 });
    await expectLockedViewport(page);
    // The result review scrolls inside the locked window, so a real wheel must
    // reach its last control.
    const review = page.locator('#create-result-review');
    const reviewBox = await review.boundingBox();
    const close = review.getByTestId('close-result');
    await page.mouse.move(reviewBox.x + reviewBox.width / 2, reviewBox.y + reviewBox.height - 8);
    await expect(async () => {
      await page.mouse.wheel(0, 400);
      await expect(close).toBeInViewport({ ratio: 1, timeout: 100 });
    }).toPass({ timeout: 10_000 });
    await expectLockedViewport(page);
    if (viewport.notices) {
      await result.getByTestId('save-to-library').click();
      const receipt = page.getByRole('region', { name: /Saved .+ version/ });
      const recovery = page.getByRole('button', { name: 'Restore previous draft' });
      await expect(receipt).toBeInViewport({ ratio: 1 });
      await expect(recovery).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('button', { name: 'Refine again', exact: true })).toBeInViewport({ ratio: 1 });
      await expect(result.getByTestId('save-to-library')).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: testInfo.outputPath('enhance-result-notices.png'), animations: 'disabled' });

      await page.getByRole('button', { name: 'Source', exact: true }).click();
      await expect(refine).toBeInViewport({ ratio: 1 });
      await expect(receipt).toBeInViewport({ ratio: 1 });
      await expect(recovery).toBeInViewport({ ratio: 1 });
      await expectLockedViewport(page);
    }
    await page.screenshot({ path: testInfo.outputPath('enhance-result.png'), animations: 'disabled' });
  });
}
