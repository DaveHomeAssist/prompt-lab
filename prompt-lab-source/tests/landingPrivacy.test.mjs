import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { TELEMETRY_EVENT_SCHEMAS } from '../shared/telemetrySchema.js';
import { BUG_REPORT_LIMITS } from '../shared/bugReportText.js';
import { HOSTED_PROVIDER_CATALOGUE } from '../prompt-lab-extension/src/lib/hostedModels.js';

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
  assert.match(privacy, /Clearing your browser's data does not delete your hosted account, your synced Library/);
  assert.match(privacy, /No user-provided provider API keys stored/);
  assert.match(privacy, /operator-managed provider credential on the server/);
  assert.match(privacy, /source available under the repository's license/);
  assert.doesNotMatch(privacy, /Prompt Lab is open source/);
});

// PRIV-02: public copy states the deletion route the code ships. Supabase
// usage rows name the 90-day purge. The Redis profile TTL stays unnamed.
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

function withCommas(value) {
  return Number(value).toLocaleString('en-US');
}

test('privacy matches telemetry rows, bug reports, hosted processors, and the current version', async () => {
  const extensionPolicy = await readFile(new URL('../prompt-lab-extension/PRIVACY_POLICY.md', import.meta.url), 'utf8');
  const store = await readFile(new URL('../api/_lib/telemetryStore.js', import.meta.url), 'utf8');
  const api = await readFile(new URL('../api/telemetry.js', import.meta.url), 'utf8');
  const migration = await readFile(new URL('../supabase/migrations/20261130120000_telemetry_events.sql', import.meta.url), 'utf8');
  const bugApi = await readFile(new URL('../api/bug-report.js', import.meta.url), 'utf8');
  const redaction = await readFile(new URL('../prompt-lab-extension/src/lib/bugReporter.js', import.meta.url), 'utf8');
  const runtime = await readFile(new URL('../api/_lib/runtimeSafety.js', import.meta.url), 'utf8');
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

  assert.match(store, /export const TELEMETRY_RETENTION_DAYS = 90;/);
  assert.match(store, /country: \/\^\[A-Z\]\{2\}\$\/\.test\(code\) \? code : null/);
  assert.match(migration, /where day < \(\(timezone\('utc', now\(\)\)\)::date - 90\)/);
  assert.match(api, /isFeatureEnabled\('PROMPTLAB_TELEMETRY_ENABLED'\)/);
  assert.match(runtime, /const ENABLED_VALUES = new Set\(\['1', 'true', 'yes', 'on'\]\)/);
  assert.match(bugApi, /export const GITHUB_REPO = 'DaveHomeAssist\/prompt-lab'/);
  assert.match(bugApi, /\/api\/bug-report/);
  assert.match(redaction, /shared\/pii-patterns\.json/);
  assert.deepEqual(
    HOSTED_PROVIDER_CATALOGUE.map((provider) => provider.id).filter((id) => id !== 'anthropic'),
    ['openai', 'gemini', 'openrouter'],
  );

  for (const doc of [privacy, extensionPolicy]) {
    const flat = doc.replace(/\s+/g, ' ');
    assert.match(flat, doc === privacy ? /Last updated:?\*{0,2} December 28, 2026/ : /Last updated:?\*{0,2} November 30, 2026/);
    assert.match(flat, /PROMPTLAB_TELEMETRY_ENABLED/);
    assert.match(flat, /In production that flag is on/);
    assert.doesNotMatch(flat, /off until it is set/);
    assert.match(flat, /set to on, true, yes, or 1/);
    assert.match(flat, /telemetry_events/);
    assert.match(flat, /two-letter country code/);
    assert.match(flat, /older than 90 days are deleted/);
    assert.match(flat, /does not include prompt text, model responses, the session id, an email address, or an IP address/);
    assert.match(flat, /When Redis is configured/);
    assert.match(flat, /\/api\/bug-report/);
    assert.match(flat, /DaveHomeAssist\/prompt-lab/);
    assert.match(flat, /shared\/pii-patterns\.json/);
    assert.match(flat, /prefilled GitHub issue/);
    assert.match(flat, /An email address is optional/);
    assert.match(flat, /OpenAI, Google Gemini, and OpenRouter/);
    assert.match(flat, /third-party processor/);
    assert.match(flat, /operator-managed provider credential on the server/);
    assert.match(flat, new RegExp(`up to ${BUG_REPORT_LIMITS.summary} characters`));
    assert.match(flat, new RegExp(`up to ${withCommas(BUG_REPORT_LIMITS.steps)} characters`));
    assert.match(flat, new RegExp(`up to ${BUG_REPORT_LIMITS.email} characters`));
    assert.match(flat, new RegExp(`${withCommas(BUG_REPORT_LIMITS.field)} characters`));
    assert.match(flat, new RegExp(`${BUG_REPORT_LIMITS.libraryTitle} characters`));
    assert.match(flat, new RegExp(`${BUG_REPORT_LIMITS.context} characters`));
    assert.match(flat, new RegExp(`${BUG_REPORT_LIMITS.contextShort} characters`));
    assert.match(flat, new RegExp(`${withCommas(BUG_REPORT_LIMITS.issueBody)} characters`));
    assert.match(flat, new RegExp(`${withCommas(BUG_REPORT_LIMITS.issueUrlBody)} characters`));
    for (const eventName of Object.keys(TELEMETRY_EVENT_SCHEMAS)) {
      assert.match(flat, new RegExp(eventName.replace(/\./g, '\\.')));
    }
    assert.doesNotMatch(flat, /180 days/);
    const emails = new Set(doc.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) || []);
    assert.deepEqual([...emails], ['avbydave@gmail.com']);
  }

  assert.match(privacy, new RegExp(`Prompt Lab v${pkg.version}`));
  assert.doesNotMatch(privacy, /v1\.7\.1/);
  assert.equal(pkg.version, '1.10.0');
  assert.doesNotMatch(privacy, /\bnever\b/i);
});

test('privacy permanent-delete wording keeps retained conflict copies visible', async () => {
  const migration = await readFile(new URL('../supabase/migrations/20261101113124_account_sync.sql', import.meta.url), 'utf8');
  const erase = await readFile(new URL('../supabase/migrations/20261101125531_sync_review3.sql', import.meta.url), 'utf8');
  assert.match(migration, /c_payload := case when c_deleted then null else change -> 'payload' end/);
  assert.match(erase, /delete from public\.sync_conflicts where user_id = uid/);
  assert.match(privacy, /permanently deleting a prompt removes that prompt's live content from your account/);
  assert.match(privacy, /Conflict copies of that prompt stay until a newer copy replaces them or you choose Delete my synced data/);
  assert.doesNotMatch(privacy, /permanently deleting a prompt removes its content from your account/);
});
