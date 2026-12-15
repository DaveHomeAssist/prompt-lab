// Acceptance matrix for the Enhance input → result → follow-up path
// shipped in #324 (profiles on Enhance), #325 (variables before Enhance),
// #326 (cut-off recovery on the result), and #332 (Refine stays reachable).
//
// Both Playwright specs import this module so the web app and the extension
// judge the same criteria against a fixture provider. Nothing here calls a
// live model.

export const DRAFT = 'List the release steps.';
export const ENHANCED = 'You are a release engineer. List the ordered release steps. For each step name the owner, the evidence to collect, and a pass or fail.';
export const FOLLOW_UP_TITLE = 'Name the owners';
export const FOLLOW_UP_PROMPT = 'Name an owner and an evidence source for each release step, and mark the step pass or fail.';

export const VIEWPORTS = [
  { id: 'phone', width: 375, height: 812 },
  { id: 'desktop', width: 1440, height: 900 },
];

// Criteria the specs assert. A row that the product does not meet is recorded
// in docs/ENHANCE_FOLLOWUP_ACCEPTANCE.md instead of being weakened here.
export const MATRIX = [
  { id: 'keyboard', criterion: 'Keyboard only from the prompt input, through Enhance, to a follow-up action' },
  { id: 'focus-result', criterion: 'Focus moves into the result when Enhance finishes' },
  { id: 'focus-follow-up', criterion: 'Focus stays inside the follow-up panel after suggestions arrive' },
  { id: 'focus-use', criterion: 'Use in editor leaves focus on the prompt input' },
  { id: 'labels', criterion: 'Follow-up actions are visible and have accessible names' },
  { id: 'live-region', criterion: 'The existing result live region announces that Enhance finished' },
  { id: 'layout', criterion: 'At 375px and 1440px, follow-up controls do not overlap or sit off-screen' },
];

export function fixtureTextFor(payload) {
  const system = String(payload?.system || '');
  if (system.includes('FOLLOW-UP')) {
    return JSON.stringify({
      suggestions: [{ title: FOLLOW_UP_TITLE, prompt: FOLLOW_UP_PROMPT }],
    });
  }
  return JSON.stringify({
    schema_version: 2,
    primary_id: 'expanded',
    enhanced: ENHANCED,
    variants: [],
    change_summary: 'Added a release engineer role and a pass or fail for each step.',
    changes: [{
      type: 'added',
      label: 'Added a role, an owner, and a pass or fail output.',
      candidate_id: 'expanded',
    }],
    reasoning: 'Added a role and an output format so each step names an owner and evidence.',
    notes: 'Fixture enhancement for the acceptance matrix.',
    tags: ['fixture'],
  });
}

export function fixtureResponseFor(payload) {
  return {
    content: [{ type: 'text', text: fixtureTextFor(payload) }],
    provider: 'fixture',
    model: 'fixture-model',
    usage: { input: 24, output: 48, total: 72 },
  };
}

export function installQuietWorkspace() {
  localStorage.setItem('pl_telemetry_consent', 'denied');
  localStorage.setItem('pl2-telemetry', JSON.stringify({ consent: 'denied' }));
  localStorage.setItem('pl2-write-onboarding-dismissed', 'true');
}

async function tabTo(page, locator, limit = 60) {
  for (let step = 0; step < limit; step += 1) {
    const focused = await locator.evaluate((el) => el === document.activeElement).catch(() => false);
    if (focused) return step;
    await page.keyboard.press('Tab');
  }
  const where = await page.evaluate(() => {
    const el = document.activeElement;
    return `${el?.tagName || 'none'} ${el?.getAttribute?.('data-testid') || el?.getAttribute?.('aria-label') || el?.textContent?.trim()?.slice(0, 80) || ''}`;
  });
  throw new Error(`Keyboard did not reach the control in ${limit} tabs. Focus stayed on ${where}.`);
}

