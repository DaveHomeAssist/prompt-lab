import { expect, test } from '@playwright/test';

const TITLE = 'Split save regression';
const OLD = 'Previously saved output';
const NEW = 'Current draft text must become the saved Library output.';
const readLibrary = page => page.evaluate(() => JSON.parse(localStorage.getItem('pl2-library') || '[]'));

async function prepare(page, existing) {
  await page.addInitScript(({ existing, title, old }) => {
    if (sessionStorage.getItem('__splitSaveFixture')) return;
    sessionStorage.setItem('__splitSaveFixture', '1');
    localStorage.setItem('pl_telemetry_consent', 'denied');
    localStorage.setItem('pl2-library', JSON.stringify(existing ? [{
      id: 'split-save-fixture', title, original: old, enhanced: old,
      currentVersionId: 'initial-version',
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    }] : []));
    localStorage.setItem('pl2-session-pl2-session', JSON.stringify({
      raw: old, enhanced: old, variants: [], tab: 'editor', saveTitle: title,
      editingId: existing ? 'split-save-fixture' : null,
      editingVersionId: existing ? 'initial-version' : null,
    }));
  }, { existing, title: TITLE, old: OLD });
  await page.route('**/api/**', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
  await page.goto('/app/#/split');
  if (page.viewportSize().width < 720) {
    await page.getByRole('tablist', { name: 'Dual pane mobile view' }).getByRole('tab', { name: 'Write', exact: true }).click();
  }
  await expect(page.getByLabel('Dual pane prompt editor')).toHaveValue(OLD);
}

test('a stale tab cannot replace a newer saved body by changing Favorite', async ({ page, context }) => {
  // Finish each document's startup write before introducing the concurrent edit.
  // Otherwise startup can adopt the newer record before the first Favorite click.
  await context.addInitScript(() => {
    window.__splitSaveReadyWrites = 0;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      const result = setItem.call(this, key, value);
      if (key === 'pl2-library' && Array.isArray(JSON.parse(value)?.[0]?.versions)) window.__splitSaveReadyWrites += 1;
      return result;
    };
  });
  await prepare(page, true);
  await expect.poll(() => page.evaluate(() => window.__splitSaveReadyWrites)).toBeGreaterThan(0);
  const stale = await context.newPage();
  await stale.addInitScript(() => window.addEventListener('storage', event => event.stopImmediatePropagation(), true));
  await prepare(stale, true);
  await stale.goto('/app/#/library');
  await expect(stale.getByTestId('library-search')).toBeVisible();
  await expect.poll(() => stale.evaluate(() => window.__splitSaveReadyWrites)).toBeGreaterThan(0);
  await expect(stale.getByTestId('library-save-error')).toHaveCount(0);
  await page.getByLabel('Dual pane prompt editor').fill(NEW);
  await page.getByLabel('Dual pane prompt editor').press('Control+s');
  await expect.poll(async () => (await readLibrary(page))[0]?.enhanced).toBe(NEW);
  const saved = (await readLibrary(page))[0];
  await stale.getByRole('button', { name: `Favorite ${TITLE}`, exact: true }).click();
  await expect(stale.getByTestId('library-save-error')).toContainText('Library changed in another tab');
  expect((await readLibrary(stale))[0]).toEqual(saved);
  await stale.getByRole('button', { name: `Favorite ${TITLE}`, exact: true }).click();
  await expect.poll(async () => (await readLibrary(stale))[0]?.favorite).toBe(true);
  expect((await readLibrary(stale))[0]).toMatchObject({ enhanced: NEW, currentVersionId: saved.currentVersionId });
});

