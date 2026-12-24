import { expect, test } from '@playwright/test';
import { SIGN_IN_BASE_URL } from '../../playwright.app.config.js';

// What a signed-out visitor sees between a Pro price and Stripe Checkout.
// Clerk is replaced by a stub that records the props our page hands to
// <SignIn>, so nothing here reaches the live sign-in service.
const CLERK_STUB = `window.Clerk = {
  loaded: false,
  version: '5.0.0',
  async load(options) { window.__clerkOptions = options; this.loaded = true; },
  addListener(listener) { listener({ client: { sessions: [] }, session: null, user: null, organization: null }); return () => {}; },
  mountSignIn(node, props) { window.__signInProps = props; node.textContent = 'Sign-in form'; },
  unmountSignIn() {},
};`;

const VIEWPORTS = [{ width: 1280, height: 900 }, { width: 390, height: 844 }];

async function openSignedOut(page, search) {
  await page.route(/^https:\/\/clerk\.promptlab\.tools\//, (route) => (
    route.request().url().includes('clerk.browser.js')
      ? route.fulfill({ contentType: 'application/javascript', body: CLERK_STUB })
      : route.abort()
  ));
  await page.goto(`${SIGN_IN_BASE_URL}/app/${search}`);
  await expect(page.getByText('Sign-in form')).toBeVisible();
  return page.evaluate(() => window.__signInProps);
}

for (const viewport of VIEWPORTS) {
  test.describe(`signed-out Pro purchase at ${viewport.width}px`, () => {
    test.use({ viewport });

    for (const [period, price] of [['monthly', '$9/month'], ['annual', '$79/year']]) {
      for (const source of ['&source=landing-pricing', '']) {
        test(`${period} plan ${source ? 'from the pricing page' : 'without a source'} stays on screen through sign-in and sign-up`, async ({ page }) => {
          const props = await openSignedOut(page, `?upgrade=pro&period=${period}${source}`);
          const card = page.getByTestId('signin-context');
          await expect(card.getByRole('heading')).toHaveText('Sign in or sign up to get Prompt Lab Pro');
          await expect(card).toContainText(`${period} plan (${price})`);
          await expect(card).toContainText('until you confirm in Stripe Checkout');
          await expect(card).toBeInViewport({ ratio: 1 });
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

          // Sign-up happens inside this page, so the plan above stays visible
          // and new accounts return to it instead of the marketing page.
          expect(props.withSignUp).toBe(true);
          // Clerk drops its "Sign up" link in this mode, so the card has to say
          // how a new customer gets an account.
          const cardText = await page.evaluate(() => window.__clerkOptions.localization?.signIn?.start?.subtitleCombined);
          expect(cardText).toContain('create your account');
          const returnUrl = `${SIGN_IN_BASE_URL}/app/?upgrade=pro&period=${period}${source}`;
          expect(props.forceRedirectUrl).toBe(returnUrl);
          expect(props.signUpForceRedirectUrl).toBe(returnUrl);
        });
      }
    }

    for (const [name, search] of [
      ['no upgrade parameter', ''],
      ['a period but no upgrade parameter', '?period=annual'],
      ['an invalid period', '?upgrade=pro&period=weekly&source=landing-pricing'],
    ]) {
      test(`${name} keeps the plain sign-in screen`, async ({ page }) => {
        const props = await openSignedOut(page, search);
        const card = page.getByTestId('signin-context');
        await expect(card.getByRole('heading')).toHaveText('Sign in to Prompt Lab');
        await expect(card).not.toContainText('$');
        expect(props.withSignUp).toBeFalsy();
        expect(props.forceRedirectUrl).toBeUndefined();
      });
    }
  });
}