export async function measureFollowUpControls(page) {
  const panel = page.getByTestId('follow-up-panel');
  await panel.scrollIntoViewIfNeeded();
  return page.evaluate(() => {
    const root = document.querySelector('[data-testid="follow-up-panel"]');
    const controls = [...root.querySelectorAll('button, select, a, summary, input, textarea')];
    const problems = [];
    const named = controls.map((el) => {
      const rect = el.getBoundingClientRect();
      const name = (el.getAttribute('aria-label') || el.innerText || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 60);
      return { el, name, rect };
    }).filter((box) => box.rect.width > 0 && box.rect.height > 0);

    for (let i = 0; i < named.length; i += 1) {
      for (let j = i + 1; j < named.length; j += 1) {
        const a = named[i].rect;
        const b = named[j].rect;
        const overlapW = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const overlapH = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (overlapW > 4 && overlapH > 4) problems.push(`overlap: ${named[i].name} and ${named[j].name}`);
      }
    }

    named.forEach((box) => {
      box.el.scrollIntoView({ block: 'center', inline: 'nearest' });
      const rect = box.el.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (rect.left < -1 || rect.top < -1 || rect.right > vw + 1 || rect.bottom > vh + 1) {
        problems.push(`off-screen: ${box.name} at ${Math.round(rect.left)},${Math.round(rect.top)} ${Math.round(rect.width)}x${Math.round(rect.height)} in ${vw}x${vh}`);
      }
      let node = box.el.parentElement;
      while (node && node !== document.documentElement) {
        const style = getComputedStyle(node);
        const clipsX = style.overflowX === 'hidden' || style.overflowX === 'clip';
        const clipsY = style.overflowY === 'hidden' || style.overflowY === 'clip';
        if (clipsX || clipsY) {
          const parent = node.getBoundingClientRect();
          const visibleW = Math.min(rect.right, parent.right) - Math.max(rect.left, parent.left);
          const visibleH = Math.min(rect.bottom, parent.bottom) - Math.max(rect.top, parent.top);
          if ((clipsX && visibleW < rect.width - 2) || (clipsY && visibleH < rect.height - 2)) {
            const label = typeof node.className === 'string' ? node.className : node.tagName;
            problems.push(`clipped: ${box.name} by ${label}`);
            break;
          }
        }
        node = node.parentElement;
      }
      const hit = document.elementFromPoint(rect.left + (rect.width / 2), rect.top + (rect.height / 2));
      if (hit && hit !== box.el && !box.el.contains(hit) && !hit.contains(box.el)) {
        const hitName = (hit.getAttribute?.('aria-label') || hit.innerText || hit.tagName || '').replace(/\s+/g, ' ').trim().slice(0, 40);
        problems.push(`covered: ${box.name} center hits ${hitName}`);
      }
    });

    return {
      problems,
      count: named.length,
      names: named.map((box) => box.name),
    };
  });
}

/**
 * Keyboard path: focus the input, type, Enhance, then activate Suggest and
 * Use in editor without the pointer. Returns the observations the specs assert.
 */
export async function runEnhanceFollowUpJourney(page, { screenshotPath } = {}) {
  const input = page.getByTestId('prompt-input');
  await input.waitFor({ state: 'visible' });
  const deny = page.getByTestId('telemetry-deny');
  if (await deny.isVisible().catch(() => false)) {
    await deny.focus();
    await page.keyboard.press('Enter');
    await deny.waitFor({ state: 'hidden' });
  }

  await input.focus();
  await page.keyboard.type(DRAFT);
  await page.keyboard.press('Control+Enter');

  const output = page.getByTestId('output-textarea');
  await output.waitFor({ state: 'visible', timeout: 15_000 });
  const enhanced = await output.inputValue();

  const liveText = await page.getByTestId('output-panel').locator('[role="status"]').allInnerTexts();
  const focusAfterEnhance = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="output-panel"]');
    const el = document.activeElement;
    return {
      inResult: Boolean(panel && el && panel.contains(el)),
      id: el?.id || '',
      testid: el?.getAttribute?.('data-testid') || '',
    };
  });

  const suggest = page.getByTestId('suggest-follow-ups');
  await suggest.scrollIntoViewIfNeeded();
  const tabsToSuggest = await tabTo(page, suggest);
  await page.keyboard.press('Enter');

  const panel = page.getByTestId('follow-up-panel');
  const use = panel.getByRole('button', { name: 'Use in editor', exact: true });
  await use.waitFor({ state: 'visible', timeout: 15_000 });
  const labels = {
    suggest: await panel.getByRole('button', { name: /Suggest Follow-ups|Refresh/ }).isVisible(),
    use: await use.isVisible(),
    composer: await panel.getByRole('button', { name: 'Add to Composer', exact: true }).isVisible(),
    copy: await panel.getByRole('button', { name: `Copy follow-up: ${FOLLOW_UP_TITLE}`, exact: true }).isVisible(),
    save: await panel.getByRole('button', { name: 'Save to Library', exact: true }).isVisible(),
    source: await panel.getByRole('combobox', { name: 'Follow-up source', exact: true }).isVisible(),
  };

  const focusAfterSuggest = await page.evaluate(() => {
    const region = document.querySelector('[data-testid="follow-up-panel"]');
    const el = document.activeElement;
    return {
      inPanel: Boolean(region && el && region.contains(el)),
      name: (el?.getAttribute?.('aria-label') || el?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60),
    };
  });

  const layout = await measureFollowUpControls(page);
  const horizontalOverflow = await page.evaluate(() => (
    document.documentElement.scrollWidth - document.documentElement.clientWidth
  ));

  if (screenshotPath) {
    await panel.scrollIntoViewIfNeeded();
    await page.screenshot({ path: screenshotPath });
  }

  await use.scrollIntoViewIfNeeded();
  const tabsToUse = await tabTo(page, use);
  await page.keyboard.press('Enter');
  await input.waitFor({ state: 'visible' });
  const draftAfterUse = await input.inputValue();
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'prompt-input');
  const focusAfterUse = await page.evaluate(() => (
    document.activeElement?.getAttribute?.('data-testid') || document.activeElement?.id || document.activeElement?.tagName || ''
  ));

  return {
    enhanced,
    liveText,
    focusAfterEnhance,
    focusAfterSuggest,
    focusAfterUse,
    draftAfterUse,
    labels,
    layout,
    horizontalOverflow,
    tabsToSuggest,
    tabsToUse,
  };
}
