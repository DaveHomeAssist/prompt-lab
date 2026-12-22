import test from 'node:test';
import assert from 'node:assert/strict';
import { desktopSignInError } from '../app/desktopSignInError.js';

const GENERIC = 'Could not sign in to sync. Try again from Prompt Lab.';

test('desktop sign-in shows the specific native reason before the generic retry hint', () => {
  const gate = 'The Vercel preview login gate blocked the desktop sign-in request. Use a local sync API or a preview the app can reach.';
  assert.equal(desktopSignInError(gate), `${gate} ${GENERIC}`);
  assert.equal(desktopSignInError('sign-in timed out'), `Sign-in timed out. ${GENERIC}`);
  assert.equal(desktopSignInError(new Error('could not open the local sign-in port')), `Could not open the local sign-in port. ${GENERIC}`);
});

test('desktop sign-in keeps the generic message for empty or internal errors', () => {
  for (const value of [undefined, null, '', 'sign-in error', 'sync sign-in error', 'line\nbreak', 'x'.repeat(300), { code: 1 }]) {
    assert.equal(desktopSignInError(value), GENERIC);
  }
});
