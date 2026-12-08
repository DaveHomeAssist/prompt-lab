import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { ARTIFACT_DIR } from './artifact-dir.js';

// Hosted-web mirror of prompt-lab-extension/e2e/follow-up-provenance.spec.js.
// The dev server consults window.__PROMPTLAB_PROVIDER_FIXTURE__ (providerFixture.js)
// before any transport. This spec installs that fixture and blocks the proxy
// and provider hosts, so suggestion text never leaves the browser and no key
// is read or sent. Widths are the hosted phone and desktop viewports.

const ARTIFACTS = ARTIFACT_DIR;
const SOURCE_OUTPUT = 'Actual answer from the saved run';
const SUGGESTION_TITLE = 'Next analysis';
const SUGGESTION_PROMPT = 'Analyze the next step from the saved answer.';
const PROVIDER_HOSTS = /api\.anthropic\.com|api\.openai\.com|generativelanguage\.googleapis|openrouter\.ai/;

const PARENT = {
  id: 'parent',
  title: 'Parent prompt',
  original: 'Original instructions',
  enhanced: 'Enhanced instructions',
  currentVersionId: 'parent-v1',
};

const SOURCE_RUN = {
  id: 'source-run',
  promptId: 'parent',
  promptVersionId: 'parent-v1',
  promptTitle: 'Parent prompt',
  mode: 'ab',
  status: 'success',
  input: 'Original instructions',
  output: SOURCE_OUTPUT,
  model: 'source-model',
  provider: 'fixture',
  createdAt: '2026-09-05T00:00:00.000Z',
};

function installHostedFixture({ parent, run, title, prompt }) {
  localStorage.setItem('pl_telemetry_consent', 'denied');
  localStorage.setItem('pl2-telemetry', JSON.stringify({ telemetryEnabled: false, pendingEvents: [] }));
  if (!localStorage.getItem('followup-fixture-seeded')) {
    localStorage.setItem('pl2-library', JSON.stringify([parent]));
    localStorage.setItem('pl2-eval-run-fallback', JSON.stringify([run]));
    localStorage.setItem('pl2-session-pl2-session', JSON.stringify({
      raw: parent.original,
      enhanced: parent.enhanced,
      editingId: parent.id,
      saveTitle: parent.title,
      tab: 'editor',
    }));
    localStorage.setItem('followup-fixture-seeded', 'true');
  }
  // Same fallback the extension spec forces: run history and "View source
  // output" read the seeded local record instead of a previous IndexedDB.
  const open = indexedDB.open.bind(indexedDB);
  indexedDB.open = (name, version) => {
    if (name === 'prompt_lab_local' || name === 'prompt_lab_durable') {
      throw new Error('Fixture fallback');
    }
    return open(name, version);
  };
  window.__followupRequests = [];
  window.__PROMPTLAB_PROVIDER_FIXTURE__ = (payload) => {
    window.__followupRequests.push({
      system: payload?.system || '',
      content: payload?.messages?.[0]?.content || '',
    });
    return Promise.resolve({
      provider: 'fixture',
      model: 'suggestion-model',
      content: [{ text: JSON.stringify({ suggestions: [{ title, prompt }] }) }],
    });
  };
}

async function saveShot(page, testInfo, name, locator) {
  if (locator) await locator.scrollIntoViewIfNeeded();
  const file = testInfo.outputPath(`${name}.png`);
  await (locator ? locator.screenshot({ path: file }) : page.screenshot({ path: file }));
  try {
    fs.mkdirSync(ARTIFACTS, { recursive: true });
    fs.copyFileSync(file, path.join(ARTIFACTS, `${name}.png`));
  } catch {
    // The artifact directory is the local PR handoff. CI keeps Playwright's copy.
  }
}

