import { describe, expect, it } from 'vitest';
import { parseLandingIntent } from '../lib/landingAttribution.js';
import { buildAuthRedirectUrls, buildSignInContext, clearSignUpStep } from '../lib/signInContext.js';

const annual = { upgrade: 'pro', period: 'annual', source: 'landing-pricing' };

describe('signed-out sign-in context (AUD-006)', () => {
  it('explains an upgrade sign-in and names the chosen plan', () => {
    const context = buildSignInContext(annual);
    expect(context.upgrade).toBe(true);
    expect(context.heading).toBe('Sign in or sign up to get Prompt Lab Pro');
    expect(context.body).toContain('annual plan ($79/year)');
    expect(context.body).toContain('Nothing is charged until you confirm in Stripe Checkout');
    expect(buildSignInContext({ ...annual, period: 'monthly' }).body).toContain('monthly plan ($9/month)');
  });

  it('falls back to a plain sign-in message without a valid intent', () => {
    for (const intent of [null, {}, { ...annual, upgrade: 'free' }, { ...annual, period: 'weekly' }]) {
      const context = buildSignInContext(intent);
      expect(context.upgrade).toBe(false);
      expect(context.heading).toBe('Sign in to Prompt Lab');
    }
  });

  it.each([['monthly', '$9/month'], ['annual', '$79/year']])('names the %s plan when the link has no attribution source', (period, price) => {
    const intent = parseLandingIntent(`?upgrade=pro&period=${period}`);
    expect(buildSignInContext(intent)).toMatchObject({ upgrade: true, period });
    expect(buildSignInContext(intent).body).toContain(`${period} plan (${price})`);
    const urls = buildAuthRedirectUrls(`https://promptlab.tools/app?upgrade=pro&period=${period}`, intent);
    expect(urls.forceRedirectUrl).toBe(`https://promptlab.tools/app/?upgrade=pro&period=${period}`);
    expect(urls.signUpForceRedirectUrl).toBe(urls.forceRedirectUrl);
  });

  it('returns every Clerk redirect to /app/ with the upgrade intent', () => {
    const urls = buildAuthRedirectUrls('https://promptlab.tools/app/?upgrade=pro&period=annual&source=landing-pricing&extra=1#/create', annual);
    const expected = 'https://promptlab.tools/app/?extra=1&upgrade=pro&period=annual&source=landing-pricing#/create';
    expect(urls.forceRedirectUrl).toBe(expected);
    expect(urls.signUpForceRedirectUrl).toBe(expected);
    expect(urls.fallbackRedirectUrl).toBe(expected);
    expect(urls.signUpFallbackRedirectUrl).toBe(expected);
  });

  it('returns a plain sign-in to /app/ instead of the marketing page', () => {
    const urls = buildAuthRedirectUrls('https://promptlab.tools/app/?stale=1', null);
    expect(urls.forceRedirectUrl).toBeUndefined();
    expect(urls.signUpForceRedirectUrl).toBeUndefined();
    expect(urls.fallbackRedirectUrl).toBe('https://promptlab.tools/app/');
    expect(urls.signUpFallbackRedirectUrl).toBe('https://promptlab.tools/app/');
  });

  it.each(['#/library', '#/compare', '#/split/write', '#/settings', '#share=eyJvcmlnaW5hbCI6ImhpIn0=', '#pack=YWJj'])('preserves a validated incoming destination for sign in and sign up: %s', hash => {
    const urls = buildAuthRedirectUrls(`https://promptlab.tools/app/?stale=1${hash}`, null);
    expect(urls.fallbackRedirectUrl).toBe(`https://promptlab.tools/app/${hash}`);
    expect(urls.signUpFallbackRedirectUrl).toBe(urls.fallbackRedirectUrl);
  });

  it('normalizes path deep links and rejects unsafe fragments and protocols', () => {
    expect(buildAuthRedirectUrls('https://promptlab.tools/app/#share=YWJj%3D', null).fallbackRedirectUrl).toBe('https://promptlab.tools/app/#share=YWJj=');
    expect(buildAuthRedirectUrls('https://promptlab.tools/app/library', null).fallbackRedirectUrl).toBe('https://promptlab.tools/app/#/library');
    for (const hash of ['#//evil.example', '#/unknown', '#share=<script>', '#https://evil.example']) {
      expect(buildAuthRedirectUrls(`https://promptlab.tools/app/${hash}`, null).fallbackRedirectUrl).toBe('https://promptlab.tools/app/');
    }
    expect(buildAuthRedirectUrls('javascript:alert(1)', null).fallbackRedirectUrl).toBeUndefined();
  });

  it('keeps a Stripe return outcome through the sign-in redirect', () => {
    const success = buildAuthRedirectUrls('https://promptlab.tools/app/?billing=success&stale=1', null);
    expect(success.forceRedirectUrl).toBeUndefined();
    expect(success.fallbackRedirectUrl).toBe('https://promptlab.tools/app/?billing=success');
    expect(success.signUpFallbackRedirectUrl).toBe('https://promptlab.tools/app/?billing=success');
    const cancelled = buildAuthRedirectUrls('https://promptlab.tools/app/?billing=canceled', null);
    expect(cancelled.fallbackRedirectUrl).toBe('https://promptlab.tools/app/?billing=cancelled');
    const ignored = buildAuthRedirectUrls('https://promptlab.tools/app/?billing=evil', null);
    expect(ignored.fallbackRedirectUrl).toBe('https://promptlab.tools/app/');
  });

  it.each([
    ['#/create/verify?sign_up_force_redirect_url=x', '/app/?upgrade=pro&period=annual'],
    ['#/create/continue', '/app/?upgrade=pro&period=annual'],
    ['#/create', null],
    ['#/library', null],
    ['', null],
  ])('clears a finished sign-up step from the address before the app opens: %s', (hash, expected) => {
    const replaced = [];
    clearSignUpStep({
      location: { pathname: '/app/', search: '?upgrade=pro&period=annual', hash },
      history: { state: null, replaceState: (_state, _title, url) => replaced.push(url) },
    });
    expect(replaced).toEqual(expected ? [expected] : []);
  });
});
