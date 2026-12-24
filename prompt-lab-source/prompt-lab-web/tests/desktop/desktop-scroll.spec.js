import { expect, test } from '@playwright/test';

// Q-025. The desktop document is locked (`body { overflow: hidden }` in
// prompt-lab-desktop/index.html), so the shell itself must bound its height and
// scroll inside each workspace. When it did not, everything below the first
// screen was painted outside the window with no way to reach it.
//
// These checks use a real wheel and a real Tab key against the built desktop
// bundle. Scripted scrolling is not enough: `scrollIntoView` moves
// `overflow: hidden` boxes that a person cannot scroll.

const VIEWPORTS = [
  // Default and minimum window sizes in src-tauri/tauri.conf.json.
  { width: 1100, height: 800 },
  { width: 360, height: 600 },
];

// `open` picks the pane that holds the long content when a narrow window shows
// one pane at a time. `target` names the last control where the list manages its
// own focus; otherwise the lowest control in the workspace is used.
const WORKSPACES = [
  { label: 'Write', hash: '#/' },
  { label: 'Library', hash: '#/library' },
  { label: 'Compose', hash: '#/composer', open: (page) => openPane(page, 'Composer views', /^Library/) },
  { label: 'Dual Pane prompt list', hash: '#/split', target: '[role="option"]:last-child', lastKey: 'End' },
  { label: 'Dual Pane editor', hash: '#/split', open: (page) => openPane(page, 'Dual pane mobile view', 'Write'), fits: true },
  { label: 'Evaluate', hash: '#/evaluate' },
  { label: 'Compare', hash: '#/compare', fits: true },
];

async function openPane(page, tablist, name) {
  const tab = page.getByRole('tablist', { name: tablist }).getByRole('tab', { name });
  if (await tab.isVisible()) await tab.click();
}

const PROMPT_COUNT = 50;
const RUN_COUNT = 20;

function seedState() {
  const nowIso = new Date().toISOString();
  return {
    library: Array.from({ length: PROMPT_COUNT }, (_, index) => ({
      id: `scroll-prompt-${index}`,
      title: `Scroll prompt ${index + 1}`,
      original: `Original body ${index + 1}. `.repeat(20),
      enhanced: `Enhanced body ${index + 1}. `.repeat(40),
      variants: [],
      notes: 'Desktop scroll fixture.',
      tags: ['scroll'],
      collection: 'Scroll',
      useCount: index,
      versions: [],
      testCases: [],
      createdAt: nowIso,
      updatedAt: nowIso,
      metadata: { purpose: 'Desktop scroll fixture', status: 'active' },
    })),
    runs: Array.from({ length: RUN_COUNT }, (_, index) => ({
      id: `scroll-run-${index}`,
      createdAt: new Date(Date.now() - index * 60_000).toISOString(),
      promptId: `scroll-prompt-${index}`,
      promptTitle: `Scroll prompt ${index + 1}`,
      mode: 'enhance',
      provider: 'fixture',
      model: 'fixture-model',
      input: 'Fixture input. '.repeat(10),
      output: 'Fixture output. '.repeat(20),
      latencyMs: 100,
      status: 'success',
    })),
  };
}

async function openDesktop(page, viewport) {
  const state = seedState();
  await page.setViewportSize(viewport);
  await page.addInitScript((library) => {
    localStorage.setItem('pl2-telemetry', JSON.stringify({ consent: 'denied' }));
    localStorage.setItem('pl_telemetry_consent', 'denied');
    localStorage.setItem('pl2-billing', JSON.stringify({ plan: 'pro', status: 'active', productName: 'Prompt Lab Pro' }));
    localStorage.setItem('pl2-library', JSON.stringify(library));
    localStorage.setItem('pl2-collections', JSON.stringify(['Scroll']));
  }, state.library);
  await page.goto('/');
  await expect(page.getByTestId('prompt-input')).toBeVisible();
  // Run history lives in IndexedDB, whose stores the app creates on start.
  await expect.poll(() => page.evaluate(async () => (
    (await indexedDB.databases()).some(({ name }) => name === 'prompt_lab_local')
  ))).toBe(true);
  await page.evaluate((runs) => new Promise((resolve, reject) => {
    const request = indexedDB.open('prompt_lab_local');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('eval_runs', 'readwrite');
      runs.forEach((run) => tx.objectStore('eval_runs').put(run));
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }), state.runs);
}