for (const [width, height] of [[375, 812], [1440, 900]]) {
  test(`hosted follow-up source, independent saving and reload at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(installHostedFixture, {
      parent: PARENT,
      run: SOURCE_RUN,
      title: SUGGESTION_TITLE,
      prompt: SUGGESTION_PROMPT,
    });
    const liveCalls = [];
    await page.route('**/api/proxy', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({ json: { models: [] } });
        return;
      }
      liveCalls.push(`${route.request().method()} ${route.request().url()}`);
      await route.abort('blockedbyclient');
    });
    await page.route(PROVIDER_HOSTS, async (route) => {
      liveCalls.push(`${route.request().method()} ${route.request().url()}`);
      await route.abort('blockedbyclient');
    });

    await page.goto('/app/');
    const resultPane = page.getByRole('group', { name: 'Workspace pane' }).getByRole('button', { name: 'Result', exact: true });
    if (await resultPane.isVisible()) await resultPane.click();
    const panel = page.getByTestId('follow-up-panel');
    await expect(panel).toBeVisible();
    await panel.getByRole('combobox', { name: 'Follow-up source' }).selectOption('source-run');
    await panel.getByTestId('suggest-follow-ups').click();
    await expect(panel.getByText(SUGGESTION_TITLE, { exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.__followupRequests.map((row) => row.content))).toEqual([SOURCE_OUTPUT]);
    expect(liveCalls, 'follow-up generation must stay on the fixture').toEqual([]);

    await panel.getByRole('button', { name: 'View source output', exact: true }).click();
    await expect(panel.getByText(SOURCE_OUTPUT, { exact: true })).toBeVisible();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('pl2-library')).find((row) => row.id === 'parent')?.completeness);
    const parentBefore = await page.evaluate(() => JSON.parse(localStorage.getItem('pl2-library')).find((row) => row.id === 'parent'));

    await page.evaluate(() => {
      const original = Storage.prototype.setItem;
      window.__failFollowupSave = true;
      Storage.prototype.setItem = function failFollowupSave(key, value) {
        if (window.__failFollowupSave && key === 'pl2-library') throw new DOMException('Fixture quota', 'QuotaExceededError');
        return original.call(this, key, value);
      };
    });
    await panel.getByRole('button', { name: 'Save to Library', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Save to Library', exact: true })).toBeEnabled();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pl2-library')).length)).toBe(1);

    await page.evaluate(() => { window.__failFollowupSave = false; });
    await panel.getByRole('button', { name: 'Save to Library', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Saved to Library', exact: true })).toBeDisabled();
    const library = await page.evaluate(() => JSON.parse(localStorage.getItem('pl2-library')));
    expect(library).toHaveLength(2);
    expect(library.find((row) => row.id === 'parent')).toEqual(parentBefore);
    expect(library.find((row) => row.id !== 'parent').metadata.followUpOrigin).toMatchObject({
      sourcePromptId: 'parent',
      sourceRunId: 'source-run',
      generationModel: 'suggestion-model',
    });
    expect(await page.evaluate(() => window.__followupRequests.length)).toBe(1);
    expect(liveCalls).toEqual([]);
    await saveShot(page, testInfo, `follow-up-provenance-source-${width}`, panel);

    await panel.getByRole('button', { name: 'Use in editor', exact: true }).click();
    await expect(page.getByTestId('prompt-input')).toHaveValue(SUGGESTION_PROMPT);
    await expect(page.getByRole('region', { name: 'Follow-up provenance' }).first()).toBeVisible();
    await expect.poll(async () => page.evaluate(() => {
      const session = JSON.parse(localStorage.getItem('pl2-session-pl2-session') || '{}');
      return session.followUpOrigin?.sourceRunId || '';
    })).toBe('source-run');

    await page.reload();
    const provenance = page.getByRole('region', { name: 'Follow-up provenance' }).first();
    await expect(page.getByTestId('prompt-input')).toHaveValue(SUGGESTION_PROMPT);
    await expect(provenance).toBeVisible();
    await expect(provenance).toContainText('Saved run output');
    await expect(provenance).toContainText('source-run');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(liveCalls).toEqual([]);
    await saveShot(page, testInfo, `follow-up-provenance-reload-${width}`, provenance);
    await saveShot(page, testInfo, `follow-up-provenance-viewport-${width}`);
  });
}
