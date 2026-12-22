import { useState } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import usePersistenceFlow from '../hooks/usePersistenceFlow.js';
import { createPromptEntry, normalizeEntry } from '../lib/promptSchema.js';
import { encodeShare } from '../promptUtils.js';

const { sessionGet, sessionSet } = vi.hoisted(() => ({
  sessionGet: vi.fn((_key, cb) => cb(null)),
  sessionSet: vi.fn(),
}));

vi.mock('../lib/platform.js', () => ({
  sessionGet,
  sessionSet,
}));

function makeEntry(overrides = {}) {
  return normalizeEntry({
    id: 'templated-entry',
    title: 'Templated Prompt',
    original: 'Original body',
    enhanced: 'Hello {{name}} from {{date}}',
    tags: ['template', 'shared'],
    collection: 'Templates',
    createdAt: '2026-03-12T00:00:00.000Z',
    updatedAt: '2026-03-13T00:00:00.000Z',
    ...overrides,
  });
}

function renderPersistenceFlow({ entry = null, raw = '', enhanced = '', onDisplaceDraft = vi.fn(() => true) } = {}) {
  const notify = vi.fn();
  const setTab = vi.fn();
  const setABVariant = vi.fn();
  const bumpUse = vi.fn();
  const doSave = vi.fn((payload) => ({
    id: payload.editingId || 'saved-entry',
    title: payload.title || 'Saved Prompt',
  }));
  const library = entry ? [entry] : [];

  const hook = renderHook(() => {
    const [rawState, setRaw] = useState(raw);
    const [enhancedState, setEnhanced] = useState(enhanced);
    const [variants, setVariants] = useState([]);
    const [notes, setNotes] = useState('');
    const [enhMode, setEnhMode] = useState('balanced');
    const [composerBlocks, setComposerBlocks] = useState([]);

    const flow = usePersistenceFlow({
      ui: { notify, setTab, setABVariant, tab: 'editor', onDisplaceDraft },
      lib: { library, doSave, bumpUse },
      editor: {
        raw: rawState,
        enhanced: enhancedState,
        variants,
        notes,
        enhMode,
        setRaw,
        setEnhanced,
        setVariants,
        setNotes,
        setEnhMode,
        setComposerBlocks,
      },
    });

    return {
      ...flow,
      raw: rawState,
      enhanced: enhancedState,
      variants,
      notes,
    };
  });

  return { ...hook, notify, setTab, setABVariant, bumpUse, doSave };
}

