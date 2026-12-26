import { expect, test } from '@playwright/test';
import { FLAGSHIP_MODELS } from '../../../prompt-lab-extension/extension/lib/modelDefaults.js';

const hostedResponse = {
  content: [{
    type: 'text',
    text: JSON.stringify({
      enhanced: 'Production-ready hosted prompt',
      variants: [
        { label: 'Variant A', content: 'Hosted variant A' },
        { label: 'Variant B', content: 'Hosted variant B' },
      ],
      notes: 'Mocked hosted proxy response',
      assumptions: [],
      tags: ['hosted', 'qa'],
    }),
  }],
  provider: 'anthropic',
  model: 'claude-sonnet-4-6',
};

async function mockHostedProxy(page, response = hostedResponse) {
  const requests = [];
  await page.route('**/api/proxy', async (route) => {
    requests.push(route.request().postDataJSON());
    const text = response.content[0].text;
    const body = [
      `data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text } })}`,
      `data: ${JSON.stringify({ type: 'message_stop' })}`,
      '',
    ].join('\n\n');
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream; charset=utf-8',
      headers: {
        'x-ratelimit-store': 'kv',
        'x-demo-remaining': '2',
      },
      body,
    });
  });
  return requests;
}

test('hosted web Enhance works without a user API key', async ({ page }) => {
  const requests = await mockHostedProxy(page);
  await page.addInitScript(() => {
    localStorage.setItem('pl2-telemetry', JSON.stringify({ consent: 'denied' }));
    localStorage.setItem('pl_telemetry_consent', 'denied');
  });

  await page.goto('/app/');
  await page.getByTestId('prompt-input').fill('Turn this into a reliable release checklist');
  await page.getByTestId('refine-action').click();

  await expect(page.getByTestId('output-textarea')).toHaveValue('Production-ready hosted prompt');
  expect(requests).toHaveLength(1);
  expect(requests[0].targetUrl).toBe('https://api.anthropic.com/v1/messages');
  expect(requests[0].body).toContain('Turn this into a reliable release checklist');
  expect(requests[0].headers['x-api-key']).toBe('__plb_hosted_shared_key__');
});

test('hosted web corrects an exact no-op once before showing a result', async ({ page }) => {
  const source = 'Write a summary';
  const responses = [
    {
      enhanced: source,
      variants: [
        { label: 'Tighter', content: source },
        { label: 'Strict JSON', content: source },
      ],
      change_summary: 'The prompt is already clear.',
      changes: [],
      notes: 'No changes needed.',
      reasoning: 'The prompt is already good as written.',
      assumptions: [],
      reversible_edits: [],
      tags: [],
    },
    {
      enhanced: 'Summarize the supplied material in five bullets, then list two concrete next steps.',
      variants: [
        { label: 'Tighter', content: 'Return five summary bullets and two next steps.' },
        { label: 'Strict JSON', content: 'Return JSON with summary_bullets and next_steps arrays.' },
      ],
      change_summary: 'Added a bounded output structure and action-oriented close.',
      changes: [{ type: 'added', label: 'Added bullet count and next-step output requirements' }],
      notes: 'The response shape is now explicit.',
      reasoning: 'Added an output format and success criteria so the result is predictable and actionable.',
      assumptions: [],
      reversible_edits: [],
      tags: ['Writing'],
    },
  ];
  const requests = [];
  await page.route('**/api/proxy', async (route) => {
    const request = route.request().postDataJSON();
    requests.push(request);
    const text = JSON.stringify(responses[Math.min(requests.length - 1, responses.length - 1)]);
    const body = [
      `data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text } })}`,
      `data: ${JSON.stringify({ type: 'message_stop' })}`,
      '',
    ].join('\n\n');
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream; charset=utf-8',
      body,
    });
  });
  await page.addInitScript(() => {
    localStorage.setItem('pl2-telemetry', JSON.stringify({ consent: 'denied' }));
    localStorage.setItem('pl_telemetry_consent', 'denied');
  });

  await page.goto('/app/');
  await page.getByTestId('prompt-input').fill(source);
  await page.getByTestId('refine-action').click();

  await expect(page.getByTestId('output-textarea')).toHaveValue(responses[1].enhanced);
  expect(requests).toHaveLength(2);
  expect(requests[1].body).toContain('QUALITY CORRECTION PASS');
  expect(requests[1].body).toContain('duplicated the source');
});

test('mobile invalidates stale output across prompt, Pad, and voice handoffs', async ({ page }) => {
  const mobileResponse = {
    content: [{ type: 'text', text: 'Copy-ready prompt\n\nRole\nQA lead\n\nTask\nVerify the release.' }],
    provider: 'anthropic',
    model: FLAGSHIP_MODELS.anthropic,
  };
  const requests = await mockHostedProxy(page, mobileResponse);
  const modelLabel = `anthropic / ${FLAGSHIP_MODELS.anthropic}`;

  await page.goto('/mobile/');
  await page.getByRole('button', { name: '+ Compose' }).click();
  const composer = page.getByRole('textbox', { name: 'Write or paste a rough prompt' });
  await composer.fill('Verify a release');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.getByText(modelLabel)).toBeVisible();
  expect(JSON.parse(requests[0].body).model).toBe(FLAGSHIP_MODELS.anthropic);
  await expect(page.getByRole('button', { name: 'Save to Pad' })).toBeVisible();

  await page.getByRole('button', { name: 'P Pad' }).click();
  await page.getByRole('button', { name: 'New' }).click();
  await page.getByRole('textbox', { name: 'Pad title' }).fill('QA note');
  await page.getByRole('textbox', { name: 'Pad body' }).fill('Check hosted quotas and persistence.');
  await page.getByRole('button', { name: 'To Composer' }).click();

  await expect(composer).toHaveValue(/Check hosted quotas and persistence/);
  await expect(page.getByText('Run a prompt to generate a copy-ready provider response here.')).toBeVisible();
  await expect(page.getByText(modelLabel)).toHaveCount(0);

  await page.getByRole('button', { name: 'Voice' }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByPlaceholder('Transcript appears here')).toHaveValue(/launch checklist/, { timeout: 3_000 });
  await page.getByRole('button', { name: 'Use text' }).click();

  await expect(composer).toHaveValue(/launch checklist/);
  await expect(page.getByText('Run a prompt to generate a copy-ready provider response here.')).toBeVisible();
});

