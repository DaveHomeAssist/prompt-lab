import { expect, test } from '@playwright/test';
import { SIGN_IN_BASE_URL } from '../../playwright.app.config.js';

const VIEWPORTS = [{ width: 1280, height: 900 }, { width: 390, height: 844 }];

const TEMPLATES = [
  'Cold email opening line', 'Sales copy for a product feature', 'LinkedIn connection request',
  'Email subject line A/B variants', 'Shopify product description', 'YouTube script hook',
  'Follow-up email after no reply', 'Instagram caption with hook', 'Objection handling response',
  'Blog post intro paragraph', 'Abandoned cart recovery email', 'Ad copy — problem/solution',
];

async function quiet(context) {
  await context.addInitScript(() => localStorage.setItem('pl_telemetry_consent', 'denied'));
  await context.route('**/api/**', (route) => route.fulfill({ status: 503, json: { error: 'Offline fixture' } }));
  await context.route(/^https:\/\/fonts\./, (route) => route.abort());
}

async function readTemplates(page) {
  await page.goto('/templates/index.html');
  return page.locator('.template-card').evaluateAll((cards) => cards.map((card) => ({
    title: card.querySelector('.card-title').textContent.trim(),
    text: card.querySelector('.card-preview').textContent.trim(),
    href: card.querySelector('a.card-btn').href,
  })));
}

test('all 12 template buttons open the app with their own template', async ({ page, context }) => {
  await quiet(context);
  const templates = await readTemplates(page);
  expect(templates.map((item) => item.title)).toEqual(TEMPLATES);
  for (const { title, text, href } of templates) {
    await test.step(title, async () => {
      const url = new URL(href);
      expect(`${url.origin}${url.pathname}`).toBe('https://promptlab.tools/app/');
      // A fresh tab each time, as a visitor would have.
      const app = await context.newPage();
      await app.goto(`/app/${url.hash}`);
      await expect(app.getByTestId('prompt-input')).toHaveValue(text);
      await expect(app.getByRole('dialog', { name: 'Save as new prompt' }).getByRole('textbox', { name: /title/i })).toHaveValue(title);
      await app.close();
    });
  }
});

test('a signed-out visitor returns to the chosen template after sign-in or sign-up', async ({ page, context }) => {
  await quiet(context);
  const templates = await readTemplates(page);
  await page.route(/^https:\/\/clerk\.promptlab\.tools\//, (route) => (
    route.request().url().includes('clerk.browser.js')
      ? route.fulfill({ contentType: 'application/javascript', body: `window.Clerk = {
          loaded: false, version: '5.0.0', async load() { this.loaded = true; },
          addListener(listener) { listener({ client: { sessions: [] }, session: null, user: null, organization: null }); return () => {}; },
          mountSignIn(node, props) { window.__signInProps = props; node.textContent = 'Sign-in form'; }, unmountSignIn() {},
        };` })
      : route.abort()
  ));
  for (const { href } of templates) {
    const target = `${SIGN_IN_BASE_URL}/app/${new URL(href).hash}`;
    expect(new URL(target).hash).toMatch(/^#share=/);
    await page.goto('about:blank');
    await page.goto(target);
    await expect(page.getByText('Sign-in form')).toBeVisible();
    const props = await page.evaluate(() => window.__signInProps);
    expect(props.fallbackRedirectUrl).toBe(target);
    expect(props.signUpFallbackRedirectUrl).toBe(target);
  }
});

for (const viewport of VIEWPORTS) {
  test(`a share link from the Library inspector imports the same prompt in a fresh browser at ${viewport.width}px`, async ({ browser, baseURL }) => {
    const prompt = {
      id: 'shared-source', title: 'Client brief — café', original: 'Draft a brief about {{topic}}',
      enhanced: 'Write a one page brief about {{topic}} for {{client}}.', tags: ['ops'], notes: 'Keep it short.',
      variants: [], currentVersionId: 'v1', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
    };
    const sender = await browser.newContext({ viewport, baseURL, permissions: ['clipboard-read', 'clipboard-write'] });
    await quiet(sender);
    await sender.addInitScript((row) => localStorage.setItem('pl2-library', JSON.stringify([row])), prompt);
    const library = await sender.newPage();
    await library.goto('/app/#/library');
    await library.getByRole('button', { name: `Inspect ${prompt.title}` }).click();
    const share = library.getByRole('button', { name: 'Share link', exact: true });
    // On phones the footer's second row sits below the fold until scrolled.
    await share.scrollIntoViewIfNeeded();
    await expect(share).toBeInViewport({ ratio: 0.95 });
    // The bottom navigation must not cover it either.
    expect(await share.evaluate((node) => {
      const box = node.getBoundingClientRect();
      return [box.top + 2, box.bottom - 2].every((y) => node.contains(document.elementFromPoint(box.left + box.width / 2, y)));
    })).toBe(true);
    await share.click();
    await expect(library.getByText('Share link copied')).toBeVisible();
    const link = await library.evaluate(() => navigator.clipboard.readText());
    expect(link.startsWith(`${baseURL}/app/#share=`)).toBe(true);
    if (process.env.PL_SHOT_DIR) await library.screenshot({ path: `${process.env.PL_SHOT_DIR}/share-${viewport.width}.png` });
    await sender.close();

    const receiver = await browser.newContext({ viewport });
    await quiet(receiver);
    const app = await receiver.newPage();
    await app.goto(link);
    await expect(app.getByTestId('prompt-input')).toHaveValue(prompt.original);
    const dialog = app.getByRole('dialog', { name: 'Save as new prompt' });
    await dialog.getByTestId('save-to-library').click();
    const saved = () => app.evaluate(() => JSON.parse(localStorage.getItem('pl2-library') || '[]').find((row) => row.title.startsWith('Client brief')));
    await expect.poll(saved).toMatchObject({
      title: prompt.title, original: prompt.original, enhanced: prompt.enhanced, tags: prompt.tags, notes: prompt.notes,
    });
    expect((await saved()).id).not.toBe(prompt.id);
    await receiver.close();
  });
}
