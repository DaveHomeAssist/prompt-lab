import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const privacy = await readFile(new URL('../prompt-lab-web/public/privacy.html', import.meta.url), 'utf8');
const webEntry = await readFile(new URL('../prompt-lab-web/app/main-web.jsx', import.meta.url), 'utf8');

test('privacy account claim matches the Clerk-gated hosted web app', () => {
  assert.match(webEntry, /<SignedOut>[\s\S]*<SignIn/);
  assert.match(
    privacy,
    /local extension or desktop shells; the hosted web app requires a Clerk account and sign-in/,
  );
  assert.doesNotMatch(privacy, /No mandatory user account, login, or registration flow/);
});

test('privacy discloses consent-gated, content-free landing attribution', () => {
  assert.match(privacy, /only after you allow analytics/);
  assert.match(privacy, /Google Analytics 4/);
  assert.match(privacy, /Google Analytics may set its own cookies after you allow analytics/);
  assert.match(privacy, /same-origin session storage/);
  assert.match(privacy, /Prompt text, model responses, documentation search terms, arbitrary URLs, email addresses, and provider API keys are not included/);
  assert.match(privacy, /random device id/);
  assert.match(privacy, /event name/);
  assert.match(privacy, /David Robertson, an individual/);
  assert.doesNotMatch(privacy, /\bnever\b/i);
});

// M-4: the Data Export section promised "library, experiments, and settings"
// while the shipped export omitted saved experiment test cases and never
// included settings at all. The page must describe exactly what exportLib
// writes, and the payload must carry the experiment surfaces it names.
const libraryHook = await readFile(
  new URL('../prompt-lab-extension/src/hooks/usePromptLibrary.js', import.meta.url),
  'utf8',
);

test('privacy export claim matches the shipped workspace export', () => {
  // The shipped payload carries both experiment surfaces...
  const payloadBlock = libraryHook.match(/const exportPayload = \{[\s\S]*?\n {4}\};/)?.[0] || '';
  assert.match(payloadBlock, /\bruns\b/, 'export payload must include evaluation runs');
  assert.match(payloadBlock, /\btestCases\b/, 'export payload must include experiment test cases');

  // ...and the privacy page describes that payload instead of a broader one.
  assert.match(privacy, /evaluation history/i);
  assert.match(privacy, /test cases/i);
  assert.doesNotMatch(
    privacy,
    /export your library, experiments, and settings/i,
    'privacy must not promise a settings export the product does not expose',
  );
  // Settings (provider API keys included) never leave the browser, and the
  // page must say so instead of promising to export them.
  assert.match(privacy, /API keys[^.]*are (never|not) (part of|included in)[^.]*export/i);
});


test('privacy discloses Free account billing validation and separates local and server records', () => {
  assert.match(privacy, /create a Stripe customer even on the Free plan, before you start a Pro upgrade/);
  assert.match(privacy, /account email and Clerk user ID to Stripe/);
  assert.match(privacy, /Removing local workspace data does not by itself delete/);
  assert.match(privacy, /No user-provided provider API keys stored/);
  assert.match(privacy, /operator-managed provider credential on the server/);
  assert.match(privacy, /source available under the repository's license/);
  assert.doesNotMatch(privacy, /Prompt Lab is open source/);
});

// PRIV-02: public copy states the deletion route the code ships, without a
// retention-period promise. The server TTL stays an implementation detail.
test('privacy states neutral retention and the deletion routes the code ships', async () => {
  const store = await readFile(new URL('../api/_lib/telemetryStore.js', import.meta.url), 'utf8');
  const api = await readFile(new URL('../api/telemetry.js', import.meta.url), 'utf8');
  const hook = await readFile(new URL('../prompt-lab-extension/src/hooks/useTelemetryState.js', import.meta.url), 'utf8');
  const extensionPolicy = await readFile(new URL('../prompt-lab-extension/PRIVACY_POLICY.md', import.meta.url), 'utf8');

  assert.match(store, /DEFAULT_RECORD_TTL_DAYS = 180;/);
  assert.match(store, /DEFAULT_EVENT_LIST_LIMIT = 2000;/);
  assert.match(api, /action'\) === 'withdraw'/);
  assert.match(hook, /telemetry\?action=withdraw/);

  for (const doc of [privacy, extensionPolicy]) {
    assert.match(doc, /as needed to operate the service/);
    assert.doesNotMatch(doc, /180 days/);
    assert.doesNotMatch(doc, /2,000 most recent events/);
    assert.match(doc, /asks its server to delete the device\s+profile, the contact record created from that device/);
    assert.match(doc, /Limited Use/);
    assert.match(doc, /avbydave@gmail\.com/);
    assert.match(doc, /David Robertson, an individual/);
    // The public contact address is the only email address the policy names.
    const emails = new Set(doc.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) || []);
    assert.deepEqual([...emails], ['avbydave@gmail.com']);
  }
});
