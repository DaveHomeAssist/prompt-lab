import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  BILLING_OFFLINE_GRACE_DAYS,
  BILLING_REVALIDATE_AFTER_HOURS,
} from '../prompt-lab-extension/src/lib/billingPolicy.js';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const terms = await read('../prompt-lab-web/public/terms.html');
const policyDoc = await read('../docs/billing-policy.md');
const billingModal = await read('../prompt-lab-extension/src/modals/BillingModal.jsx');
const vercel = JSON.parse(await read('../vercel.json'));
const sitemap = await read('../prompt-lab-web/public/sitemap.xml');
const landing = await read('../prompt-lab-web/index.html');
const publisher = await read('../scripts/publish-landing.mjs');

const text = terms.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ');

test('terms page is served at /terms', () => {
  assert.ok(
    vercel.rewrites.some((rule) => rule.source === '/terms' && rule.destination === '/terms.html'),
    'vercel.json needs a /terms rewrite',
  );
  assert.match(terms, /<link rel="canonical" href="https:\/\/promptlab\.tools\/terms\.html">/);
});

test('the Pages publisher includes the public terms page', () => {
  assert.match(publisher, /\['terms\.html', 'terms\.html'\]/);
});

test('terms are final: no draft label, indexable and linked from the site and checkout', () => {
  assert.doesNotMatch(terms, /data-draft=/);
  assert.doesNotMatch(terms, /class="legal-flag"/, 'resolve or move every legal note to DECISIONS');
  assert.doesNotMatch(terms, /<title>[^<]*Draft[^<]*<\/title>/);
  assert.doesNotMatch(terms, /noindex/);
  assert.doesNotMatch(text, /DRAFT|not yet in effect|does not make this draft effective/i);
  assert.match(text, /By creating an account on the hosted web app or subscribing to Prompt Lab Pro, you agree to these terms/);
  assert.match(text, /Effective: /);
  assert.match(sitemap, /<loc>https:\/\/promptlab\.tools\/terms\.html<\/loc>/);
  assert.match(landing, /href="https:\/\/promptlab\.tools\/terms"/);
  assert.match(billingModal, /https:\/\/promptlab\.tools\/terms/);
});

test('published terms have no open placeholders and name the operator and law', () => {
  assert.doesNotMatch(terms, /data-decision=/);
  assert.doesNotMatch(terms.replace(/<[^>]+>/g, ' '), /\[[A-Z][A-Z ]+[:\]]/, 'unfilled bracket placeholder');
  assert.match(text, /run by David Robertson, an individual/);
  assert.match(text, /laws of the State of New Jersey, USA/);
  assert.match(text, /Effective: [A-Z][a-z]+ \d{1,2}, \d{4}/);
});

test('the only contact address is the public support email', () => {
  assert.match(terms, /mailto:avbydave@gmail\.com/);
  assert.match(policyDoc, /mailto:avbydave@gmail\.com/);
  assert.doesNotMatch(terms, /hi@promptlab\.tools/);
  assert.doesNotMatch(terms + policyDoc, /DaveRobertson/i);
});

test('terms cover every required topic', () => {
  for (const id of [
    'subscription', 'cancellation', 'refunds', 'failed-payments', 'device-access',
    'acceptable-use', 'disclaimers', 'liability', 'contact',
  ]) {
    assert.match(terms, new RegExp(`<h2 id="${id}">`), `missing section #${id}`);
  }
  assert.match(text, /renews automatically until you cancel/);
});

test('terms state the same prices as checkout', () => {
  // AUD-013: the dialog renders PRICE_COPY from shared/pricing.js;
  // tests/pricing-copy.test.mjs checks those amounts against these terms.
  assert.match(billingModal, /PRICE_COPY\.monthlyPerPeriod/);
  assert.match(billingModal, /PRICE_COPY\.annualPerPeriod/);
  assert.doesNotMatch(billingModal, /\$99\/year/);
  assert.match(text, /USD 9 per month or USD 79 per year/);
});

test('terms match the billing policy: refunds, disputes and device checks', () => {
  for (const doc of [text, policyDoc.replace(/<[^>]+>/g, ' ').replace(/\*\*/g, '').replace(/\s+/g, ' ')]) {
    assert.match(doc, /Refunds follow the law that applies to the purchase/);
    assert.match(doc, /Subscriptions bought in the 2026 Black Friday promotion renew at USD 79 per year/);
    assert.match(doc, /Annual subscriptions bought at the earlier price of USD 99 per year keep renewing at that price/);
    assert.match(doc, /A full refund ends Pro\./);
    assert.match(doc, /Monthly renewals are not refundable/);
    assert.doesNotMatch(doc, /14 days/);
    assert.doesNotMatch(doc, /30 days/);
  }
  assert.match(text, /Nothing in these terms limits a refund, withdrawal, or cancellation right you have under the law where you live/);
  assert.match(text, /we cancel your subscription immediately/);
  assert.match(text, new RegExp(`after ${BILLING_REVALIDATE_AFTER_HOURS} hours since its last check`));
  assert.match(text, /not a guaranteed maximum delay/);
  assert.match(text, /browser scheduling, network availability and server updates/);
  assert.doesNotMatch(text, /up to 6 hours to appear|Refresh Status applies it immediately/);
  assert.match(text, new RegExp(`for up to ${BILLING_OFFLINE_GRACE_DAYS} days after its last successful check`));
});

test('library export is described as free on every plan, not as a Pro feature', () => {
  assert.match(text, /JSON library export is available on every plan, including Free/);
  assert.doesNotMatch(text, /Pro adds[^.]*export/);
});
