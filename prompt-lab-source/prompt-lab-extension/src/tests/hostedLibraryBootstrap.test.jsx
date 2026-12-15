import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import useAccountSync from '../hooks/useAccountSync.js';
import usePromptLibrary from '../hooks/usePromptLibrary.js';
import { DEFAULT_LIBRARY_SEEDS } from '../constants.js';
import { storageKeys } from '../lib/storage.js';

const notify = vi.fn();
const clerkUser = { id: 'user_HostedFixture' };

async function openLibrary({ enabled = true, user = clerkUser } = {}) {
  const config = { enabled, url: 'https://fixture.supabase.co', publishableKey: 'fixture' };
  const { result } = renderHook(() => {
    const sync = useAccountSync({ config, clerkUser: user, clerkGetToken: async () => null });
    return { library: usePromptLibrary(notify), sync };
  });
  const expectedStatus = enabled ? (user ? 'auth' : 'signed-out') : 'off';
  await waitFor(() => expect(result.current.sync.status).toBe(expectedStatus));
  return result.current.library;
}

beforeEach(() => localStorage.clear());
afterEach(cleanup);

it('starts a fresh signed-in web restore without uploading starter prompts or folders', async () => {
  const result = await openLibrary();
  expect(result.library).toEqual([]);
  expect(result.collections).toEqual([]);
  expect(localStorage.getItem(storageKeys.library)).toBe('[]');
});

it('keeps an existing Library, including a customized starter, ready for the first merge', async () => {
  const entry = { ...DEFAULT_LIBRARY_SEEDS[0], id: 'custom', original: 'My edited instructions', collection: 'Work' };
  localStorage.setItem(storageKeys.library, JSON.stringify([entry]));
  const result = await openLibrary();
  expect(result.library).toMatchObject([{ id: 'custom', original: 'My edited instructions' }]);
  expect(result.collections).toContain('Work');
});

it.each([
  ['a hosted build with sync off', { enabled: false }],
  ['a surface without a hosted sign-in', { user: null }],
])('preserves the starter Library on %s', async (_label, settings) => {
  const result = await openLibrary(settings);
  expect(result.library.map(entry => entry.title)).toEqual(DEFAULT_LIBRARY_SEEDS.map(entry => entry.title));
  expect(result.collections).toContain('Handoff Templates');
});