test('a stale editor retains its draft and can save a separate copy after another tab saves', async ({ page, context }) => {
  // As above: a tab's startup write must land before the concurrent edit.
  await context.addInitScript(() => {
    window.__splitSaveReadyWrites = 0;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      const result = setItem.call(this, key, value);
      if (key === 'pl2-library' && Array.isArray(JSON.parse(value)?.[0]?.versions)) window.__splitSaveReadyWrites += 1;
      return result;
    };
  });
  await prepare(page, true);
  await expect.poll(() => page.evaluate(() => window.__splitSaveReadyWrites)).toBeGreaterThan(0);
  const stale = await context.newPage();
  await prepare(stale, true);
  await expect.poll(() => stale.evaluate(() => window.__splitSaveReadyWrites)).toBeGreaterThan(0);
  await page.getByLabel('Dual pane prompt editor').fill(NEW);
  await page.getByLabel('Dual pane prompt editor').press('Control+s');
  await expect.poll(async () => (await readLibrary(page))[0]?.enhanced).toBe(NEW);
  await expect(stale.getByTestId('dual-selected-preview')).toContainText(NEW);
  const saved = (await readLibrary(page))[0];
  const draft = 'Keep this independent edit from the second tab.';
  await stale.getByLabel('Dual pane prompt editor').fill(draft);
  await stale.getByLabel('Dual pane prompt editor').press('Control+s');
  await expect(stale.getByTestId('library-save-error')).toContainText('newer version');
  await expect(stale.getByLabel('Dual pane prompt editor')).toHaveValue(draft);
  expect((await readLibrary(stale))[0]).toEqual(saved);
  await stale.getByRole('button', { name: 'Save as new prompt', exact: true }).click();
  await expect.poll(async () => (await readLibrary(stale)).length).toBe(2);
  expect((await readLibrary(stale)).find(row => row.id === saved.id)).toEqual(saved);
  expect((await readLibrary(stale)).find(row => row.id !== saved.id).enhanced).toBe(draft);
  await stale.reload();
  expect((await readLibrary(stale)).find(row => row.id === saved.id)).toEqual(saved);
});

for (const [width, trigger] of [[1440, 'Control+s'], [1440, 'Meta+s'], [375, 'Control+s'], [1440, 'palette']]) {
  for (const existing of [true, false]) {
    test(`split ${trigger} saves the current ${existing ? 'version' : 'new prompt'} at ${width}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      await prepare(page, existing);
      if (existing) await expect.poll(async () => Array.isArray((await readLibrary(page))[0]?.versions)).toBe(true);
      const before = await readLibrary(page);
      const editor = page.getByLabel('Dual pane prompt editor');
      await editor.fill(NEW);
      await expect(page.locator('.pl-dual-autosave-status')).toHaveText('Draft saved');
      expect(await readLibrary(page), 'draft autosave must not claim a Library update').toEqual(before);

      if (trigger === 'palette') {
        await page.keyboard.press('Control+k');
        await page.getByLabel('Search commands').fill(existing ? 'Save new version' : 'Save as new prompt');
        await page.getByRole('dialog').getByRole('button', { name: /Save (new version|as new prompt)/ }).click();
      } else {
        await editor.press(trigger);
      }

      await expect.poll(async () => (await readLibrary(page))[0]?.enhanced).toBe(NEW);
      const saved = (await readLibrary(page))[0];
      expect(await readLibrary(page)).toHaveLength(1);
      expect(saved.original).toBe(NEW);
      expect(saved.title).toBe(TITLE);
      if (existing) {
        expect(saved.id).toBe('split-save-fixture');
        expect(saved.versions).toHaveLength(before[0].versions.length + 1);
      }
      await expect(page.getByRole('region', { name: 'Editing context' })).toContainText('No unsaved changes');
      await page.screenshot({ path: testInfo.outputPath('draft-saved.png') });
      await page.goto('/app/#/library');
      await page.reload();
      await page.getByTestId('library-search').fill(TITLE);
      await expect(page.locator('.pl-library-card').filter({ hasText: TITLE })).toContainText(NEW);
      expect((await readLibrary(page))[0]).toMatchObject({ id: saved.id, original: NEW, enhanced: NEW });
      expect(await page.evaluate(() => ({
        height: document.documentElement.scrollHeight <= document.documentElement.clientHeight,
        width: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      }))).toEqual({ height: true, width: true });
    });
  }
}

test('split Library autosave and a later palette save share one version', async ({ page }) => {
  await prepare(page, true);
  await expect.poll(async () => Array.isArray((await readLibrary(page))[0]?.versions)).toBe(true);
  const [before] = await readLibrary(page);
  await page.getByLabel('Dual pane prompt editor').fill(NEW);
  await expect.poll(async () => (await readLibrary(page))[0]?.enhanced).toBe(NEW);
  const [automatic] = await readLibrary(page);
  expect(automatic.id).toBe(before.id);
  expect(automatic.versions).toHaveLength(before.versions.length + 1);

  await page.keyboard.press('Control+k');
  await page.getByLabel('Search commands').fill('Save new version');
  await page.getByRole('dialog').getByRole('button', { name: 'Save new version' }).click();
  await expect(page.getByText(`Saved ${TITLE} as version 2.`)).toBeVisible();
  const [manual] = await readLibrary(page);
  expect(manual.currentVersionId).toBe(automatic.currentVersionId);
  expect(manual.versions).toHaveLength(automatic.versions.length);
  expect(manual.enhanced).toBe(NEW);
});
