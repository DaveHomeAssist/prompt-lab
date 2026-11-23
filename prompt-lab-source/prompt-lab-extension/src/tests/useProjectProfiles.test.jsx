import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import useProjectProfiles from '../hooks/useProjectProfiles.js';
import { loadProjectProfiles, writeProjectProfiles } from '../lib/projectProfiles.js';

const original = {
  id: 'original',
  name: 'Original',
  instructions: 'Keep the original.',
  selected: true,
  createdAt: '2026-11-23T12:00:00.000Z',
  updatedAt: '2026-11-23T12:00:00.000Z',
};

const imported = {
  id: 'imported',
  name: 'Imported',
  instructions: 'Keep the imported profile.',
  selected: false,
  createdAt: '2026-11-23T12:01:00.000Z',
  updatedAt: '2026-11-23T12:01:00.000Z',
};

beforeEach(() => {
  localStorage.clear();
  writeProjectProfiles([original]);
});

afterEach(() => cleanup());

it('adopts a same-window profile write before the next edit and after reload', async () => {
  const hook = renderHook(() => useProjectProfiles());
  expect(hook.result.current.profiles.map((entry) => entry.id)).toEqual(['original']);

  act(() => {
    writeProjectProfiles([original, imported]);
  });
  await waitFor(() => expect(hook.result.current.profiles.map((entry) => entry.id))
    .toEqual(['original', 'imported']));

  act(() => {
    hook.result.current.save({ ...imported, name: 'Edited imported' });
  });
  expect(loadProjectProfiles()).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'original' }),
    expect.objectContaining({ id: 'imported', name: 'Edited imported' }),
  ]));

  hook.unmount();
  const reloaded = renderHook(() => useProjectProfiles());
  expect(reloaded.result.current.profiles).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'original' }),
    expect.objectContaining({ id: 'imported', name: 'Edited imported' }),
  ]));
});
