import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { switchTheme } from './theme-toggle.js';
import { fixtureTextFor } from '../../../tests/enhance-followup-matrix.mjs';
import { chooseMore, openGenerationSettings, openMore, openSettings } from './write-screen.js';

async function open(page, viewport = { width: 1440, height: 900 }) {
  // The dev server hands every model request to this fixture before any network call.
  await page.addInitScript(text => {
    localStorage.setItem('pl_telemetry_consent', 'denied');
    window.__sent = [];
    window.__PROMPTLAB_PROVIDER_FIXTURE__ = async payload => {
      window.__sent.push({ model: payload.model, text: JSON.stringify(payload.messages) });
      return { content: [{ type: 'text', text }], provider: 'fixture', model: 'fixture-model' };
    };
  }, fixtureTextFor({ system: '' }));
  await page.route('**/api/**', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
  await page.setViewportSize(viewport);
  await page.goto('/app/');
  await expect(page.getByTestId('first-screen')).toBeVisible();
}

const inside = async (page, locator) => {
  const box = await locator.boundingBox();
  const { width, height } = page.viewportSize();
  return Boolean(box) && box.x >= 0 && box.y >= 0 && box.x + box.width <= width + 0.5 && box.y + box.height <= height + 0.5;
};

const pageOverflow = page => page.evaluate(() => ({
  x: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
  y: Math.max(0, document.documentElement.scrollHeight - document.documentElement.clientHeight),
}));

for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test(`one box and one button at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await open(page, viewport);
    const refine = page.getByTestId('refine-action');
    await expect(page.getByRole('heading', { name: 'What do you want the AI to do?' })).toBeVisible();
    await expect(page.getByTestId('prompt-input')).toHaveAttribute('placeholder', 'Write it roughly. Refine turns it into a clear prompt.');
    await expect(refine).toHaveText('Refine prompt');
    await expect(refine).toBeDisabled();
    expect(await inside(page, refine)).toBe(true);
    await expect(page.getByTestId('generation-settings-toggle')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('generation-settings-toggle')).toContainText('General · Change');
    await expect(page.getByTestId('write-box-settings')).toHaveCount(0);

    // Controls that used to crowd this screen now live behind More or settings.
    await expect(page.getByRole('region', { name: 'Editing context' })).toHaveCount(0);
    await expect(page.getByTestId('split-result-empty')).toHaveCount(0);
    await expect(page.locator('header').getByRole('button', { name: 'Settings', exact: true })).toHaveCount(0);
    await expect(page.locator('header').getByTestId('project-profile-chip')).toBeHidden();
    await expect(page.locator('header').getByTestId('billing-trigger')).toHaveCount(0);

    const starters = page.getByRole('group', { name: 'Or start from' }).getByRole('button');
    await expect(starters).toHaveText(['Email Drafter', 'Transcript Summary - Markdown', 'Code Review', 'Decision Matrix', 'Brainstorm Facilitator']);
    await page.getByTestId('prompt-input').fill('Write a release note about the export button.');
    await expect(refine).toBeEnabled();
    await expect(page.getByTestId('first-screen')).toBeVisible();
    // The screen's own background reaches the bottom of the workspace.
    expect(await page.evaluate(() => {
      const bottom = selector => document.querySelector(selector).getBoundingClientRect().bottom;
      return bottom('#prompt-lab-main') - bottom('[data-testid="first-screen"]');
    })).toBeLessThan(1.5);
    expect(await inside(page, refine)).toBe(true);
    expect(await pageOverflow(page)).toEqual({ x: 0, y: 0 });
  });
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`settings open in the box and are used by Refine at ${viewport.width}px`, async ({ page }) => {
    await open(page, viewport);
    const settings = await openGenerationSettings(page, { all: false });
    await expect(page.getByRole('group', { name: 'Or start from' })).toHaveCount(0);
    for (const name of ['Provider', 'Mode', 'Rewrite style']) await expect(settings.getByRole('combobox', { name, exact: true })).toBeVisible();
    await expect(settings.getByLabel('Model', { exact: true })).toBeVisible();
    expect(await inside(page, page.getByTestId('refine-action'))).toBe(true);

    await settings.getByRole('combobox', { name: 'Provider', exact: true }).selectOption('openai');
    const model = await settings.getByLabel('Model', { exact: true }).inputValue();
    expect(model).toMatch(/^gpt/);
    await settings.getByRole('combobox', { name: 'Mode', exact: true }).selectOption('agent');
    await settings.getByRole('combobox', { name: 'Rewrite style', exact: true }).selectOption('rebuilt');
    const toggle = page.getByTestId('generation-settings-toggle');
    await expect(toggle).toContainText(`${model} · Agent · Close`);

    // Nothing the old stack offered was dropped.
    await openGenerationSettings(page);
    for (const label of ['Task type']) await expect(settings.getByRole('radiogroup', { name: label })).toBeVisible();
    await expect(settings.getByRole('combobox', { name: 'Intended destination' })).toBeVisible();
    for (const name of ['New custom mode', 'Structure system prompt', 'Extract template']) await expect(settings.getByRole('button', { name, exact: true })).toBeVisible();
    await settings.getByText(/^Generation options ·/).click();
    await expect(settings.getByRole('button', { name: 'Shorten source', exact: true })).toBeVisible();
    await expect(settings.getByRole('combobox', { name: 'Generation output budget' })).toBeVisible();

    await toggle.click();
    await expect(settings).toHaveCount(0);
    await page.reload();
    await expect(toggle).toContainText(`${model} · Agent · Change`);

    await page.getByTestId('prompt-input').fill('Write a release note about the export button.');
    await page.getByTestId('refine-action').click();
    await expect(page.getByTestId('output-textarea')).toBeVisible();
    const sent = await page.evaluate(() => window.__sent);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain('Write a release note about the export button.');
    expect(sent[0].model).toBe(model);
    await expect(page.getByTestId('first-screen')).toHaveCount(0);
    // The same box stays beside the result, still with its settings folded away.
    await expect(page.getByTestId('write-box-settings')).toHaveCount(0);
    if (viewport.width > 1000) await expect(page.getByTestId('prompt-input')).toBeVisible();
    else {
      await expect(page.getByTestId('prompt-input')).toBeHidden();
      await page.getByRole('group', { name: 'Workspace pane' }).getByRole('button', { name: 'Source', exact: true }).click();
      await expect(page.getByTestId('prompt-input')).toHaveValue('Write a release note about the export button.');
    }
  });
}

test('a starter fills the box as a new draft and leaves the saved prompt alone', async ({ page }) => {
  await open(page);
  await page.getByTestId('prompt-input').fill('My own words.');
  await page.getByRole('button', { name: 'Load Email Drafter', exact: true }).click();
  await expect(page.getByTestId('prompt-input')).toHaveValue(/^Draft a professional email\./);
  await expect(page.getByTestId('prompt-input')).toBeFocused();
  await expect(page.getByTestId('first-screen')).toBeVisible();
  await page.getByRole('button', { name: /^Restore/ }).click();
  await expect(page.getByTestId('prompt-input')).toHaveValue('My own words.');
  await page.getByTestId('nav-library').click();
  await expect(page.getByRole('button', { name: 'Inspect Email Drafter', exact: true })).toHaveCount(1);
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`More reaches every control that left the screen at ${viewport.width}px`, async ({ page }) => {
    await open(page, viewport);
    const input = page.getByTestId('prompt-input');
    await input.fill('Write a release note about the export button.');

    const panel = await openMore(page);
    for (const name of ['Settings', 'Command palette', 'Project profile: None', 'Preview and dictate', 'Scratch beside Write', 'Prompts beside Write', 'Chat beside Write', 'Run Cases (Pro)', 'Save as new prompt', 'Reset Draft', 'Plan: Free, upgrade']) {
      await expect(panel.getByRole('button', { name, exact: true }), name).toBeVisible();
    }
    expect(await inside(page, panel)).toBe(true);
    expect(await panel.locator('button, a, select').evaluateAll(items => items.filter(el => el.getBoundingClientRect().height < 44).map(el => el.textContent))).toEqual([]);
    await page.keyboard.press('Escape');

    await expect(await openSettings(page)).toBeVisible();
    await page.getByRole('button', { name: 'Close settings' }).click();

    await chooseMore(page, 'Command palette');
    await expect(page.getByRole('dialog', { name: /Command palette/i })).toBeVisible();
    await page.keyboard.press('Escape');

    await chooseMore(page, 'Project profile: None');
    await expect(page.getByRole('listbox', { name: 'Project profiles' })).toBeVisible();
    expect(await inside(page, page.getByRole('listbox', { name: 'Project profiles' }))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'More actions', exact: true })).toBeFocused();

    await chooseMore(page, 'Preview and dictate');
    await expect(page.getByRole('button', { name: 'Dictate prompt' })).toBeVisible();
    await expect(page.getByTestId('copy-as')).toBeVisible();
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(input).toHaveCount(0);
    await page.getByTestId('first-screen').getByRole('button', { name: 'Write', exact: true }).click();
    await expect(input).toHaveValue('Write a release note about the export button.');
    await chooseMore(page, 'Preview and dictate');
    await expect(page.getByRole('button', { name: 'Dictate prompt' })).toHaveCount(0);

    for (const name of ['Scratch', 'Prompts', 'Chat']) {
      await chooseMore(page, `${name} beside Write`);
      const side = page.getByRole('complementary', { name: /beside Write$/ });
      await expect(side).toBeVisible();
      await expect(side.getByRole('tab', { name, exact: true })).toHaveAttribute('aria-selected', 'true');
      await page.getByRole('button', { name: /^Close .*panel/i }).click();
      await expect(side).toHaveCount(0);
    }

    await chooseMore(page, 'Plan: Free, upgrade');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');

    await chooseMore(page, 'Reset Draft');
    await expect(page.getByRole('dialog')).toBeVisible();
  });
}

test('an active project profile stays visible in the header', async ({ page }) => {
  await open(page);
  await chooseMore(page, 'Project profile: None');
  await page.getByRole('button', { name: 'Manage profiles' }).click();
  await page.getByLabel('Profile name').fill('Field notes');
  await page.getByLabel('Instructions').fill('Use field-note terms.');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await page.getByRole('button', { name: 'Close project profiles' }).click();
  const chip = page.locator('header').getByTestId('project-profile-chip');
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute('aria-label', 'Project profile: Field notes');
});

test('cancelling the first refine returns to the box with the prompt kept', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { window.__PROMPTLAB_PROVIDER_FIXTURE__ = () => new Promise(() => {}); });
  const input = page.getByTestId('prompt-input');
  await input.fill('Write a release note about the export button.');
  await page.getByTestId('refine-action').click();
  await page.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  await expect(page.getByText('Generation cancelled.', { exact: true })).toBeVisible();
  await expect(page.getByTestId('first-screen')).toBeVisible();
  await expect(input).toHaveValue('Write a release note about the export button.');
  await expect(page.getByTestId('refine-action')).toBeEnabled();
});

for (const viewport of [{ width: 375, height: 812 }, { width: 1440, height: 900 }]) {
  test(`saving a reused draft from the first screen goes through More at ${viewport.width}px`, async ({ page }) => {
    await open(page, viewport);
    const reused = 'Write a concise launch brief with three measured outcomes and a named owner.';
    await page.getByTestId('prompt-input').fill('Synthetic draft to discard before reusing the selected run.');
    await page.getByTestId('global-new-prompt').click();
    await page.getByRole('dialog', { name: 'Start a new prompt?' }).getByRole('button', { name: 'Start new prompt', exact: true }).click();
    await expect(page.getByTestId('first-screen')).toBeVisible();
    await page.getByTestId('prompt-input').fill(reused);
    // The first screen keeps Save in More. A page-level button is gone, which
    // is what production-activation.spec.js used to wait on after reuse.
    await expect(page.getByRole('button', { name: 'Save as new prompt', exact: true })).toHaveCount(0);
    await chooseMore(page, 'Save as new prompt');
    await expect.poll(() => page.evaluate((text) => JSON.parse(localStorage.getItem('pl2-library') || '[]').some((row) => row.original === text), reused)).toBe(true);
    await expect(page.getByRole('region', { name: 'Editing context' })).toContainText('No unsaved changes');
  });
}

test('New prompt returns to the first screen from the result workspace', async ({ page }) => {
  await open(page);
  await page.getByTestId('prompt-input').fill('Write a release note about the export button.');
  await page.getByTestId('refine-action').click();
  await expect(page.getByTestId('output-textarea')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Editing context' })).toBeVisible();
  // The bar beside the workspace owns the side panels there, so More does not repeat them.
  await expect((await openMore(page)).getByRole('button', { name: 'Scratch beside Write', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByTestId('global-new-prompt').click();
  await page.getByRole('dialog').getByRole('button', { name: /New prompt/i }).click();
  await expect(page.getByTestId('first-screen')).toBeVisible();
  await expect(page.getByTestId('prompt-input')).toHaveValue('');
  await expect(page.getByTestId('prompt-input')).toBeFocused();
});

test('contrast and touch targets hold in light and dark', async ({ page }) => {
  await open(page);
  await page.getByTestId('prompt-input').fill('Write a release note.');
  for (const mode of ['light', 'dark']) {
    if (await page.locator('.pl-app-shell').getAttribute('data-theme') !== mode) await switchTheme(page, mode);
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      await page.setViewportSize({ width, height });
      for (const settings of [false, true]) {
        const toggle = page.getByTestId('generation-settings-toggle');
        if ((await toggle.getAttribute('aria-expanded') === 'true') !== settings) await toggle.click();
        await page.waitForTimeout(400);
        const small = await page.getByTestId('first-screen').locator('button, select, summary, input, textarea').evaluateAll(items => items.flatMap(el => {
          const r = el.getBoundingClientRect();
          return el.type !== 'checkbox' && el.checkVisibility({ contentVisibilityAuto: true }) && (r.width < 44 || r.height < 44) ? [`${el.textContent.slice(0, 40)} ${r.width}x${r.height}`] : [];
        }));
        expect.soft(small, `${mode} ${width}`).toEqual([]);
        const axe = await new AxeBuilder({ page }).include('[data-testid="first-screen"]').include('header').withTags(['wcag2a', 'wcag2aa']).analyze();
        expect.soft(axe.violations.map(v => [v.id, v.nodes.map(n => n.target.join(' '))]), `${mode} ${width}`).toEqual([]);
      }
    }
  }
});