describe('usePersistenceFlow share + template paths', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    window.location.hash = '';
  });

  it('shared_prompt_normalizes_on_load', async () => {
    const shared = {
      title: '   ',
      original: 'Prompt source',
      enhanced: 'Prompt enhanced',
      variants: [
        { label: 'Tighter', content: 'Prompt tighter' },
        { label: 42, content: '' },
      ],
      tags: ['shared', '', 99, 'handoff'],
      notes: 123,
    };
    window.location.hash = `#share=${encodeShare(shared)}`;

    const { result, notify } = renderPersistenceFlow();

    await waitFor(() => {
      expect(result.current.showSave).toBe(true);
    });

    expect(result.current.raw).toBe('Prompt source');
    expect(result.current.enhanced).toBe('Prompt enhanced');
    expect(result.current.variants).toEqual([{ label: 'Tighter', content: 'Prompt tighter' }]);
    expect(result.current.notes).toBe('');
    expect(result.current.saveTags).toEqual(['shared', 'handoff']);
    expect(result.current.saveTitle).toBe('Prompt enhanced');
    expect(result.current.sharedHashPending).toBe(false);
    expect(notify).toHaveBeenCalledWith('Shared prompt loaded!');
  });

  it('preserves the restored draft and saves shared content as a new record', async () => {
    const prior = { raw: 'Unsaved prior draft', enhanced: 'Prior result', editingId: 'original-record', editingVersionId: 'v1', saveTitle: 'Prior title', saveCollection: 'Private collection', saveTags: ['prior'] };
    sessionGet.mockImplementationOnce((_key, cb) => cb(prior));
    window.location.hash = `#share=${encodeShare({ original: 'Shared body', enhanced: 'Shared result', title: 'Shared title' })}`;
    const preserve = vi.fn(() => true);
    const { result, doSave } = renderPersistenceFlow({ onDisplaceDraft: preserve });
    await waitFor(() => expect(result.current.showSave).toBe(true));
    expect(preserve).toHaveBeenCalledTimes(1);
    expect(preserve.mock.calls[0][0]).toMatchObject({ editor: { raw: prior.raw }, persistence: { editingId: prior.editingId, editingVersionId: 'v1', saveCollection: prior.saveCollection } });
    expect(result.current.editingId).toBeNull();
    expect(result.current.editingVersionId).toBeNull();
    expect(result.current.saveCollection).toBe('');
    await act(async () => { await result.current.doSave(); });
    expect(doSave).toHaveBeenCalledWith(expect.objectContaining({ editingId: null, raw: 'Shared body', title: 'Shared title' }));
  });

  it('handles a shared link arriving after the editor has already mounted', async () => {
    const preserve = vi.fn(() => true);
    const { result, doSave } = renderPersistenceFlow({ raw: 'Live draft', onDisplaceDraft: preserve });
    act(() => result.current.setEditingId('prior-record'));
    await act(async () => {
      window.location.hash = `#share=${encodeShare({ original: 'Incoming live share', title: 'Live share' })}`;
      window.dispatchEvent(new Event('hashchange'));
    });
    await waitFor(() => expect(result.current.showSave).toBe(true));
    expect(preserve).toHaveBeenCalledWith(expect.objectContaining({ editor: expect.objectContaining({ raw: 'Live draft' }), persistence: expect.objectContaining({ editingId: 'prior-record' }) }));
    await act(async () => { await result.current.doSave(); });
    expect(doSave).toHaveBeenCalledWith(expect.objectContaining({ editingId: null, raw: 'Incoming live share' }));
  });

  it('keeps the current draft intact if recovery cannot be persisted', async () => {
    sessionGet.mockImplementationOnce((_key, cb) => cb({ raw: 'Keep this draft', editingId: 'original-record' }));
    window.location.hash = `#share=${encodeShare({ original: 'Shared body', title: 'Shared' })}`;
    const { result, notify } = renderPersistenceFlow({ onDisplaceDraft: () => false });
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining('could not be preserved')));
    expect(result.current.raw).toBe('Keep this draft');
    expect(result.current.editingId).toBe('original-record');
    expect(result.current.showSave).toBe(false);
  });

  it('template_fill_preserves_entry_metadata', async () => {
    const entry = Object.freeze(makeEntry());
    const { result } = renderPersistenceFlow({ entry });

    await act(async () => {
      await result.current.loadEntry(entry);
    });

    expect(result.current.pendingTemplate).toEqual(entry);
    expect(result.current.showVarForm).toBe(true);
    expect(result.current.pendingTemplate.createdAt).toBe('2026-03-12T00:00:00.000Z');

    act(() => {
      result.current.setVarVals({ name: 'Dana', date: '2026-03-17' });
      result.current.applyTemplate();
    });

    expect(result.current.enhanced).toBe('Hello Dana from 2026-03-17');
    // Filled values open as a new draft so Save cannot version the template.
    expect(result.current.editingId).toBeNull();
    expect(result.current.editingVersionId).toBeNull();
    expect(result.current.saveTitle).toBe(entry.title);
    expect(result.current.saveTags).toEqual(entry.tags);
    expect(result.current.saveCollection).toBe(entry.collection);
    expect(result.current.showVarForm).toBe(false);
    expect(result.current.pendingTemplate).toBe(null);
    expect(entry.createdAt).toBe('2026-03-12T00:00:00.000Z');
    expect(entry.tags).toEqual(['template', 'shared']);
  });

  it('skip loads the template itself and keeps its version history', async () => {
    const entry = Object.freeze(makeEntry());
    const { result } = renderPersistenceFlow({ entry });

    await act(async () => {
      await result.current.loadEntry(entry);
    });
    act(() => { result.current.skipTemplate(); });

    expect(result.current.editingId).toBe(entry.id);
    expect(result.current.enhanced).toBe(entry.enhanced);
    expect(result.current.raw).toBe(entry.original);
  });

  it('version_fields_round_trip', () => {
    const mockDexieTable = new Map();
    const created = createPromptEntry({
      id: 'versioned-entry',
      title: 'Versioned Prompt',
      original: 'Input',
      enhanced: 'Output',
      createdAt: '2026-03-15T00:00:00.000Z',
      updated_at: '2026-03-16T12:30:00.000Z',
      version: '7',
      schema_version: '2026-03',
    });

    mockDexieTable.set(created.id, structuredClone(created));
    const loaded = normalizeEntry(mockDexieTable.get(created.id));

    expect(loaded.version).toBe('7');
    expect(loaded.schema_version).toBe('2026-03');
    expect(loaded.updated_at).toBe('2026-03-16T12:30:00.000Z');
    expect(loaded.updatedAt).toBe('2026-03-16T12:30:00.000Z');
  });

  it('send_entry_to_ab_test_uses_template_resolution_before_variant_load', async () => {
    const entry = Object.freeze(makeEntry());
    const { result, setABVariant, setTab, bumpUse, notify } = renderPersistenceFlow({ entry });

    await act(async () => {
      await result.current.sendEntryToABTest(entry, 'a');
    });

    expect(result.current.pendingTemplate).toEqual(entry);
    expect(result.current.showVarForm).toBe(true);

    act(() => {
      result.current.setVarVals({ name: 'Dana', date: '2026-03-18' });
      result.current.applyTemplate();
    });

    expect(setABVariant).toHaveBeenCalledWith(
      'a',
      'Hello Dana from 2026-03-18',
      expect.objectContaining({ title: 'Templated Prompt' }),
    );
    expect(setTab).toHaveBeenCalledWith('abtest');
    expect(bumpUse).toHaveBeenCalledWith(entry.id);
    expect(notify).toHaveBeenCalledWith('Loaded Templated Prompt into Variant A');
    expect(result.current.editingId).toBe(null);
    expect(result.current.pendingTemplate).toBe(null);
  });

  describe('template values stay literal', () => {
    // Every sequence String.prototype.replace treats as special in a replacement string.
    const DOLLARS = "cost $$5 | match $& | before $` | after $' | group $1 | named $<x>";

    it('keeps dollar sequences in a typed variable value exactly as entered', async () => {
      const entry = Object.freeze(makeEntry({ enhanced: 'Start [{{name}}] end' }));
      const { result } = renderPersistenceFlow({ entry });

      await act(async () => {
        await result.current.loadEntry(entry);
      });
      act(() => {
        result.current.setVarVals({ name: DOLLARS });
        result.current.applyTemplate();
      });

      expect(result.current.enhanced).toBe(`Start [${DOLLARS}] end`);
    });

    it('does not fill placeholders that arrive inside another value', async () => {
      const entry = Object.freeze(makeEntry({ enhanced: 'A={{name}}; B={{date}}' }));
      const { result } = renderPersistenceFlow({ entry });

      await act(async () => {
        await result.current.loadEntry(entry);
      });
      act(() => {
        result.current.setVarVals({ name: 'see {{date}}', date: '2026-03-19' });
        result.current.applyTemplate();
      });

      expect(result.current.enhanced).toBe('A=see {{date}}; B=2026-03-19');
    });

    it('keeps a pasted {{clipboard}} value exactly as copied', async () => {
      const clipboardText = 'sed -e "s/x/$&/" && echo "$$" "$1" | cost $$5';
      const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { readText: vi.fn().mockResolvedValue(clipboardText) },
      });
      try {
        const entry = Object.freeze(makeEntry({ enhanced: 'Explain: {{clipboard}}' }));
        const { result } = renderPersistenceFlow({ entry });

        await act(async () => {
          await result.current.loadEntry(entry);
        });

        expect(result.current.showVarForm).toBe(false);
        expect(result.current.enhanced).toBe(`Explain: ${clipboardText}`);
      } finally {
        if (original) Object.defineProperty(navigator, 'clipboard', original);
        else delete navigator.clipboard;
      }
    });
  });

  it('keeps a shared link that route sync rewrote before the queued hashchange ran', async () => {
    const { result } = renderPersistenceFlow({ raw: 'Live draft' });
    const shareHash = '#share=' + encodeShare({ original: 'Late hashchange share', title: 'Late share' });
    // Browsers fire popstate synchronously when the hash changes, then queue
    // hashchange. Route sync can replace the fragment with #/ in between.
    await act(async () => {
      window.location.hash = shareHash;
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.history.replaceState(null, '', '#/');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await waitFor(() => expect(result.current.showSave).toBe(true));
    expect(result.current.raw).toBe('Late hashchange share');
    expect(result.current.sharedHashPendingRef.current).toBe(false);
  });
});
