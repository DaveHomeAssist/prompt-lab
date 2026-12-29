import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { ARTIFACT_DIR } from './artifact-dir.js';

const APP_VERSION = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
const ARTIFACTS = ARTIFACT_DIR;
const PROMPT = 'Draft prompt that must stay on this device.';
const LIBRARY = 'Library item that must stay on this device.';
const FAKE_KEY = 'sk-ant-api03-FAKEKEYONLY0001';

function installFixture({ prompt, library, key }) {
  localStorage.setItem('pl_telemetry_consent', 'denied');
  localStorage.setItem('pl2-telemetry', JSON.stringify({ telemetryEnabled: false, pendingEvents: [] }));
  localStorage.setItem('pl2-library', JSON.stringify([{
    id: 'bug-item',
    title: 'Saved prompt',
    original: library,
    enhanced: 'Enhanced library text.',
    currentVersionId: 'bug-item-v1',
    tags: [],
    collection: '',
    metadata: {},
    versions: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  }]));
  localStorage.setItem('pl2-session-pl2-session', JSON.stringify({
    raw: `${prompt} ${key}`,
    enhanced: 'Enhanced draft.',
    editingId: 'bug-item',
    saveTitle: 'Saved prompt',
    tab: 'editor',
  }));
  window.__bugOpens = [];
  window.open = (url) => {
    window.__bugOpens.push(String(url));
    return { closed: false };
  };
}

async function saveShot(page, name, locator) {
  const file = path.join(ARTIFACTS, `${name}.png`);
  fs.mkdirSync(ARTIFACTS, { recursive: true });
  if (locator) await locator.screenshot({ path: file });
  else await page.screenshot({ path: file });
}

async function openDialog(page) {
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette).toBeVisible();
  await palette.getByRole('textbox', { name: 'Search commands' }).fill('bug');
  await palette.getByRole('button', { name: 'Report a problem' }).click();
  const dialog = page.getByTestId('bug-report-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Report a problem' })).toBeVisible();
  return dialog;
}

for (const [width, height] of [[375, 812], [1440, 900]]) {
  test(`bug report dialog at ${width}px keeps prompt text out until the box is ticked`, async ({ page }) => {
    const posts = [];
    await page.setViewportSize({ width, height });
    await page.addInitScript(installFixture, { prompt: PROMPT, library: LIBRARY, key: FAKE_KEY });
    await page.route('**/api/bug-report', async (route) => {
      posts.push(route.request().postDataJSON());
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Bug reporting is not configured.', fallback: true, configured: false }),
      });
    });
    await page.route('**/api/proxy', async (route) => {
      await route.fulfill({ json: { models: [] } });
    });

    await page.goto('/app/');
    await expect(page.getByTestId('prompt-input')).toHaveValue(new RegExp(PROMPT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    const dialog = await openDialog(page);
    await expect(dialog).not.toContainText(PROMPT);
    await expect(dialog).not.toContainText(LIBRARY);
    await expect(dialog).not.toContainText(FAKE_KEY);
    await expect(dialog.getByText('web', { exact: true })).toBeVisible();
    await expect(dialog.getByText(APP_VERSION, { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await saveShot(page, `bug-report-dialog-${width}`, dialog);

    await dialog.getByRole('textbox', { name: 'Summary' }).fill('Save does nothing');
    await dialog.getByRole('textbox', { name: 'Steps' }).fill(`Clicked Save. Key ${FAKE_KEY}. Mail steps-user@example.com.`);
    await dialog.getByRole('textbox', { name: 'Email (optional)' }).fill('reply-to@example.com');
    await dialog.getByRole('checkbox', { name: /Include the current prompt/ }).check();
    const preview = dialog.getByTestId('bug-report-preview');
    await expect(preview).toContainText(PROMPT);
    await expect(preview).toContainText(LIBRARY);
    await expect(preview).not.toContainText(FAKE_KEY);
    await expect(preview).toContainText('API_KEY');
    await preview.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await saveShot(page, `bug-report-preview-${width}`, preview);

    await dialog.getByRole('button', { name: 'Send report' }).click();
    await expect.poll(() => posts.length).toBe(1);
    const body = JSON.stringify(posts[0]);
    expect(body).not.toContain(FAKE_KEY);
    expect(body).not.toContain('steps-user@example.com');
    expect(body).toContain('reply-to@example.com');
    expect(body).toContain(PROMPT);
    expect(body).toContain(LIBRARY);
    await expect.poll(() => page.evaluate(() => window.__bugOpens.length)).toBe(1);
    const opened = await page.evaluate(() => window.__bugOpens[0]);
    expect(opened.startsWith('https://github.com/DaveHomeAssist/prompt-lab/issues/new?')).toBe(true);
    expect(opened).toContain('bug-report');
    expect(opened).not.toContain(FAKE_KEY);
  });
}
