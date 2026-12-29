import { expect, test } from '@playwright/test';
import { switchTheme } from './theme-toggle.js';
import { openSettings } from './write-screen.js';

async function settle(page, selector) {
  const target = page.locator(selector).first();
  await expect.poll(() => target.evaluate(el =>
    el.getAnimations({ subtree: true }).filter(animation => {
      const timing = animation.effect?.getComputedTiming?.();
      return timing && Number.isFinite(timing.endTime) && !['finished', 'idle'].includes(animation.playState);
    }).length,
  )).toBe(0);
}

async function surfacePaint(page, selector) {
  await settle(page, selector);
  return page.locator(selector).evaluate(el => {
    const style = getComputedStyle(el);
    const match = style.backgroundColor.match(/rgba?\(([^)]+)\)/);
    const parts = match ? match[1].split(',').map(part => Number(part.trim())) : [];
    const alpha = parts.length === 4 ? parts[3] : 1;
    return { opacity: style.opacity, alpha, background: style.backgroundColor };
  });
}

test('default Split Pane shows the result empty state at 1440 and 375', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    localStorage.setItem('pl_telemetry_consent', 'denied');
    localStorage.setItem('pl2-palette', JSON.stringify('ember'));
    // A saved prompt with no result yet keeps its full workspace.
    localStorage.setItem('pl2-library', JSON.stringify([{ id: 'saved', title: 'Saved draft', original: 'Saved draft text.', enhanced: '', tags: [], versions: [] }]));
    localStorage.setItem('pl2-session-pl2-session', JSON.stringify({
      raw: 'Saved draft text.', enhanced: '', tab: 'editor', variants: [], resultMeta: null, editingId: 'saved',
    }));
  });
  await page.route('**/api/**', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/app/');
  await expect(page.locator('.pl-create-graphite')).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('pl2-create-layout'))).toBeNull();

  const empty = page.getByTestId('split-result-empty');
  const input = page.getByTestId('prompt-input');
  await expect(empty).toBeVisible();
  await expect(empty).toContainText('Expanded, Refined, and Rebuilt show up in this pane after you click Refine Prompt or press Ctrl+Enter.');
  await expect(empty.getByRole('list', { name: 'Result types' })).toBeVisible();
  const inputBox = await input.boundingBox();
  const emptyBox = await empty.boundingBox();
  const sourcePane = await page.locator('#create-source-pane').boundingBox();
  const resultPane = await page.locator('#create-result-pane').boundingBox();
  const frameBox = await page.locator('.pl-create-result-frame').boundingBox();
  expect(emptyBox.x).toBeGreaterThan(inputBox.x + inputBox.width - 8);
  expect(await page.locator('#create-result-pane').evaluate(el => getComputedStyle(el).display)).toBe('flex');
  expect(Math.abs(sourcePane.height - resultPane.height)).toBeLessThan(2);
  expect(frameBox.height).toBeGreaterThan(resultPane.height - 4);
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight,
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.width);
  expect(overflow.scrollHeight).toBeLessThanOrEqual(overflow.height);

  const workspace = await surfacePaint(page, '#prompt-lab-main');
  expect(workspace.opacity).toBe('1');
  await page.screenshot({ path: testInfo.outputPath('split-result-empty-1440.png'), animations: 'disabled' });

  await page.setViewportSize({ width: 900, height: 900 });
  await page.getByRole('group', { name: 'Workspace pane' }).getByRole('button', { name: 'Source', exact: true }).click();
  await expect(input).toBeVisible();
  await expect(empty).toBeHidden();
  expect(await page.locator('#create-result-pane').evaluate(el => getComputedStyle(el).display)).toBe('none');
  await page.getByRole('group', { name: 'Workspace pane' }).getByRole('button', { name: 'Result', exact: true }).click();
  await expect(empty).toBeVisible();
  await expect(input).toBeHidden();
  expect(await page.locator('#create-result-pane').evaluate(el => getComputedStyle(el).display)).toBe('flex');

  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('group', { name: 'Workspace pane' }).getByRole('button', { name: 'Result', exact: true }).click();
  await expect(empty).toBeVisible();
  await expect(empty).toContainText('Refine Prompt');
  await expect(input).toBeHidden();
  const narrow = await empty.boundingBox();
  expect(narrow.width).toBeGreaterThan(280);
  expect(narrow.width).toBeLessThan(375);

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(input).toBeVisible();
  await expect(empty).toBeVisible();

  await switchTheme(page, 'dark');
  await expect(page.locator('.pl-app-shell')).toHaveAttribute('data-theme', 'dark');
  await openSettings(page);
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();
  const darkModal = await surfacePaint(page, '.pl-modal-panel');
  expect(darkModal.opacity).toBe('1');
  expect(darkModal.alpha).toBe(1);
  await page.getByRole('button', { name: 'Close settings' }).click();
  await expect(dialog).toBeHidden();

  await switchTheme(page, 'light');
  await expect(page.locator('.pl-app-shell')).toHaveAttribute('data-theme', 'light');
  await openSettings(page);
  await expect(dialog).toBeVisible();
  const lightModal = await surfacePaint(page, '.pl-modal-panel');
  expect(lightModal.opacity).toBe('1');
  expect(lightModal.alpha).toBe(1);
  expect(lightModal.background).toMatch(/255,\s*255,\s*255/);
  await page.screenshot({ path: testInfo.outputPath('settings-modal-1440.png'), animations: 'disabled' });
});
