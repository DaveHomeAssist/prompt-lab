import { expect, test } from '@playwright/test';

test('completed prompts autosave and later edits keep the same Library identity', async ({ page }) => {
  const raw = 'Turn this into a reliable release checklist';
  const enhanced = 'Write a release checklist. Name the owner, rollback condition, and acceptance evidence for each step.';
  const edited = 'Create a release checklist with a named owner and rollback conditions.';
  await page.addInitScript(() => localStorage.setItem('pl_telemetry_consent', 'denied'));
  await page.route('**/api/proxy', async route => {
    const text = JSON.stringify({ enhanced, variants: [], notes: '' });
    const data = [
      { type: 'content_block_delta', delta: { type: 'text_delta', text } },
      { type: 'message_stop' },
    ];
    return route.fulfill({
      status: 200,
      contentType: 'text/event-stream; charset=utf-8',
      body: data.map(frame => `data: ${JSON.stringify(frame)}\n\n`).join(''),
    });
  });
  const promptRows = () => page.evaluate(([source, changed]) => (
    JSON.parse(localStorage.getItem('pl2-library') || '[]')
      .filter(row => row.original === source || row.original === changed)
      .map(({ id, original, enhanced: output, currentVersionId }) => ({ id, original, output, currentVersionId }))
  ), [raw, edited]);

  await page.goto('/app/');
  const input = page.getByTestId('prompt-input');
  await input.fill(raw);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('pl2-session-pl2-session') || '{}').raw)).toBe(raw);
  expect(await promptRows()).toEqual([]);
  await page.getByTestId('refine-action').click();
  await expect(page.getByTestId('output-textarea')).toHaveValue(enhanced);
  await expect.poll(promptRows).toMatchObject([{ original: raw, output: enhanced }]);
  const [saved] = await promptRows();

  await input.fill(edited);
  await expect.poll(promptRows).toMatchObject([{ id: saved.id, original: edited }]);
  const [updated] = await promptRows();
  expect(updated.currentVersionId).not.toBe(saved.currentVersionId);
  await page.reload();
  await expect(input).toHaveValue(edited);
  expect(await promptRows()).toEqual([updated]);
});
