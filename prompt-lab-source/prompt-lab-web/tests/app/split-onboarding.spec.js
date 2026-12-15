import { expect, test } from '@playwright/test';

// First-run activation in the default Split Pane: a fresh user with an empty
// Library must be able to load the starter draft, save it, and continue to
// Evaluate without switching layouts. production-activation.spec.js drives the
// same buttons against production; this spec covers them on every change.
const shotDir = process.env.PL_SHOT_DIR;

for (const viewport of [{ width: 375, height: 812 }, { width: 1440, height: 900 }]) {
  test(`first-run activation runway is reachable in the default Split Pane at ${viewport.width}px`, async ({ page }, testInfo) => {
    test.setTimeout(60_000);
    await page.addInitScript(() => {
      if (localStorage.getItem('__onboardingQA')) return;
      localStorage.setItem('__onboardingQA', '1');
      localStorage.setItem('pl2-library', '[]');
      localStorage.setItem('pl_telemetry_consent', 'denied');
    });
    await page.route('**/api/**', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
    await page.setViewportSize(viewport);
    await page.goto('/app/');
    await expect(page.locator('.pl-create-graphite')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('pl2-create-layout'))).toBeNull();
    const shot = async name => {
      if (!shotDir) return;
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${shotDir}/${name}-${viewport.width}.png` });
    };
    await shot('1-fresh');

    const runway = page.getByTestId('write-onboarding');
    const load = page.getByRole('button', { name: 'Load Starter Draft', exact: true });
    await expect(runway).toBeVisible();
    await expect(runway).toContainText('0/3');
    await expect(load).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save First Prompt', exact: true })).toHaveCount(0);
    await load.click();
    await expect(page.getByTestId('prompt-input')).not.toHaveValue('');
    await expect(runway).toContainText('1/3');
    await expect(load).toHaveCount(0);
    await shot('2-starter-loaded');

    await page.getByRole('button', { name: 'Save First Prompt', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Save as new prompt', exact: true });
    await dialog.getByRole('button', { name: /^Save as new prompt (?:Ctrl|⌘)\+S$/ }).click();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('pl2-library') || '[]').length)).toBe(1);
    // Onboarding is for an empty Library only, so the runway retires once the
    // first prompt is saved, exactly like the stacked layout's card.
    await expect(runway).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Editing context' })).toContainText('Editing saved prompt:');
    await shot('3-saved');

    // The runway never adds document scrolling or horizontal overflow.
    expect(await page.evaluate(() => ({
      x: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      y: document.documentElement.scrollHeight - document.documentElement.clientHeight,
    }))).toEqual({ x: 0, y: 0 });
  });
}

test('Dismiss hides the first-run runway in the Split Pane and it stays hidden after reload', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('__onboardingQA')) return;
    localStorage.setItem('__onboardingQA', '1');
    localStorage.setItem('pl2-library', '[]');
    localStorage.setItem('pl_telemetry_consent', 'denied');
  });
  await page.route('**/api/**', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/app/');
  await expect(page.getByTestId('write-onboarding')).toBeVisible();
  await page.getByTestId('write-onboarding').getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(page.getByTestId('write-onboarding')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.pl-create-graphite')).toBeVisible();
  await expect(page.getByTestId('write-onboarding')).toHaveCount(0);
});