test('mobile holds a prompt with sensitive data until the person decides', async ({ page }) => {
  const requests = await mockHostedProxy(page, {
    content: [{ type: 'text', text: 'Copy-ready prompt\n\nTask\nReply to the customer.' }],
    provider: 'anthropic',
    model: FLAGSHIP_MODELS.anthropic,
  });
  const email = 'pat.example@example.com';
  await page.goto('/mobile/');
  await page.getByRole('button', { name: '+ Compose' }).click();
  const composer = page.getByRole('textbox', { name: 'Write or paste a rough prompt' });
  const run = page.getByRole('button', { name: 'Run', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Sensitive data found' });
  // The email sits outside the task, so only a check of the final request sees every copy.
  await composer.fill(`Task: Draft a reply to a customer.\nContext: The customer is ${email}.`);

  await run.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('listitem')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(composer).toHaveValue(new RegExp(email));
  await run.click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(requests, 'cancelling must not reach the network').toHaveLength(0);

  await run.click();
  await dialog.getByRole('button', { name: 'Redact and send' }).click();
  await expect(page.getByRole('button', { name: 'Save to Pad' })).toBeEnabled();
  expect(requests).toHaveLength(1);
  expect(requests[0].body).not.toContain(email);
  expect(requests[0].body).toContain('[EMAIL]');

  await run.click();
  await dialog.getByRole('button', { name: 'Send anyway' }).click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1].body).toContain(email);
});

test('mobile Library reuse increments usage and survives reload', async ({ page }) => {
  await page.goto('/mobile/');
  await page.getByPlaceholder('Search prompts, tags, text').fill('bug');
  await page.getByRole('heading', { name: 'Bug repro extractor', exact: true }).click();
  await expect(page.getByText('Engineering - 12 uses')).toBeVisible();
  await page.getByRole('button', { name: 'Use prompt' }).click();
  await expect.poll(() => page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('pl_mobile_app_state_v2'));
    return state.prompts.find((prompt) => prompt.id === 'p3').uses;
  })).toBe(13);
  await page.reload();
  await page.getByRole('button', { name: 'L Library' }).click();
  await page.getByPlaceholder('Search prompts, tags, text').fill('bug');
  await page.getByRole('heading', { name: 'Bug repro extractor', exact: true }).click();
  await expect(page.getByText('Engineering - 13 uses')).toBeVisible();
});

test('Reset Draft requires confirmation and restores the cleared desktop draft', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pl2-telemetry', JSON.stringify({ consent: 'denied' }));
    localStorage.setItem('pl_telemetry_consent', 'denied');
  });

  await page.goto('/app/');
  const promptInput = page.getByTestId('prompt-input');
  await promptInput.fill('Keep this draft until I explicitly reset it.');

  const resetDraft = async () => {
    const button = page.getByRole('button', { name: 'Reset Draft' });
    if (!(await button.isVisible())) await page.getByTestId('editor-more-actions').locator('summary').click();
    await button.click();
  };

  await resetDraft();
  const dialog = page.getByRole('dialog', { name: 'Reset this draft?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(promptInput).toHaveValue('Keep this draft until I explicitly reset it.');

  await resetDraft();
  await dialog.getByRole('button', { name: 'Reset draft' }).click();
  await expect(promptInput).toHaveValue('');
  await page.reload();
  await page.getByRole('button', { name: 'Undo reset' }).click();
  await expect(promptInput).toHaveValue('Keep this draft until I explicitly reset it.');
});

test('mobile Clear requires confirmation and restores the cleared composer', async ({ page }) => {
  await page.goto('/mobile/');
  await page.getByRole('button', { name: '+ Compose' }).click();
  const composer = page.getByRole('textbox', { name: 'Write or paste a rough prompt' });
  await composer.fill('Keep this mobile composer draft.');

  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Clear composer?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(composer).toHaveValue('Keep this mobile composer draft.');

  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await dialog.getByRole('button', { name: 'Clear composer' }).click();
  await expect(composer).toHaveValue('');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(composer).toHaveValue('Keep this mobile composer draft.');
});

test('workspace navigation keeps browser history and routes a Free compare deep link to Evaluate', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pl2-telemetry', JSON.stringify({ consent: 'denied' }));
    localStorage.setItem('pl_telemetry_consent', 'denied');
  });

  await page.goto('/app/');
  await page.getByTestId('nav-library').click();
  await expect(page).toHaveURL(/\/app\/#\/library$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/$/);
  await expect(page.getByTestId('prompt-input')).toBeVisible();

  // Compare is a Pro feature in hosted builds with gates on, so a signed-in
  // Free account lands on Evaluate instead of the Compare arena.
  await page.goto('/app/#/compare');
  await expect(page).toHaveURL(/\/app\/#\/evaluate$/);
  await expect(page.getByText(/Compare · \d+ variants/)).toHaveCount(0);
});
