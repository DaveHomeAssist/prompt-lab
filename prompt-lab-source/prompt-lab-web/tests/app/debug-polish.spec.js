import { expect, test } from '@playwright/test';
import { fixtureTextFor } from '../../../tests/enhance-followup-matrix.mjs';
import { openSettings } from './write-screen.js';

// Debug and polish pass (Dec 8, 2026): regressions found walking the hosted
// app at 375px and 1440px as a fresh user and with a few saved prompts.
const TEXT = 'Write a concise release note for the new export feature. Audience: existing users.';
const SEED = [1, 2, 3].map((i) => ({
  id: `seed-${i}`,
  title: `Seed prompt ${i} with a fairly long title`,
  original: TEXT,
  enhanced: `${TEXT} Enhanced.`,
  tags: ['Writing'],
}));

async function open(page, viewport, library = SEED) {
  await page.addInitScript(({ library, enhanced }) => {
    // Local provider fixture (consulted before any network transport).
    window.__PROMPTLAB_PROVIDER_FIXTURE__ = async (payload, options) => {
      if (typeof options?.onChunk === 'function') options.onChunk(enhanced, enhanced);
      return { content: [{ type: 'text', text: enhanced }], provider: 'fixture', model: 'fixture-model', usage: { input: 1, output: 1, total: 2 } };
    };
    if (sessionStorage.getItem('__polishSeeded')) return;
    sessionStorage.setItem('__polishSeeded', '1');
    localStorage.setItem('pl_telemetry_consent', 'denied');
    localStorage.setItem('pl2-write-onboarding-dismissed', 'true');
    localStorage.setItem('pl2-library', JSON.stringify(library));
  }, { library, enhanced: fixtureTextFor({ system: '' }) });
  await page.route('**/api/**', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
  await page.setViewportSize(viewport);
  await page.goto('/app/');
  await expect(page.locator('.pl-create-graphite')).toBeVisible();
}

test('phone bottom navigation stays usable while the Library inspector is open', async ({ page }) => {
  await open(page, { width: 375, height: 812 });
  const nav = page.getByRole('navigation', { name: 'Primary mobile navigation' });
  await nav.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByText('Seed prompt 1 with a fairly long title').first().click();
  const inspector = page.getByRole('dialog', { name: /Seed prompt 1/ });
  await expect(inspector).toBeVisible();
  // The bar is painted under the inspector, so it must not be dead.
  await expect(nav).toBeVisible();
  expect(await nav.evaluate((el) => el.inert || el.closest('[inert]') !== null)).toBe(false);
  await nav.getByRole('button', { name: 'Compose', exact: true }).click();
  await expect(nav.getByRole('button', { name: 'Compose', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(inspector).toHaveCount(0);
  // Leaving the dialog restores the rest of the shell.
  expect(await page.evaluate(() => document.querySelectorAll('.pl-app-shell [inert]').length)).toBe(0);
});

test('Library rail labels fit the 12rem rail at 1440px', async ({ page }) => {
  await open(page, { width: 1440, height: 900 });
  await page.getByRole('tab', { name: 'Library', exact: true }).click();
  const labels = page.getByTestId('custom-labels');
  await labels.scrollIntoViewIfNeeded();
  await expect(labels).toBeVisible();
  const fit = await page.evaluate(() => {
    const rail = document.querySelector('.pl-library-rail').getBoundingClientRect();
    const panel = document.querySelector('.pl-custom-labels');
    const outside = [...panel.querySelectorAll('input, button, small')]
      .filter((el) => { const r = el.getBoundingClientRect(); return r.width && (r.right > rail.right + 0.5 || r.left < rail.left - 0.5); })
      .map((el) => el.textContent || el.getAttribute('aria-label'));
    return { outside, overflow: panel.scrollWidth - panel.clientWidth };
  });
  expect(fit).toEqual({ outside: [], overflow: 0 });
  await expect(labels.getByRole('button', { name: 'Add label', exact: true })).toBeVisible();
});

test('Settings fits on one screen in two columns at 1440px and stays one column at 375px', async ({ page }) => {
  await open(page, { width: 1440, height: 900 });
  await openSettings(page);
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('App font')).toBeVisible();
  const wide = await dialog.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const body = el.querySelector('[data-testid="settings-body"]');
    const lastButton = [...el.querySelectorAll('button')].pop().getBoundingClientRect();
    return {
      columns: getComputedStyle(body).columnCount,
      scrolls: el.scrollHeight > el.clientHeight + 1 ? `${el.scrollHeight}/${el.clientHeight}` : false,
      sideways: body.scrollWidth > body.clientWidth + 1,
      lastInside: lastButton.right <= box.right && lastButton.bottom <= box.bottom,
    };
  });
  expect(wide).toEqual({ columns: '2', scrolls: false, sideways: false, lastInside: true });
  await expect(dialog.getByRole('button', { name: /Clear All Prompts/ })).toBeInViewport();
  // The long-run alert checkbox sits beside its caption, not centered above it.
  const check = dialog.getByRole('checkbox', { name: 'Browser notification when a long run finishes' });
  const caption = dialog.getByText('Browser alert when a long run finishes in the background');
  const [checkBox, captionBox] = [await check.boundingBox(), await caption.boundingBox()];
  expect(captionBox.x).toBeGreaterThan(checkBox.x + checkBox.width - 1);
  expect(Math.abs((checkBox.y + checkBox.height / 2) - (captionBox.y + captionBox.height / 2))).toBeLessThan(12);

  await page.setViewportSize({ width: 375, height: 812 });
  expect(await dialog.locator('[data-testid="settings-body"]').evaluate((el) => getComputedStyle(el).columnCount)).toBe('auto');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('phone polish: one-line run count, compact Library toolbar and save receipt at 375px', async ({ page }) => {
  await open(page, { width: 375, height: 812 }, []);
  const nav = page.getByRole('navigation', { name: 'Primary mobile navigation' });

  await page.getByTestId('prompt-input').fill(TEXT);
  await page.keyboard.press('Control+Enter');
  // Enhance with the local fixture saves the first result and leaves a receipt.
  const receipt = page.locator('section.pl-save-receipt');
  await expect(receipt).toBeVisible();
  expect((await receipt.boundingBox()).height).toBeLessThan(64);
  await expect(receipt.getByRole('button', { name: 'View in Library', exact: true })).toBeVisible();
  await expect(receipt.getByRole('button', { name: 'Dismiss save receipt' })).toBeVisible();

  await nav.getByRole('button', { name: 'Evaluate', exact: true }).click();
  const count = page.getByTestId('run-timeline-count');
  await expect(count).toBeVisible();
  await expect(count).toHaveText(/run/);
  expect((await count.boundingBox()).height).toBeLessThan(24);

  await nav.getByRole('button', { name: 'Library', exact: true }).click();
  const toolbar = page.locator('.pl-library-toolbar');
  const rows = await toolbar.evaluate((el) => {
    const top = (sel) => Math.round(el.querySelector(sel).getBoundingClientRect().top);
    const buttons = [...el.querySelectorAll(':scope > .pl-secondary-button')].map((button) => ({ text: button.textContent.trim(), top: Math.round(button.getBoundingClientRect().top) }));
    return { views: buttons[0].top, search: top('.pl-library-search'), actions: [...new Set(buttons.slice(1).map((b) => b.top))].length };
  });
  expect(Math.abs(rows.views - rows.search)).toBeLessThan(8);
  expect(rows.actions).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});
