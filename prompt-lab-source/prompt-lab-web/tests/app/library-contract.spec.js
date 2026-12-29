import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { openSettings } from './write-screen.js';

const fixture = JSON.parse(readFileSync(new URL('../../../../contracts/promptlab-library-v2.json', import.meta.url), 'utf8'));
const appVersion = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')).version;
const libraryFields = ['id', 'title', 'original', 'enhanced', 'notes', 'variants', 'tags', 'collection', 'createdAt', 'updatedAt', 'updated_at', 'metadata', 'versions', 'currentVersionId'];

function withoutGeneration(metadata = {}) {
  const { libraryGeneration, ...rest } = metadata;
  return rest;
}

function projectLibrary(rows) {
  return rows.filter((row) => fixture.library.some((source) => source.id === row.id)).map((row) => {
    const projected = {};
    for (const field of libraryFields) {
      projected[field] = field === 'metadata' ? withoutGeneration(row.metadata) : row[field];
    }
    return projected;
  });
}

test.use({ acceptDownloads: true });

test('hosted web imports the library contract, reloads it, and exports the same fields', async ({ page }) => {
  test.setTimeout(60_000);
  await page.clock.install({ time: new Date(fixture.exportedAt) });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('library-contract-seeded')) return;
    sessionStorage.setItem('library-contract-seeded', '1');
    localStorage.setItem('pl_telemetry_consent', 'denied');
    localStorage.setItem('pl2-telemetry', JSON.stringify({ consent: 'denied' }));
    localStorage.setItem('pl2-library', '[]');
    localStorage.setItem('pl2-library-trash', '[]');
    localStorage.setItem('pl2-collections', '[]');
    localStorage.setItem('pl2-packs', '{}');
  });
  await page.route('**/api/**', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
  await page.setViewportSize({ width: 1180, height: 1000 });
  await page.goto('/app/#/library');

  await page.locator('[aria-label="Import Prompt Lab workspace"]').setInputFiles({
    name: 'promptlab-library-v2.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  const dialog = page.getByRole('dialog', { name: 'Review Library import' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Apply import', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  const readLibrary = () => page.evaluate(() => JSON.parse(localStorage.getItem('pl2-library') || '[]'));
  const expectStored = async () => {
    await expect.poll(async () => (await readLibrary()).map((row) => row.id)).toEqual(fixture.library.map((row) => row.id));
    const library = await readLibrary();
    expect(projectLibrary(library)).toEqual(fixture.library.map((row) => {
      const projected = {};
      for (const field of libraryFields) projected[field] = row[field];
      return projected;
    }));
    for (const row of library) expect(row.metadata.libraryGeneration).toBeTruthy();
    // Trash is a later import stage than the library, so wait for it the same way.
    const readTrash = () => page.evaluate(() => JSON.parse(localStorage.getItem('pl2-library-trash') || '[]'));
    await expect.poll(async () => (await readTrash()).map((row) => row.id)).toEqual(fixture.trash.map((row) => row.id));
    const trash = await readTrash();
    expect(trash[0].updated_at).toBe(fixture.trash[0].updated_at);
    expect(trash[0].updatedAt).toBe(trash[0].updated_at);
    // The app's delayed startup save can briefly put the earlier empty list back
    // before the imported one is saved again, so wait for the stored result.
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('pl2-collections') || '[]'))).toEqual(expect.arrayContaining(fixture.collections));
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pl2-packs') || 'null'))).toEqual(fixture.packs);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pl2-pads') || 'null'))).toEqual(fixture.scratch);
    await expect(page.getByRole('list', { name: 'Saved prompts' })).toContainText('Contract follow-up');
    await expect(page.getByRole('list', { name: 'Saved prompts' })).toContainText('Contract parent');
  };
  await expectStored();

  await page.reload();
  await expectStored();

  await openSettings(page);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Library', exact: true }).click();
  const download = await downloadPromise;
  const exported = JSON.parse(readFileSync(await download.path(), 'utf8'));

  expect(exported.product).toBe('Prompt Lab');
  expect(exported.schemaVersion).toBe(2);
  expect(exported.version).toBe(appVersion);
  expect(exported.count).toBe(fixture.library.length);
  expect(projectLibrary(exported.library)).toEqual(projectLibrary(await readLibrary()));
  expect(exported.library.map((row) => row.id)).toEqual(fixture.library.map((row) => row.id));
  expect(exported.trash.map((row) => row.id)).toEqual(fixture.trash.map((row) => row.id));
  for (const collection of fixture.collections) expect(exported.collections).toContain(collection);
  expect(exported.packs).toEqual(fixture.packs);
  expect(exported.scratch).toEqual(fixture.scratch);
  expect(exported.runs.find((row) => row.id === fixture.runs[0].id)).toMatchObject({
    promptId: fixture.runs[0].promptId,
    promptVersionId: fixture.runs[0].promptVersionId,
    input: fixture.runs[0].input,
    output: fixture.runs[0].output,
    provider: fixture.runs[0].provider,
    model: fixture.runs[0].model,
    status: fixture.runs[0].status,
    createdAt: fixture.runs[0].createdAt,
  });
  expect(exported.testCases.find((row) => row.id === fixture.testCases[0].id)).toMatchObject({
    name: fixture.testCases[0].name,
    title: fixture.testCases[0].name,
    promptId: fixture.testCases[0].promptId,
    input: fixture.testCases[0].input,
    createdAt: fixture.testCases[0].createdAt,
    updatedAt: fixture.testCases[0].updatedAt,
  });
});
