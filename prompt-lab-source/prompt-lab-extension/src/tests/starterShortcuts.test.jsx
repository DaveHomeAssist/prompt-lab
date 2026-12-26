import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import usePromptLibrary from '../hooks/usePromptLibrary.js';
import { DEFAULT_LIBRARY_SEEDS } from '../constants.js';
import { getStarterLibraries, loadStarterPack } from '../lib/seedTransform.js';

const PERSONAL_PACK = 'lib_project_prompt_instruments';
const SHORTCUTS = ['Email Drafter', 'Transcript Summary - Markdown', 'Code Review', 'Decision Matrix', 'Brainstorm Facilitator'];

// Q-035: what a new user is offered first.
describe('starter shortcuts', () => {
  beforeEach(() => localStorage.clear());

  it('offers a new user five shortcuts for five different jobs', async () => {
    const { result } = renderHook(() => usePromptLibrary(vi.fn()));
    await waitFor(() => expect(result.current.library).toHaveLength(DEFAULT_LIBRARY_SEEDS.length));
    expect(result.current.quickInject.map(entry => entry.title)).toEqual(SHORTCUTS);
  });

  it('keeps every starter prompt that shipped before the reorder', () => {
    expect(DEFAULT_LIBRARY_SEEDS.map(seed => seed.title).sort()).toEqual([
      'Brainstorm Facilitator', 'Code Review', 'Decision Matrix', 'Email Drafter', 'Function Generator',
      'Product Feature Spec', 'Root Cause Analysis', 'System Prompt Builder', 'Technical Blog Post',
      'Transcript Summary - Engineering Brief', 'Transcript Summary - High Recall', 'Transcript Summary - Markdown',
      'Transcript Summary - Strict JSON', 'Transcript Summary - Ultra Concise',
    ]);
  });

  it('leaves a saved Library in the order it was stored', async () => {
    const saved = [{ id: 'mine', title: 'Mine', original: 'Keep me' }, { id: 'other', title: 'Other', original: 'Me too' }];
    localStorage.setItem('pl2-library', JSON.stringify(saved));
    const { result } = renderHook(() => usePromptLibrary(vi.fn()));
    await waitFor(() => expect(result.current.library).toHaveLength(2));
    expect(result.current.library.map(({ id, original }) => [id, original])).toEqual([['mine', 'Keep me'], ['other', 'Me too']]);
  });
});

describe('personal starter pack', () => {
  beforeEach(() => localStorage.clear());

  it('is not offered to people who have not loaded it', () => {
    const ids = getStarterLibraries().map(library => library.id);
    expect(ids).not.toContain(PERSONAL_PACK);
    expect(ids).toContain('lib_stream_deck_buttons');
  });

  it('stays listed as loaded, with its prompts intact, for someone who already has it', () => {
    const { library } = loadStarterPack(PERSONAL_PACK, [], []);
    expect(library).toHaveLength(14);
    expect(getStarterLibraries().find(({ id }) => id === PERSONAL_PACK)).toMatchObject({ loaded: true, promptCount: 14 });
  });
});
