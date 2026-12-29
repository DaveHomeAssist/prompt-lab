import { createClerkClient } from '@clerk/backend';
import { expect, test } from '@playwright/test';
import { forbiddenRequestCategory, isProductionLicenseResponse, readProductionFreeSmokeConfig, isAccountSyncRequest } from './production-auth.mjs';
import { openMore } from '../../prompt-lab-web/tests/app/write-screen.js';

// Explicit manual scope only: scheduled Library smoke must never create checkouts.
test('@production authenticated billing creates unpaid checkout and portal sessions', async ({ page, browser }) => {
  test.skip(process.env.PROMPTLAB_BILLING_CHECKOUT_SMOKE !== 'true', 'Requires explicit billing scope.');
  test.setTimeout(90_000);
  const { appUrl, clerkSecretKey, clerkUserId } = readProductionFreeSmokeConfig();
  const clerk = createClerkClient({ secretKey: clerkSecretKey });
  expect((await clerk.sessions.getSessionList({ userId: clerkUserId, status: 'active', limit: 100 })).data).toHaveLength(0);
  const blocked = [];
  let task;
  let sessionId;
  await page.addInitScript(() => {
    localStorage.setItem('pl_telemetry_consent', 'denied');
    localStorage.setItem('pl2-telemetry', JSON.stringify({ telemetryEnabled: false, pendingEvents: [] }));
  });
  await page.route('**/*', async route => {
    // Keep the shared QA account's synced Library out of this device-local fixture.
    if (isAccountSyncRequest(route.request().url())) { await route.abort('internetdisconnected'); return; }
    const category = forbiddenRequestCategory(route.request().url());
    if (category) { blocked.push(category); await route.abort('blockedbyclient'); }
    else await route.continue();
  });
  try {
    task = await clerk.agentTasks.create({
      onBehalfOf: { userId: clerkUserId }, permissions: '*', agentName: 'promptlab-billing-smoke',
      taskDescription: 'Create unpaid checkout quotes and a portal session; never submit payment or change a subscription.',
      redirectUrl: appUrl.href, sessionMaxDurationInSeconds: 300,
    });
    const initialLicense = page.waitForResponse(response => isProductionLicenseResponse(response.url(), appUrl.origin));
    await page.goto(task.url, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('tab', { name: 'Library', exact: true })).toBeVisible();
    sessionId = await page.evaluate(() => window.Clerk?.session?.id || '');
    expect(sessionId).toMatch(/^sess_/);
    const token = await page.evaluate(() => window.Clerk.session.getToken());
    const headers = { Authorization: `Bearer ${token}` };
    // Let the app's first validation finish before issuing billing requests.
    // Racing it could create duplicate QA customer records on a fresh account.
    const license = await initialLicense;
    expect(license.status()).toBe(200);
    const before = await license.json();
    expect(before.plan).toBe('free');
    expect(before.billingDisabled).not.toBe(true);

    for (const [period, priceId, dollars] of [
      ['monthly', 'price_1TM8l1AsNArhoaC1UZ0IATWJ', '9'],
      ['annual', 'price_1USDLGAsNArhoaC1xLbo1eqv', '79'],
    ]) {
      const response = await page.request.post(`${appUrl.origin}/api/billing/checkout`, {
        headers, data: { period, source: 'billing-restoration-smoke-20261012' },
      });
      expect(response.status()).toBe(200);
      const result = await response.json();
      expect(result.ok).toBe(true);
      expect(result.priceId).toBe(priceId);
      expect(result.period).toBe(period);
      expect(result.customerId).toBe(before.customerId);
      expect(new URL(result.url).origin).toBe('https://checkout.stripe.com');
      expect(result.checkoutSessionId).toMatch(/^cs_live_/);
      // A separate, empty context can render Stripe's hosted quote. The app's
      // request guard stays intact. Never fill or submit any payment fields.
      const quoteContext = await browser.newContext();
      try {
        const quote = await quoteContext.newPage();
        await quote.goto(result.url, { waitUntil: 'domcontentloaded' });
        await expect(quote.locator('body')).toContainText(new RegExp(`\\$${dollars}\\.00`));
        await expect(quote.locator('body')).toContainText(period === 'annual' ? /per year/i : /per month/i);
        console.info(`[billing-smoke] ${period} hosted Checkout displays USD ${dollars}.00`);
      } finally {
        await quoteContext.close();
      }
      // IDs identify only the synthetic QA sessions for immediate API expiration.
      // Checkout/portal URLs and authentication tokens must never enter logs.
      console.info(`[billing-smoke] ${period} unpaid session ${result.checkoutSessionId}`);
    }
    const portal = await page.request.post(`${appUrl.origin}/api/billing/portal`, { headers, data: {} });
    expect(portal.status()).toBe(200);
    expect(new URL((await portal.json()).url).origin).toBe('https://billing.stripe.com');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('tab', { name: 'Library', exact: true })).toBeVisible();
    await expect((await openMore(page)).getByTestId('billing-trigger')).toHaveText('Plan: Free, upgrade');
    const after = await page.request.post(`${appUrl.origin}/api/billing/license`, { headers, data: { action: 'validate' } });
    expect(after.status()).toBe(200);
    expect(await after.json()).toMatchObject({ plan: 'free', customerId: before.customerId, subscriptionId: '' });
    expect(blocked, 'No browser purchase, provider, or telemetry requests').toEqual([]);
  } finally {
    if (sessionId) await clerk.sessions.revokeSession(sessionId);
    else if (task) await clerk.agentTasks.revoke(task.agentTaskId);
    expect((await clerk.sessions.getSessionList({ userId: clerkUserId, status: 'active', limit: 100 })).data).toHaveLength(0);
  }
});
