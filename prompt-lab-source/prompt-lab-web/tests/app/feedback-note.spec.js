import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { switchTheme } from './theme-toggle.js';
import { openMore } from './write-screen.js';

// Slice 4 of the October intake: bugs and feature requests kept on this device,
// in a Scratch note or as Markdown. Sending a bug is covered by bug-report.spec.js.

const PROMPT = 'Synthetic prompt body that must stay out of feedback.';
const SHOTS = process.env.PROMPT_LAB_ARTIFACT_DIR;

async function start(page, route = '/app/') {
  await page.addInitScript((prompt) => {
    if (localStorage.getItem('__feedbackFixture')) return;
    localStorage.setItem('__feedbackFixture', '1');
    localStorage.setItem('pl_telemetry_consent', 'denied');
    localStorage.setItem('pl2-telemetry', JSON.stringify({ telemetryEnabled: false, pendingEvents: [] }));
    localStorage.setItem('pl2-session-pl2-session', JSON.stringify({ raw: prompt, tab: 'editor' }));
  }, PROMPT);
  await page.route('**/api/**', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
  await page.goto(route);
  await expect(page.locator('.pl-app-shell')).toBeVisible();
}

const dialogOf = page => page.getByTestId('bug-report-dialog');
const notes = page => page.evaluate(() => JSON.parse(localStorage.getItem('pl2-pads') || '{"pads":[]}').pads);
const feedbackNote = async page => (await notes(page)).find(pad => pad.id === 'feedback-note');

async function openNote(page, name) {
  const editor = page.getByRole('textbox', { name: 'Scratchpad', exact: true });
  await expect(page.locator('.pl-scratch-workspace')).toBeVisible();
  await page.getByRole('complementary', { name: 'Scratch note index' }).getByRole('button', { name }).first().click();
  await expect(editor).toBeVisible();
  return editor;
}

test('the menu, the palette and the shortcut open one dialog and give focus back', async ({ page }) => {
  await start(page);
  const dialog = dialogOf(page);
  const more = page.getByRole('button', { name: 'More actions', exact: true });
  const input = page.getByTestId('prompt-input');

  const panel = await openMore(page);
  await expect(panel.getByRole('button', { name: /problem|feedback|feature/i })).toHaveCount(1);
  await panel.getByRole('button', { name: 'Report a problem' }).press('Enter');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Summary' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(more).toBeFocused();

  await input.focus();
  await page.keyboard.press('Control+/');
  await expect(dialog.getByRole('textbox', { name: 'Summary' })).toBeFocused();
  // Typed in the dialog, app shortcuts must not run the prompt behind it.
  await page.keyboard.press('Control+Enter');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(PROMPT);

  await page.keyboard.press('Control+k');
  // One dialog at a time.
  await expect(page.getByRole('textbox', { name: 'Search commands' })).toBeFocused();
  await page.keyboard.press('Control+/');
  await expect(dialog).toBeHidden();
  await page.getByRole('textbox', { name: 'Search commands' }).fill('feature request');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(input).toBeFocused();

  await page.keyboard.press('Control+/');
  await dialog.getByRole('textbox', { name: 'Summary' }).fill('Freeze while scrolling');
  await dialog.getByRole('button', { name: 'Open diagnostic report' }).click();
  await expect(page.getByLabel('What happened, and what did you expect?')).toHaveValue('Freeze while scrolling');
  await page.keyboard.press('Escape');
  await expect(input).toBeFocused();
});

test('keyboard only: entries reach the note, survive reload and rename, and nothing is sent', async ({ page }) => {
  await start(page);
  const requests = [];
  page.on('request', request => requests.push(request.url()));
  const dialog = dialogOf(page);
  await page.getByTestId('prompt-input').focus();

  await page.keyboard.press('Control+/');
  await expect(dialog.getByRole('textbox', { name: 'Summary' })).toBeFocused();
  requests.length = 0;
  await page.context().setOffline(true);
  await page.keyboard.type('Save does nothing');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Clicked Save twice.');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Add to feedback note' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Added to Feedback in Scratch.')).toBeVisible();
  await expect(page.getByTestId('prompt-input')).toBeFocused();
  expect(requests).toEqual([]);
  await page.context().setOffline(false);

  const saved = (await feedbackNote(page)).content;
  expect(saved).toMatch(/^## Bug: Save does nothing\n\n- When: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z\n- Type: Bug\n- App version: [\d.]+\n- Build: \S+\n- Shell: web\n- View: Write\n\nClicked Save twice\.\n$/);
  expect(saved).not.toContain(PROMPT);

  await page.goto('/app/#/scratch');
  await page.reload();
  const editor = await openNote(page, /Feedback/);
  await expect(editor).toHaveValue(saved);

  // Rename it, then type and append before the typing has been saved.
  await page.evaluate(() => {
    const payload = JSON.parse(localStorage.getItem('pl2-pads'));
    payload.pads.find(pad => pad.id === 'feedback-note').name = 'Things to fix';
    payload.revision += 1;
    localStorage.setItem('pl2-pads', JSON.stringify(payload));
  });
  await page.reload();
  await expect(editor).toHaveValue(saved);
  await editor.press('Control+Home');
  await editor.pressSequentially('My own words. ');
  await page.keyboard.press('Control+/');
  await dialog.getByRole('radio', { name: 'Feature request' }).check();
  await expect(dialog.getByRole('button', { name: /send/i })).toHaveCount(0);
  await dialog.getByRole('textbox', { name: 'Summary' }).fill('Bigger buttons');
  await dialog.getByRole('button', { name: 'Add to feedback note' }).click();
  await expect(page.getByText('Added to Things to fix in Scratch.')).toBeVisible();
  await expect(editor).toHaveValue(/^My own words\. ## Bug: Save does nothing[\s\S]*\n\n## Feature request: Bigger buttons\n[\s\S]*- View: Scratch\n$/);
  await expect.poll(async () => (await feedbackNote(page)).content === await editor.inputValue()).toBe(true);
  const both = await editor.inputValue();
  await page.reload();
  await expect(editor).toHaveValue(both);
  expect((await notes(page)).filter(pad => /feedback|fix/i.test(pad.name))).toHaveLength(1);
});

test('an entry added in one tab joins unsaved typing in another', async ({ page, context }) => {
  await start(page);
  await page.keyboard.press('Control+/');
  await dialogOf(page).getByRole('textbox', { name: 'Summary' }).fill('First');
  await dialogOf(page).getByRole('button', { name: 'Add to feedback note' }).click();
  await expect(dialogOf(page)).toBeHidden();

  const other = await context.newPage();
  await start(other, '/app/#/scratch');
  const editor = await openNote(other, /Feedback/);
  await page.keyboard.press('Control+/');
  await dialogOf(page).getByRole('textbox', { name: 'Summary' }).fill('Second');
  await editor.press('Control+Home');
  await editor.pressSequentially('Typing ');
  await dialogOf(page).getByRole('button', { name: 'Add to feedback note' }).click();
  await editor.pressSequentially('here. ');
  await expect(editor).toHaveValue(/^Typing here\. ## Bug: First[\s\S]*## Bug: Second/);
  await expect.poll(async () => (await feedbackNote(page)).content === await editor.inputValue()).toBe(true);
});

test('copies Markdown, and shows it for copying by hand when the clipboard is blocked', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await start(page, '/app/#/evaluate');
  const dialog = dialogOf(page);
  await page.keyboard.press('Control+/');
  await dialog.getByRole('radio', { name: 'Feature request' }).check();
  await dialog.getByRole('textbox', { name: 'Summary' }).fill('Export as CSV');
  await dialog.getByRole('button', { name: 'Copy as Markdown' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Copied as Markdown.');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('## Feature request: Export as CSV');
  expect(copied).toContain('- View: Evaluate: History');
  expect(copied).not.toContain(PROMPT);

  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('blocked'));
    document.execCommand = () => false;
  });
  await dialog.getByRole('button', { name: 'Copy as Markdown' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Copy failed. Select the text below and copy it yourself.');
  await expect(dialog.getByRole('textbox', { name: 'Feedback as Markdown' })).toHaveValue(/## Feature request: Export as CSV/);
});

for (const [width, height] of [[320, 640], [400, 860], [1440, 900]]) {
  for (const theme of ['light', 'dark']) {
    test(`the dialog fits at ${width}px in the ${theme} theme and keeps text when storage is full`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await start(page);
      if (await page.locator('.pl-app-shell').getAttribute('data-theme') !== theme) await switchTheme(page, theme);
      await page.keyboard.press('Control+/');
      const dialog = dialogOf(page);
      const fits = async () => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
        expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
        const box = await dialog.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y + box.height).toBeLessThanOrEqual(height);
      };
      const shot = async name => {
        if (!SHOTS) return;
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `feedback-${name}-${width}-${theme}.png`), animations: 'disabled' });
      };
      await fits();
      await shot('bug');
      await dialog.getByRole('textbox', { name: 'Summary' }).fill('Keep this text');
      await page.evaluate(() => {
        Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
      });
      await dialog.getByRole('button', { name: 'Add to feedback note' }).click();
      await expect(dialog.getByRole('alert')).toContainText('Browser storage is full.');
      await expect(dialog.getByRole('textbox', { name: 'Summary' })).toHaveValue('Keep this text');
      await dialog.getByRole('alert').scrollIntoViewIfNeeded();
      await fits();
      await shot('full');
      await dialog.getByRole('button', { name: 'Send report' }).scrollIntoViewIfNeeded();
      await shot('send');
      await dialog.getByRole('radio', { name: 'Feature request' }).check();
      await fits();
      await shot('feature');
    });
  }
}
