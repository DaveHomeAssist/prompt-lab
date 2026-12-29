import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { ARTIFACT_DIR } from './artifact-dir.js';
import { chooseMore, openGenerationSettings } from './write-screen.js';

// Local twin of the generation-defaults check in
// prompt-lab-extension/e2e/production-activation.spec.js.
// That spec signs into production with Clerk secrets. This one uses the
// hosted dev server, which is the same Write surface with Pro gates on.
//
// A stored enhMode of "json" or "concise" must come back as Expanded, and
// the removed "Format source as JSON" control must stay out of the panel.
// Copy as… remains, and its accessible name includes "JSON messages".


for (const width of [375, 1440]) {
  test(`restored generation defaults stay in the panel at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    await page.addInitScript((staleMode) => {
      localStorage.setItem('pl_telemetry_consent', 'denied');
      localStorage.setItem('pl2-telemetry', JSON.stringify({ telemetryEnabled: false, pendingEvents: [] }));
      localStorage.setItem('pl2-library', '[]');
      localStorage.setItem('pl2-session-pl2-session', JSON.stringify({ enhMode: staleMode }));
    }, width === 375 ? 'json' : 'concise');
    await page.route('**/api/proxy', (route) => route.abort());
    await page.goto('/app/');
    await expect(page.getByTestId('prompt-input')).toBeVisible();

    const settings = await openGenerationSettings(page);
    await expect(page.getByRole('radio', { name: 'General' })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'Image' })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Code' })).toBeVisible();
    await expect(settings.getByRole('combobox', { name: 'Provider', exact: true })).toBeVisible();
    const style = settings.getByRole('combobox', { name: 'Rewrite style', exact: true });
    await expect(style.locator('option:checked')).toHaveText('Expanded');
    await expect(style.locator('option')).toHaveText(['Expanded', 'Refined', 'Rebuilt']);
    const generationOptions = settings.getByTestId('more-generation-settings').locator('details').filter({ hasText: 'Generation options' });
    await generationOptions.locator('summary').click();
    await expect(generationOptions.getByRole('checkbox', { name: /Generate alternatives/ })).toBeChecked();
    await expect(generationOptions.getByRole('button', { name: 'Shorten source' })).toBeVisible();
    await expect(generationOptions.getByRole('button', { name: /JSON/i })).toHaveCount(0);

    await chooseMore(page, 'Preview and dictate');
    const copyAs = page.getByTestId('copy-as').getByRole('button');
    await expect(copyAs).toHaveAccessibleName(/JSON messages/);
    await expect(page.getByRole('button', { name: /JSON/i })).toHaveCount(1);
    await expect(page.getByTestId('copy-as').getByRole('button', { name: /JSON/i })).toHaveCount(1);

    if (width === 1440 && fs.existsSync('/opt/cursor')) {
      fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
      await copyAs.scrollIntoViewIfNeeded();
      await page.getByTestId('first-screen').screenshot({
        path: path.join(ARTIFACT_DIR, 'generation-options-copy-as.png'),
      });
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'generation-options-write-1440.png'),
      });
    }
  });
}