// Marks the last control and reports where it starts, so a fixture that stops
// overflowing cannot pass quietly.
function markLastControl(page, target) {
  return page.evaluate((targetSelector) => {
    document.querySelector('[data-scroll-target]')?.removeAttribute('data-scroll-target');
    const selector = 'a[href], button, input, select, textarea, [role="option"]';
    const controls = [...document.querySelectorAll('#prompt-lab-main :is(' + selector + ')')]
      .filter((el) => !el.disabled && el.tabIndex >= 0 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      .filter((el) => el.getBoundingClientRect().height > 4);
    const last = targetSelector ? document.querySelector(targetSelector) : controls.reduce((a, b) => (
      b.getBoundingClientRect().bottom >= a.getBoundingClientRect().bottom ? b : a
    ));
    last.setAttribute('data-scroll-target', '');
    return {
      name: (last.getAttribute('aria-label') || last.textContent || last.tagName).trim().slice(0, 60),
      bottom: Math.round(last.getBoundingClientRect().bottom),
    };
  }, target);
}

// In view means a click at its centre would land on it: inside the window, not
// clipped by a panel, and not covered by the navigation bar.
function targetInView(page) {
  return page.evaluate(() => {
    const el = document.querySelector('[data-scroll-target]');
    if (!el) return false;
    const box = el.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return Boolean(hit && (el === hit || el.contains(hit)));
  });
}

async function wheelToTarget(page, viewport) {
  const x = await page.evaluate(() => {
    const box = document.querySelector('[data-scroll-target]').getBoundingClientRect();
    return box.left + box.width / 2;
  });
  await page.mouse.move(Math.min(Math.max(x, 5), viewport.width - 5), viewport.height * 0.6);
  for (let step = 0; step < 150; step += 1) {
    if (await targetInView(page)) return true;
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(25);
  }
  return targetInView(page);
}

async function tabToTarget(page, viewport, lastKey) {
  await page.locator('#prompt-lab-main').focus();
  for (let step = 0; step < 900; step += 1) {
    await page.keyboard.press('Tab');
    if (lastKey && await page.evaluate(() => document.activeElement?.getAttribute('role') === 'option')) {
      await page.keyboard.press(lastKey);
      await expect(page.locator('[data-scroll-target]')).toBeFocused();
    }
    if (await page.evaluate(() => document.activeElement?.hasAttribute('data-scroll-target'))) {
      return targetInView(page);
    }
  }
  return false;
}

for (const viewport of VIEWPORTS) {
  for (const workspace of WORKSPACES) {
    test(`${workspace.label} reaches its last control at ${viewport.width}x${viewport.height}`, async ({ page }) => {
      await openDesktop(page, viewport);

      for (const [method, reach] of [['wheel', wheelToTarget], ['keyboard', tabToTarget]]) {
        await page.goto('about:blank');
        await page.goto(`/${workspace.hash}`);
        await expect(page.getByRole('banner')).toBeVisible();
        await page.waitForTimeout(500);
        await workspace.open?.(page);
        const last = await markLastControl(page, workspace.target);
        if (!workspace.fits) {
          expect(last.bottom, 'the fixture must overflow the window').toBeGreaterThan(viewport.height);
        }
        const ok = await reach(page, viewport, workspace.lastKey);
        expect(ok, `${method} could not bring "${last.name}" into view`).toBe(true);
      }

      // The window itself stays still; only the workspace moves.
      expect(await page.evaluate(() => [
        document.documentElement.scrollTop, document.body.scrollTop, document.getElementById('root').scrollTop,
      ])).toEqual([0, 0, 0]);
    });
  }
}
