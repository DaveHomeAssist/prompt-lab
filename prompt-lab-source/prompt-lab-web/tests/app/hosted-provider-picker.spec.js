import { expect, test } from '@playwright/test';
import { ARTIFACT_DIR } from './artifact-dir.js';

const anthropicModels = [
  { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', input: 3, output: 15 },
];
const openaiModels = [
  { id: 'gpt-4o-mini', label: 'GPT-4o mini', input: 0.15, output: 0.6 },
];
const geminiModels = [
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', input: 0.15, output: 0.6 },
];
const openrouterModels = [
  { id: 'openai/gpt-4o-mini', label: 'GPT-4o mini', input: 0.15, output: 0.6 },
];

const allLive = {
  models: anthropicModels,
  providers: [
    { id: 'anthropic', label: 'Anthropic', live: true, default: true, defaultModel: 'claude-sonnet-4-6', models: anthropicModels },
    { id: 'openai', label: 'OpenAI', live: true, default: false, defaultModel: 'gpt-4o-mini', models: openaiModels },
    { id: 'gemini', label: 'Google Gemini', live: true, default: false, defaultModel: 'gemini-2.5-flash', models: geminiModels },
    { id: 'openrouter', label: 'OpenRouter', live: true, default: false, defaultModel: 'openai/gpt-4o-mini', models: openrouterModels },
  ],
};

const anthropicOnly = {
  models: anthropicModels,
  providers: [
    { id: 'anthropic', label: 'Anthropic', live: true, default: true, defaultModel: 'claude-sonnet-4-6', models: anthropicModels },
    { id: 'openai', label: 'OpenAI', live: false, reason: 'Hosted OpenAI is not configured.' },
    { id: 'gemini', label: 'Google Gemini', live: false, reason: 'Hosted Google Gemini is not configured.' },
    { id: 'openrouter', label: 'OpenRouter', live: false, reason: 'Hosted OpenRouter is not configured.' },
  ],
};

async function openProviders(page) {
  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  if (await settings.isVisible()) await settings.click();
  else {
    await page.getByRole('button', { name: 'More actions', exact: true }).click();
    await page.locator('#pl-header-more-panel').getByRole('button', { name: 'Settings', exact: true }).click();
  }
  await page.getByRole('button', { name: /Provider Settings/ }).click();
}

async function showPicker(page, catalogue) {
  await page.route('**/api/proxy', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: catalogue });
    return route.fulfill({ json: { content: [{ type: 'text', text: 'ok' }] } });
  });
  await page.goto('/app/');
  await openProviders(page);
  return page.getByRole('combobox', { name: 'Provider' });
}

for (const width of [1440, 375]) {
  test(`hosted picker shows every live provider at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const provider = await showPicker(page, allLive);
    await expect(provider).toBeEnabled();
    await expect(provider).toHaveValue('anthropic');
    await expect(provider.locator('option')).toHaveText([
      'Anthropic (hosted default)',
      'OpenAI',
      'Google Gemini',
      'OpenRouter',
    ]);
    await expect(page.getByText('is not configured')).toHaveCount(0);
    await provider.selectOption('gemini');
    await expect(page.getByRole('combobox', { name: 'Model' })).toHaveValue('gemini-2.5-flash');
    await expect(page.getByRole('option', { name: /Claude/ })).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Provider Settings' })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.screenshot({
      path: `${ARTIFACT_DIR}/hosted-provider-picker-all-${width}.png`,
      fullPage: true,
    });
  });

  test(`hosted picker shows only Anthropic when the others are not configured at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const provider = await showPicker(page, anthropicOnly);
    await expect(provider).toBeEnabled();
    await expect(provider).toHaveValue('anthropic');
    await expect(provider.locator('option')).toHaveText(['Anthropic (hosted default)']);
    await expect(page.getByRole('option', { name: 'OpenAI' })).toHaveCount(0);
    await expect(page.getByRole('option', { name: 'Google Gemini' })).toHaveCount(0);
    await expect(page.getByRole('option', { name: 'OpenRouter' })).toHaveCount(0);
    await expect(page.getByText('Hosted OpenAI is not configured.')).toBeVisible();
    await expect(page.getByText('Hosted Google Gemini is not configured.')).toBeVisible();
    await expect(page.getByText('Hosted OpenRouter is not configured.')).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Model' })).toHaveValue('claude-sonnet-4-6');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.screenshot({
      path: `${ARTIFACT_DIR}/hosted-provider-picker-anthropic-${width}.png`,
      fullPage: true,
    });
  });
}
