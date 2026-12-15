import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import usePromptLibrary from '../hooks/usePromptLibrary.js';
import { saveJson, storageKeys } from '../lib/storage.js';
import { CLEAR_MARKER_IDS_KEPT, LIBRARY_DELETED_PREFIX, filterDeletedLibraryRecords, markLibraryCleared, markLibraryDeleted, readLibraryDeletionState } from '../lib/libraryDeletion.js';
import { createSyncEngine, queueKey, stateKey } from '../lib/sync/syncEngine.js';
import { notifyLocalWrite } from '../lib/storage.js';
import { startSettingsJournal } from '../lib/settingsJournal.js';
import {
  LIBRARY_JOURNAL_DB, LIBRARY_JOURNAL_RECORD, LIBRARY_JOURNAL_REMOVED_KEY, LIBRARY_JOURNAL_REVISION_KEY, LIBRARY_JOURNAL_STORE,
  applyLibraryJournalRecord, createLibraryJournal, libraryJournalSupported, mergeLibraryEntries, planLibraryJournalBoot, startLibraryJournal,
} from '../lib/libraryJournal.js';

vi.mock('../lib/legacyLibraryMigration.js', async (importOriginal) => ({
  ...await importOriginal(), shouldAttemptLegacyWebMigration: () => false,
}));

import { createFakeIndexedDb } from './helpers/fakeIndexedDb.js';

let idb;
const stops = [];
const boot = async (options = {}) => {
  const started = await startLibraryJournal({ storage: localStorage, idb, ...options });
  stops.push(started.stop);
  return started;
};
// A Library write queues its journal commit in a microtask; wait for it.
const settled = async (journal) => {
  await Promise.resolve();
  return journal.flush();
};
const journalRecord = () => idb.rows()?.get(LIBRARY_JOURNAL_RECORD);
const localEntries = () => Object.fromEntries(Array.from({ length: localStorage.length }, (_, index) => {
  const key = localStorage.key(index);
  return [key, localStorage.getItem(key)];
}));
const replaceLocal = (entries) => {
  localStorage.clear();
  for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
};
const ids = (key) => JSON.parse(localStorage.getItem(key)).map((row) => row.id);

beforeEach(() => {
  localStorage.clear();
  idb = createFakeIndexedDb();
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete window.__TAURI_INTERNALS__;
});

describe('library journal boot decision', () => {
  const local = (revision, entries = { a: '1' }) => ({ revision, entries });
  it.each([
    ['no journal yet', local(0), null, 'journal'],
    ['journal ahead of localStorage', local(3), { revision: 4, entries: { a: '1' } }, 'restore'],
    ['localStorage ahead of journal', local(5), { revision: 4, entries: { a: '1' } }, 'journal'],
    ['same revision, mirror differs from committed journal', local(4, { a: '2' }), { revision: 4, entries: { a: '1' } }, 'restore'],
    ['same revision and contents', local(4), { revision: 4, entries: { a: '1' } }, 'current'],
  ])('%s', (_, localState, record, action) => {
    expect(planLibraryJournalBoot(localState, record)).toBe(action);
  });
});

describe('desktop library journal', () => {
  const saveArgs = { title: 'Durable fixture', raw: 'Keep this draft', enhanced: 'Keep this draft', tags: [] };
  const desktopLibrary = async () => {
    window.__TAURI_INTERNALS__ = {};
    vi.stubGlobal('indexedDB', idb);
    localStorage.setItem(storageKeys.library, '[]');
    const started = await boot();
    await settled(started.journal);
    const notify = vi.fn();
    const hook = renderHook(() => usePromptLibrary(notify));
    return { ...started, hook, notify };
  };

  it('restores acknowledged rows when the mirror loses data but keeps the committed revision', async () => {
    localStorage.setItem(storageKeys.library, '[]');
    const first = await boot(); await settled(first.journal);
    saveJson(storageKeys.library, [{ id: 'acknowledged-import', title: 'Retain imported identity' }]);
    await settled(first.journal);
    const revision = localStorage.getItem(LIBRARY_JOURNAL_REVISION_KEY);
    const record = journalRecord();
    first.stop();
    localStorage.setItem(storageKeys.library, '[]');
    expect(localStorage.getItem(LIBRARY_JOURNAL_REVISION_KEY)).toBe(revision);
    const restarted = await boot(); await settled(restarted.journal);
    expect(ids(storageKeys.library)).toEqual(['acknowledged-import']);
    expect(restarted.outcome.action).toBe('restore');
    expect(journalRecord()).toEqual(record);
  });

  it('withholds success until strict commit and coalesces duplicate clicks', async () => {
    const { hook, notify } = await desktopLibrary();
    idb.state.holdCommits = true;
    let pending;
    await act(async () => {
      pending = hook.result.current.doSave(saveArgs);
      expect(hook.result.current.doSave(saveArgs)).toBe(pending);
      for (let i = 0; i < 20; i++) await Promise.resolve();
    });
    expect(hook.result.current.saving).toBe(true);
    expect(notify).not.toHaveBeenCalledWith(expect.stringMatching(/^Saved/));
    expect(JSON.parse(journalRecord().entries[storageKeys.library])).toEqual([]);
    idb.state.holdCommits = false;
    await act(async () => {
      for (const tx of idb.transactions) tx.release?.();
      expect((await pending).id).toBeTruthy();
    });
    expect(hook.result.current.saving).toBe(false);
    expect(notify).toHaveBeenCalledWith('Saved Durable fixture as version 1.');
    expect(JSON.parse(journalRecord().entries[storageKeys.library])).toHaveLength(1);
  });

  it.each([
    [false, false],
    [true, false],
    [false, true],
  ])('retries a failed save with one identity (autosave first %s, autosave on retry %s)', async (firstAuto, retryAuto) => {
    const { hook, notify } = await desktopLibrary();
    idb.state.failCommits = true;
    await act(async () => { expect(await hook.result.current.doSave({ ...saveArgs, autosave: firstAuto })).toBeNull(); });
    const staged = hook.result.current.library[0];
    expect(staged.original).toBe(saveArgs.raw);
    expect(hook.result.current.saveError).toMatch(/Save failed.*Keep this window open/);
    expect(notify).not.toHaveBeenCalledWith(expect.stringMatching(/^Saved/));
    expect(JSON.parse(journalRecord().entries[storageKeys.library])).toEqual([]);
    idb.state.failCommits = false;
    await act(async () => { expect((await hook.result.current.doSave({ ...saveArgs, autosave: retryAuto })).id).toBe(staged.id); });
    expect(hook.result.current.library).toHaveLength(1);
    expect(hook.result.current.library[0].currentVersionId).toBe(staged.currentVersionId);
    expect(hook.result.current.saveError).toBe('');
  });

  it('preserves the last committed state when a pending write is interrupted before acknowledgement', async () => {
    const { hook, notify, stop } = await desktopLibrary();
    const baseline = localEntries();
    idb.state.holdCommits = true;
    let pending;
    await act(async () => {
      pending = hook.result.current.doSave(saveArgs);
      for (let i = 0; i < 20; i++) await Promise.resolve();
    });
    idb.state.holdCommits = false;
    idb.state.failCommits = true;
    await act(async () => {
      for (const tx of idb.transactions) tx.release?.();
      expect(await pending).toBeNull();
    });
    expect(notify).not.toHaveBeenCalledWith(expect.stringMatching(/^Saved/));
    hook.unmount();
    stop();
    replaceLocal(baseline);
    idb.state.failCommits = false;
    const restarted = await boot();
    await settled(restarted.journal);
    expect(ids(storageKeys.library)).toEqual([]);
    expect(JSON.parse(journalRecord().entries[storageKeys.library])).toEqual([]);
  });

  it('retries a failed edited version once and restores acknowledged data after lost local batching', async () => {
    const { hook, journal, stop } = await desktopLibrary();
    let first;
    await act(async () => { first = await hook.result.current.doSave(saveArgs); });
    await settled(journal);
    const beforeEdit = localEntries();
    const edit = { ...saveArgs, editingId: first.id, expectedVersionId: first.versionId, enhanced: 'Durable edited body' };
    idb.state.failCommits = true;
    await act(async () => { expect(await hook.result.current.doSave(edit)).toBeNull(); });
    const failedVersion = hook.result.current.library[0].currentVersionId;
    idb.state.failCommits = false;
    await act(async () => {
      const retried = await hook.result.current.doSave(edit);
      expect(retried.id).toBe(first.id);
      expect(retried.versionId).toBe(failedVersion);
      expect(retried.versionNumber).toBe(2);
    });
    hook.unmount();
    stop();
    replaceLocal(beforeEdit);
    const restarted = await boot();
    expect(restarted.outcome.action).toBe('restore');
    const restored = JSON.parse(localStorage.getItem(storageKeys.library));
    expect(restored).toHaveLength(1);
    expect(restored[0]).toMatchObject({ id: first.id, currentVersionId: failedVersion, enhanced: edit.enhanced });
  });

  it('does not acknowledge a save when desktop journaling never started', async () => {
    window.__TAURI_INTERNALS__ = {};
    const hook = renderHook(() => usePromptLibrary(vi.fn()));
    await act(async () => { expect(await hook.result.current.doSave(saveArgs)).toBeNull(); });
    expect(hook.result.current.saveError).toMatch(/Save failed/);
    expect(hook.result.current.library[0].original).toBe(saveArgs.raw);
  });

  it('is enabled only inside the Tauri shell', () => {
    expect(libraryJournalSupported()).toBe(false);
    window.__TAURI_INTERNALS__ = {};
    vi.stubGlobal('indexedDB', idb);
    expect(libraryJournalSupported()).toBe(true);
  });

  it('journals every Library write in one strict commit per turn and ignores other keys', async () => {
    const { journal, outcome } = await boot();
    expect(outcome).toMatchObject({ action: 'journal', localRevision: 0, journalRevision: null });
    await settled(journal);
    const before = idb.transactions.filter((tx) => tx.mode === 'readwrite').length;

    saveJson(storageKeys.library, [{ id: 'saved' }]);
    saveJson(storageKeys.collections, ['Work']);
    markLibraryDeleted(['gone']);
    saveJson('pl2-provider-settings', { provider: 'ollama' });
    await settled(journal);

    const writes = idb.transactions.filter((tx) => tx.mode === 'readwrite');
    expect(writes).toHaveLength(before + 1);
    expect(writes.every((tx) => tx.options.durability === 'strict')).toBe(true);
    const record = journalRecord();
    expect(Object.keys(record.entries).sort()).toEqual([`${LIBRARY_DELETED_PREFIX}gone`, storageKeys.collections, storageKeys.library].sort());
    expect(localStorage.getItem(LIBRARY_JOURNAL_REVISION_KEY)).toBe(String(record.revision));
  });

  it('restores Library writes that localStorage dropped before the restart', async () => {
    localStorage.setItem(storageKeys.library, JSON.stringify([{ id: 'kept' }]));
    const first = await boot();
    await settled(first.journal);
    const onDisk = localEntries();

    saveJson(storageKeys.library, [{ id: 'kept' }, { id: 'new' }]);
    saveJson(storageKeys.collections, ['Fresh']);
    await settled(first.journal);
    first.stop();
    // The WebView closed before its batched localStorage commit reached disk.
    replaceLocal(onDisk);

    const second = await boot();
    expect(second.outcome).toMatchObject({ action: 'restore', journalRevision: journalRecord().revision });
    expect(ids(storageKeys.library)).toEqual(['kept', 'new']);
    expect(JSON.parse(localStorage.getItem(storageKeys.collections))).toEqual(['Fresh']);
    expect(localStorage.getItem(LIBRARY_JOURNAL_REVISION_KEY)).toBe(String(journalRecord().revision));
  });

  it('keeps localStorage writes the journal failed to commit', async () => {
    const first = await boot();
    await settled(first.journal);
    idb.state.failCommits = true;
    saveJson(storageKeys.library, [{ id: 'local-only' }]);
    await expect(settled(first.journal)).rejects.toThrow('Synthetic commit failure');
    expect(journalRecord().entries[storageKeys.library]).toBeUndefined();
    first.stop();

    idb.state.failCommits = false;
    const second = await boot();
    expect(second.outcome.action).toBe('journal');
    await settled(second.journal);
    expect(ids(storageKeys.library)).toEqual(['local-only']);
    expect(JSON.parse(journalRecord().entries[storageKeys.library])).toEqual([{ id: 'local-only' }]);
  });

  it('never drops a deletion marker when restoring', () => {
    localStorage.setItem(`${LIBRARY_DELETED_PREFIX}removed`, '1');
    localStorage.setItem(storageKeys.trash, '[{"id":"stale"}]');
    applyLibraryJournalRecord(localStorage, { revision: 4, entries: { [storageKeys.library]: '[]' } });
    expect(localStorage.getItem(`${LIBRARY_DELETED_PREFIX}removed`)).toBe('1');
    expect(localStorage.getItem(storageKeys.trash)).toBeNull();
    expect(localStorage.getItem(storageKeys.library)).toBe('[]');
    expect(localStorage.getItem(LIBRARY_JOURNAL_REVISION_KEY)).toBe('4');
  });

  it('moves past a journal that is ahead of localStorage instead of skipping the write', async () => {
    const first = await boot();
    await settled(first.journal);
    first.stop();
    journalRecord().revision = 9;
    localStorage.setItem(storageKeys.library, '[{"id":"latest"}]');

    const journal = createLibraryJournal({ storage: localStorage, idb });
    await expect(journal.commit()).resolves.toBe(10);
    expect(journalRecord()).toMatchObject({ revision: 10, entries: { [storageKeys.library]: '[{"id":"latest"}]' } });
    expect(localStorage.getItem(LIBRARY_JOURNAL_REVISION_KEY)).toBe('10');
  });

  it('starts without the journal when it does not answer', async () => {
    idb.state.hangOpen = true;
    localStorage.setItem(storageKeys.library, '[{"id":"local"}]');
    const { outcome } = await boot({ timeoutMs: 20 });
    expect(outcome.action).toBe('unavailable');
    expect(ids(storageKeys.library)).toEqual(['local']);
  });

  it('retries a slow boot read before starting without the journal', async () => {
    localStorage.setItem(storageKeys.library, '[{"id":"local"}]');
    const first = await boot();
    await settled(first.journal);
    first.stop();
    idb.state.openDelayMs = 50;
    const { outcome } = await boot({ timeoutMs: 20 });
    expect(outcome.action).not.toBe('unavailable');
    expect(outcome.attempts).toBe(3);
    expect(ids(storageKeys.library)).toEqual(['local']);
  });

  it('gives up after the bounded boot retries when the journal never answers', async () => {
    idb.state.hangOpen = true;
    const started = Date.now();
    const { outcome } = await boot({ timeoutMs: 20 });
    expect(outcome).toMatchObject({ action: 'unavailable', attempts: 3, error: 'Library journal did not answer in time.' });
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('journals saves made through usePromptLibrary', async () => {
    localStorage.setItem(storageKeys.library, '[]');
    const { journal } = await boot();
    await settled(journal);
    vi.useFakeTimers();
    const hook = renderHook(() => usePromptLibrary(vi.fn()));
    act(() => hook.result.current.setLibrary([{ id: 'from-ui', title: 'From UI', original: 'Body', enhanced: 'Body' }]));
    act(() => vi.advanceTimersByTime(150));
    vi.useRealTimers();
    await settled(journal);
    expect(JSON.parse(journalRecord().entries[storageKeys.library]).map((row) => row.id)).toEqual(['from-ui']);
  });
});

// Like the settings journal's R-20 fix: a write made before this device has
// read the journal (failed boot read) must not replace the whole record.
describe('library journal writes after a failed boot read', () => {
  const row = (id, updatedAt = '2026-11-01T10:00:00.000Z', title = id) => ({ id, title, updatedAt });
  const STATE = 'pl2-sync-state:user_A';

  it('keeps the journal\'s rows, markers and order and restores them on the next boot', async () => {
    const first = await boot();
    localStorage.setItem(storageKeys.library, JSON.stringify([row('a'), row('b')]));
    localStorage.setItem(storageKeys.collections, JSON.stringify(['Work']));
    localStorage.setItem(`${LIBRARY_DELETED_PREFIX}gone`, '1');
    localStorage.setItem(STATE, '{"shadow":{"prompt:a":{},"prompt:b":{}}}');
    saveJson(storageKeys.library, JSON.parse(localStorage.getItem(storageKeys.library)));
    await settled(first.journal);
    first.stop();

    // Local Storage lost everything; the journal answers only after boot gave up.
    localStorage.clear();
    idb.state.openDelayMs = 80;
    const blind = await boot({ timeoutMs: 10 });
    expect(blind.outcome.action).toBe('unavailable');
    localStorage.setItem(STATE, '{"shadow":{}}');
    saveJson(storageKeys.library, [row('c')]);
    await new Promise(resolve => setTimeout(resolve, 150));
    await settled(blind.journal);

    const entries = journalRecord().entries;
    expect(JSON.parse(entries[storageKeys.library]).map(r => r.id)).toEqual(['c', 'a', 'b']);
    expect(entries[storageKeys.collections]).toBe('["Work"]');
    expect(entries[`${LIBRARY_DELETED_PREFIX}gone`]).toBe('1');
    // This device's sync state describes only [c]; it must not pair with the merge.
    expect(entries[STATE]).toBeUndefined();
    blind.stop();

    idb.state.openDelayMs = 0;
    const next = await boot();
    expect(next.outcome.action).toBe('restore');
    expect(ids(storageKeys.library)).toEqual(['c', 'a', 'b']);
    expect(localStorage.getItem(STATE)).toBeNull();
  });

  it('replaces the record as before once the boot read succeeded', async () => {
    localStorage.setItem(storageKeys.library, JSON.stringify([row('a'), row('b')]));
    const { journal } = await boot();
    await settled(journal);
    saveJson(storageKeys.library, [row('b')]);
    await settled(journal);
    expect(JSON.parse(journalRecord().entries[storageKeys.library]).map(r => r.id)).toEqual(['b']);
  });

  it('#293 Codex P1: prompts saved after the loss stay visible when an older Clear marker comes back', async () => {
    const first = await boot();
    saveJson(storageKeys.library, [row('old')]);
    const generation = markLibraryCleared(localStorage);
    saveJson(storageKeys.library, [{ ...row('kept'), metadata: { libraryGeneration: generation } }]);
    await settled(first.journal);
    first.stop();

    localStorage.clear();
    idb.state.openDelayMs = 80;
    const blind = await boot({ timeoutMs: 10 });
    expect(blind.outcome.action).toBe('unavailable');
    // No Clear marker locally, so the new prompt is saved under generation '0'
    // (after the Clear, as a real save is).
    await new Promise(resolve => setTimeout(resolve, 5));
    const later = new Date().toISOString();
    saveJson(storageKeys.library, [row('new', later)]);
    saveJson(storageKeys.trash, [row('binned', later)]);
    await new Promise(resolve => setTimeout(resolve, 150));
    await settled(blind.journal);
    blind.stop();

    idb.state.openDelayMs = 0;
    expect((await boot()).outcome.action).toBe('restore');
    const visible = (key) => filterDeletedLibraryRecords(JSON.parse(localStorage.getItem(key) || '[]'), readLibraryDeletionState(localStorage)).map(r => r.id);
    expect(visible(storageKeys.library)).toEqual(['new', 'kept']);
    expect(visible(storageKeys.trash)).toEqual(['binned']);
    expect(JSON.parse(localStorage.getItem(storageKeys.library)).some(r => r.id === 'old')).toBe(false);
  });

  describe('mergeLibraryEntries', () => {
    const lib = storageKeys.library;
    const trash = storageKeys.trash;
    it('keeps this device\'s copy unless the journal\'s is strictly newer', () => {
      const merged = mergeLibraryEntries(
        { [lib]: JSON.stringify([row('a', '2026-11-01T12:00:00.000Z', 'journal'), row('b', '2026-11-01T09:00:00.000Z', 'journal')]) },
        { [lib]: JSON.stringify([row('b', '2026-11-01T10:00:00.000Z', 'mine'), row('a', '2026-11-01T11:00:00.000Z', 'mine')]) },
      );
      expect(JSON.parse(merged[lib]).map(r => `${r.id}:${r.title}`)).toEqual(['b:mine', 'a:journal']);
    });
    it('leaves a prompt where this device moved it between Library and trash', () => {
      const merged = mergeLibraryEntries(
        { [lib]: JSON.stringify([row('a'), row('x')]), [trash]: JSON.stringify([row('b')]) },
        { [lib]: JSON.stringify([row('b')]), [trash]: JSON.stringify([row('a')]) },
      );
      expect(JSON.parse(merged[lib]).map(r => r.id)).toEqual(['b', 'x']);
      expect(JSON.parse(merged[trash]).map(r => r.id)).toEqual(['a']);
    });
    it('keeps the sync state when the journal adds nothing', () => {
      const fresh = { [lib]: JSON.stringify([row('a')]), 'pl2-sync-state:u': '{}', 'pl2-sync-queue:u': '[]' };
      expect(mergeLibraryEntries({ [lib]: JSON.stringify([row('a')]), 'pl2-sync-state:u': '{"old":1}' }, fresh)).toEqual(fresh);
    });
    it('never takes the journal\'s sync state', () => {
      const merged = mergeLibraryEntries({ 'pl2-sync-state:u': '{"old":1}', [lib]: '[]' }, { [lib]: '[]' });
      expect(merged).toEqual({ [lib]: '[]' });
    });
  });
});

// R-28 / R-29: the engine tells the Library journal about its state and
// outbox itself, once per sync.
describe('sync state reaches the Library journal from the engine', () => {
  const emptyServer = () => ({
    pull: async () => [], push: async (device, items) => items.map(item => ({ kind: item.kind, item_id: item.item_id, status: 'applied', version: 1 })),
    manifest: async () => [], fetchItems: async () => [],
  });
  const engine = (transport, now = () => Date.now()) => createSyncEngine({ storage: localStorage, transport, userId: 'u1', deviceId: 'd1', notifyWrite: notifyLocalWrite, now });

  it('R-29: with only the Library journal running, a sync commits its state and outbox', async () => {
    localStorage.setItem(storageKeys.library, '[]');
    const { journal } = await boot();
    await settled(journal);
    await engine(emptyServer()).syncOnce();
    await settled(journal);
    // A later sync that only changes the state (the manifest check is due).
    const firstState = localStorage.getItem(stateKey('u1'));
    await engine(emptyServer(), () => Date.now() + 7 * 24 * 3600 * 1000).syncOnce();
    await settled(journal);
    expect(localStorage.getItem(stateKey('u1'))).not.toBe(firstState);
    const entries = journalRecord().entries;
    expect(entries[stateKey('u1')]).toBe(localStorage.getItem(stateKey('u1')));
    expect(JSON.parse(entries[stateKey('u1')]).initialized).toBe(true);
    expect(Object.hasOwn(entries, queueKey('u1'))).toBe(localStorage.getItem(queueKey('u1')) !== null);
  });

  it('R-28: one Library commit per sync however often the state is saved', async () => {
    localStorage.setItem(storageKeys.library, '[]');
    const { journal } = await boot();
    // The desktop also runs the settings journal, which watches every Storage write.
    const settings = await startSettingsJournal({ storage: localStorage, idb });
    stops.push(settings.stop);
    await settled(journal);
    const clock = () => Date.now();
    await engine(emptyServer(), clock).syncOnce(); // first run
    await settled(journal);
    // A slow transport spreads the saves of one sync over several turns.
    const slow = { ...emptyServer(), pull: async () => { await new Promise(r => setTimeout(r, 5)); return []; } };
    let saves = 0;
    const realSet = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) { if (key === stateKey('u1')) saves += 1; return realSet.call(this, key, value); };
    const before = journalRecord().revision;
    try {
      await engine(slow, clock).syncOnce();
      await settled(journal);
    } finally { Storage.prototype.setItem = realSet; }
    expect(saves).toBeGreaterThan(1);
    expect(journalRecord().revision - before).toBe(1);
  });
});

describe('sync-key saves held during a sync', () => {
  const STATE = stateKey('u1');
  const bootBoth = async () => {
    const library = await boot();
    const settings = await startSettingsJournal({ storage: localStorage, idb });
    stops.push(settings.stop);
    return library;
  };
  const stopAll = () => { for (const stop of stops.splice(0)) stop(); };

  it('a raw sync-state write outside a sync is saved to the Library record', async () => {
    localStorage.setItem(storageKeys.library, '[]');
    const { journal } = await bootBoth();
    await settled(journal);
    localStorage.setItem(STATE, '{"initialized":true,"cursor":42}');
    localStorage.setItem(queueKey('u1'), '{}');
    await settled(journal);
    expect(journalRecord().entries[STATE]).toBe('{"initialized":true,"cursor":42}');
    expect(journalRecord().entries[queueKey('u1')]).toBe('{}');
    // And it survives a reload with Local Storage intact.
    stopAll();
    expect((await bootBoth()).outcome.action).toBe('current');
    expect(localStorage.getItem(STATE)).toBe('{"initialized":true,"cursor":42}');
  });

  // The app dies while a push is in flight. Whatever Local Storage kept, the
  // next boot pairs the Library with the sync state of the same commit, and the
  // next sync pushes only the genuinely new local prompt: no stray push, no delete.
  it.each([
    ['Local Storage kept the writes after the last commit', 'kept'],
    ['Local Storage lost everything', 'lost'],
  ])('a crash mid-sync leaves the last good state: %s', async (_, mode) => {
    const entry = (id) => ({ id, title: id, original: id, enhanced: id, tags: [], createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z' });
    const rows = new Map(); let seq = 0; const pushes = []; let hangPush = null;
    const put = (item_id, payload, deleted = false) => {
      const version = (rows.get(item_id)?.version || 0) + 1;
      rows.set(item_id, { kind: 'prompt', item_id, payload, deleted, version, lamport: 1, change_seq: ++seq });
      return version;
    };
    const transport = {
      pull: async (cursor, limit) => [...rows.values()].filter(r => r.change_seq > cursor).sort((a, b) => a.change_seq - b.change_seq).slice(0, limit),
      push: async (device, items) => {
        if (hangPush) await hangPush.promise;
        return items.map((item) => {
          pushes.push(item);
          if (item.kind !== 'prompt') return { kind: item.kind, item_id: item.item_id, status: 'applied', version: 1 };
          const current = rows.get(item.item_id);
          if ((current?.version || 0) !== Number(item.base_version)) return { kind: item.kind, item_id: item.item_id, status: 'conflict_lost', version: current.version };
          return { kind: item.kind, item_id: item.item_id, status: 'applied', version: put(item.item_id, item.payload, item.deleted) };
        });
      },
      manifest: async () => [...rows.values()].map(({ kind, item_id, version }) => ({ kind, item_id, version })),
      fetchItems: async (keys) => keys.map(({ item_id }) => rows.get(item_id)).filter(Boolean),
    };
    const engine = () => createSyncEngine({ storage: localStorage, transport, userId: 'u1', deviceId: 'd1', notifyWrite: notifyLocalWrite });

    put('a', { state: 'active', entry: entry('a') });
    localStorage.setItem(storageKeys.library, '[]');
    let library = await bootBoth();
    await engine().syncOnce();
    await settled(library.journal);

    // Another device adds b; this device saves c; the push never returns.
    put('b', { state: 'active', entry: entry('b') });
    saveJson(storageKeys.library, [...JSON.parse(localStorage.getItem(storageKeys.library)), entry('c')]);
    await settled(library.journal);
    let release;
    hangPush = { promise: new Promise((resolve, reject) => { release = reject; }) };
    const inFlight = engine().syncOnce();
    for (let i = 0; i < 20 && !rows.size; i += 1) await Promise.resolve();
    await new Promise(resolve => setTimeout(resolve, 20));
    await library.journal.flush().catch(() => {});

    // Crash: the journals stop; what Local Storage held at that moment is all that is left.
    const atCrash = localEntries();
    stopAll();
    release(new Error('app closed'));
    await inFlight;
    replaceLocal(mode === 'kept' ? atCrash : {});
    hangPush = null;

    library = await bootBoth();
    const ids = JSON.parse(localStorage.getItem(storageKeys.library)).map(r => r.id).sort();
    const shadow = Object.keys(JSON.parse(localStorage.getItem(STATE)).shadow).filter(k => k.startsWith('prompt:')).sort();
    // The Library and the shadow come from one commit.
    expect(ids).toEqual(['a', 'b', 'c']);
    expect(shadow).toEqual(['prompt:a', 'prompt:b']);

    pushes.length = 0;
    await engine().syncOnce();
    const prompts = pushes.filter(item => item.kind === 'prompt');
    expect(prompts.map(item => item.item_id)).toEqual(['c']);
    expect(prompts.some(item => item.deleted)).toBe(false);
    expect([...rows.values()].filter(r => !r.deleted).map(r => r.item_id).sort()).toEqual(['a', 'b', 'c']);
  });
});

// Fire Watch re-review 8 probes C1, T1, D2 (failed-boot merge) as tests.
describe('re-review 8: failed-boot merge', () => {
  const row = (id, updatedAt = '2026-11-01T10:00:00.000Z', extra = {}) => ({ id, title: id, updatedAt, ...extra });
  const stopAll = () => { for (const stop of stops.splice(0)) stop(); };
  const snap = () => localEntries();
  const visible = (key) => filterDeletedLibraryRecords(JSON.parse(localStorage.getItem(key) || '[]'), readLibraryDeletionState(localStorage)).map(r => r.id);
  const failBoot = async () => { idb.state.openDelayMs = 80; const started = await boot({ timeoutMs: 10 }); idb.state.openDelayMs = 0; return started; };
  const finish = async (started) => { await new Promise(r => setTimeout(r, 150)); await settled(started.journal); stopAll(); };

  it('R-30 (C1): a rollback across a Clear does not undo the Clear', async () => {
    let j = await boot();
    saveJson(storageKeys.library, [row('old1'), row('old2')]);
    await settled(j.journal);
    const preClear = snap();
    await new Promise(r => setTimeout(r, 5));
    const generation = markLibraryCleared(localStorage);
    const marker = JSON.parse(localStorage.getItem(`pl2-library-clear:${generation}`));
    expect(Number.isFinite(new Date(marker.at).getTime())).toBe(true);
    saveJson(storageKeys.library, [row('kept', new Date().toISOString(), { metadata: { libraryGeneration: generation } })]);
    await settled(j.journal); stopAll();
    replaceLocal(preClear); // WebView2 lost the tail: the Clear and later writes
    j = await failBoot();
    await new Promise(r => setTimeout(r, 5));
    saveJson(storageKeys.library, [...JSON.parse(localStorage.getItem(storageKeys.library)), row('new', new Date().toISOString())]);
    await finish(j);
    expect((await boot()).outcome.action).toBe('restore');
    expect(visible(storageKeys.library).sort()).toEqual(['kept', 'new']);
  });

  it('R-30: with a Clear marker from before this fix ("1"), the journal\'s last commit is the bound', () => {
    const generation = '0000000000000002:abc';
    const merged = mergeLibraryEntries(
      { [`pl2-library-clear:${generation}`]: '1', [storageKeys.library]: '[]' },
      { [storageKeys.library]: JSON.stringify([row('old', '2026-11-01T09:00:00.000Z'), row('new', '2026-11-01T12:00:00.000Z')]) },
      { savedAt: '2026-11-01T11:00:00.000Z' },
    );
    const rows = JSON.parse(merged[storageKeys.library]);
    expect(rows.find(r => r.id === 'new').metadata.libraryGeneration).toBe(generation);
    expect(rows.find(r => r.id === 'old').metadata?.libraryGeneration).toBeUndefined();
  });

  it('#294 Codex P2: with an old "1" Clear marker, a prompt saved after a failed boot survives a second save', async () => {
    // A journal written before Clear markers carried their time.
    let j = await boot();
    saveJson(storageKeys.library, [row('old')]);
    await settled(j.journal);
    const preClear = localEntries();
    const generation = '0000000000000001:abc-0123';
    localStorage.setItem(`pl2-library-clear:${generation}`, '1');
    notifyLocalWrite(`pl2-library-clear:${generation}`);
    saveJson(storageKeys.library, [row('kept', new Date().toISOString(), { metadata: { libraryGeneration: generation } })]);
    await settled(j.journal); stopAll();
    await new Promise(r => setTimeout(r, 5));

    replaceLocal(preClear); // the rollback lost the Clear
    j = await failBoot();
    saveJson(storageKeys.library, [...JSON.parse(localStorage.getItem(storageKeys.library)), row('new', new Date().toISOString())]);
    await new Promise(r => setTimeout(r, 150));
    await settled(j.journal);
    // A second, unrelated save in the same session commits again (savedAt moves on).
    await new Promise(r => setTimeout(r, 5));
    saveJson(storageKeys.collections, ['Work']);
    await settled(j.journal);
    stopAll();

    expect((await boot()).outcome.action).toBe('restore');
    expect(visible(storageKeys.library).sort()).toEqual(['kept', 'new']);
  });

  it('R-31 (T1): a rolled-back trash move is not undone, and the prompt is in one place', async () => {
    let j = await boot();
    saveJson(storageKeys.library, [row('a'), row('x')]);
    await settled(j.journal);
    const pre = snap();
    saveJson(storageKeys.library, [row('a')]);
    saveJson(storageKeys.trash, [row('x', '2026-11-01T11:00:00.000Z', { deletedAt: '2026-11-01T11:00:00.000Z' })]);
    await settled(j.journal); stopAll();
    replaceLocal(pre); // no trash key, x back in the Library
    j = await failBoot();
    saveJson(storageKeys.library, [...JSON.parse(localStorage.getItem(storageKeys.library)), row('n')]);
    await finish(j);
    await boot();
    expect(visible(storageKeys.library).sort()).toEqual(['a', 'n']);
    expect(visible(storageKeys.trash)).toEqual(['x']);
  });

  it('R-31: the newer move wins whichever side made it', () => {
    const lib = storageKeys.library; const trash = storageKeys.trash;
    // The journal trashed x at 11:00; this device has an older trash key without x.
    let merged = mergeLibraryEntries(
      { [lib]: '[]', [trash]: JSON.stringify([row('x', '2026-11-01T11:00:00.000Z', { deletedAt: '2026-11-01T11:00:00.000Z' })]) },
      { [lib]: JSON.stringify([row('x')]), [trash]: '[]' },
    );
    expect(JSON.parse(merged[lib])).toEqual([]);
    expect(JSON.parse(merged[trash]).map(r => r.id)).toEqual(['x']);
    // This device restored x at 12:00, after the journal's 11:00 trash move.
    merged = mergeLibraryEntries(
      { [lib]: '[]', [trash]: JSON.stringify([row('x', '2026-11-01T11:00:00.000Z', { deletedAt: '2026-11-01T11:00:00.000Z' })]) },
      { [lib]: JSON.stringify([row('x', '2026-11-01T12:00:00.000Z')]), [trash]: '[]' },
    );
    expect(JSON.parse(merged[lib]).map(r => r.id)).toEqual(['x']);
    expect(JSON.parse(merged[trash])).toEqual([]);
  });

  it('R-32 (D2): a collection deleted after a failed boot stays deleted', async () => {
    let j = await boot();
    saveJson(storageKeys.library, [row('a')]);
    saveJson(storageKeys.collections, ['Work', 'Old']);
    saveJson(storageKeys.folders, [{ id: 'f1', name: 'Keep' }, { id: 'f2', name: 'Gone' }]);
    await settled(j.journal); stopAll();
    j = await failBoot();
    saveJson(storageKeys.collections, ['Work']);
    saveJson(storageKeys.folders, [{ id: 'f1', name: 'Keep' }]);
    await finish(j);
    await boot();
    expect(JSON.parse(localStorage.getItem(storageKeys.collections))).toEqual(['Work']);
    expect(JSON.parse(localStorage.getItem(storageKeys.folders)).map(f => f.id)).toEqual(['f1']);
  });

  it('R-32: collections only the journal has still come back after a total loss', async () => {
    let j = await boot();
    saveJson(storageKeys.collections, ['Work', 'Old']);
    await settled(j.journal); stopAll();
    localStorage.clear();
    j = await failBoot();
    saveJson(storageKeys.collections, ['New']);
    await finish(j);
    await boot();
    expect(JSON.parse(localStorage.getItem(storageKeys.collections))).toEqual(['New', 'Work', 'Old']);
  });
});

// Fire Watch re-review 9 probes C2, C3 (R-34) and D3 (R-35) as tests.
describe('re-review 9: failed-boot merge without clock trust', () => {
  // Marker ids are written on desktop only (R-38).
  beforeEach(() => { window.__TAURI_INTERNALS__ = {}; vi.stubGlobal('indexedDB', idb); });
  const row = (id, updatedAt = '2026-11-01T10:00:00.000Z', extra = {}) => ({ id, title: id, updatedAt, ...extra });
  const stopAll = () => { for (const stop of stops.splice(0)) stop(); };
  const visible = (key) => filterDeletedLibraryRecords(JSON.parse(localStorage.getItem(key) || '[]'), readLibraryDeletionState(localStorage)).map(r => r.id);
  const failBoot = async () => { idb.state.openDelayMs = 80; const started = await boot({ timeoutMs: 10 }); idb.state.openDelayMs = 0; return started; };
  const finish = async (started) => { await new Promise(r => setTimeout(r, 150)); await settled(started.journal); stopAll(); };
  const hour = 60 * 60 * 1000;
  // Clear with `before` in the Library, save `kept` after it, then lose the
  // tail (WebView2), boot blind, and save `later` with the given clock.
  const rollbackAcrossClear = async (before, later) => {
    let j = await boot();
    saveJson(storageKeys.library, before);
    await settled(j.journal);
    const preClear = localEntries();
    const generation = markLibraryCleared(localStorage);
    saveJson(storageKeys.library, [row('kept', new Date().toISOString(), { metadata: { libraryGeneration: generation } })]);
    await settled(j.journal); stopAll();
    replaceLocal(preClear);
    j = await failBoot();
    saveJson(storageKeys.library, [...JSON.parse(localStorage.getItem(storageKeys.library)), later]);
    await finish(j);
    expect((await boot()).outcome.action).toBe('restore');
    return visible(storageKeys.library).sort();
  };

  it('R-34: the Clear marker lists the prompts and trash it cleared', () => {
    saveJson(storageKeys.library, [row('a'), row('b')]);
    saveJson(storageKeys.trash, [row('t')]);
    const generation = markLibraryCleared(localStorage, ['c']);
    const marker = JSON.parse(localStorage.getItem(`pl2-library-clear:${generation}`));
    expect(marker.ids.sort()).toEqual(['a', 'b', 'c', 't']);
  });

  it('R-34 (C2): a cleared prompt with a clock ahead of the Clear stays cleared', async () => {
    const ahead = new Date(Date.now() + hour).toISOString(); // pulled from a device whose clock runs fast
    expect(await rollbackAcrossClear([row('old'), row('skewed', ahead)], row('new', new Date().toISOString())))
      .toEqual(['kept', 'new']);
  });

  it('R-34 (C3): a prompt saved after the loss with a clock behind the Clear is visible', async () => {
    const behind = new Date(Date.now() - hour).toISOString(); // saved on a device whose clock runs slow
    expect(await rollbackAcrossClear([row('old')], row('slow', behind))).toEqual(['kept', 'slow']);
  });

  it('#303 Codex P2: a rollback across two Clears keeps rows the first Clear removed hidden', async () => {
    let j = await boot();
    saveJson(storageKeys.library, [row('first')]);
    await settled(j.journal);
    const preClear = localEntries();
    const one = markLibraryCleared(localStorage);
    saveJson(storageKeys.library, [row('second', new Date().toISOString(), { metadata: { libraryGeneration: one } })]);
    await settled(j.journal);
    const two = markLibraryCleared(localStorage);
    saveJson(storageKeys.library, [row('kept', new Date().toISOString(), { metadata: { libraryGeneration: two } })]);
    await settled(j.journal); stopAll();
    replaceLocal(preClear); // the rollback lost both Clears
    j = await failBoot();
    saveJson(storageKeys.library, [...JSON.parse(localStorage.getItem(storageKeys.library)), row('new', new Date().toISOString())]);
    await finish(j);
    expect((await boot()).outcome.action).toBe('restore');
    expect(visible(storageKeys.library).sort()).toEqual(['kept', 'new']);
  });

  it('R-35 (D3): a collection removed in a session whose commit failed stays removed after the next blind session', async () => {
    let j = await boot();
    saveJson(storageKeys.library, [row('a')]);
    saveJson(storageKeys.collections, ['Work', 'Old']);
    await settled(j.journal); stopAll();
    // Session 2: blind boot, "Old" removed, the journal commit fails.
    j = await failBoot();
    idb.state.failCommits = true;
    saveJson(storageKeys.collections, ['Work']);
    await new Promise(r => setTimeout(r, 150));
    await settled(j.journal).catch(() => {});
    stopAll();
    idb.state.failCommits = false;
    expect(JSON.parse(journalRecord().entries[storageKeys.collections])).toEqual(['Work', 'Old']);
    // Session 3: blind again; this commit lands.
    j = await failBoot();
    saveJson(storageKeys.library, [row('a'), row('b')]);
    await finish(j);
    expect(JSON.parse(journalRecord().entries[storageKeys.collections])).toEqual(['Work']);
    expect(localStorage.getItem(LIBRARY_JOURNAL_REMOVED_KEY)).toBeNull();
    await boot();
    expect(JSON.parse(localStorage.getItem(storageKeys.collections))).toEqual(['Work']);
  });
});

// Fire Watch re-review 10, R-38: Clear-marker id lists are bounded.
describe('re-review 10: Clear marker ids (R-38)', () => {
  const stopAll = () => { for (const stop of stops.splice(0)) stop(); };
  const failBoot = async () => { idb.state.openDelayMs = 80; const started = await boot({ timeoutMs: 10 }); idb.state.openDelayMs = 0; return started; };
  const desktop = () => { window.__TAURI_INTERNALS__ = {}; vi.stubGlobal('indexedDB', idb); };
  const markers = (entries) => Object.keys(entries).filter(key => key.startsWith('pl2-library-clear:')).sort().reverse()
    .map(key => [key, entries[key]]);
  // Each Clear removes `size` fresh prompts.
  const clearTimes = (count, size) => {
    for (let n = 0; n < count; n += 1) {
      saveJson(storageKeys.library, Array.from({ length: size }, (_, i) => ({ id: `p${n}-${String(i).padStart(4, '0')}-${'x'.repeat(24)}`, title: 't' })));
      markLibraryCleared(localStorage);
    }
  };

  it('the web app and the extension write the Clear time only; desktop adds the ids', () => {
    saveJson(storageKeys.library, [{ id: 'a' }]);
    const web = markLibraryCleared(localStorage, ['b']);
    expect(JSON.parse(localStorage.getItem(`pl2-library-clear:${web}`))).toEqual({ at: expect.any(String) });
    desktop();
    saveJson(storageKeys.library, [{ id: 'a' }]);
    const shell = markLibraryCleared(localStorage, ['b']);
    expect(JSON.parse(localStorage.getItem(`pl2-library-clear:${shell}`)).ids.sort()).toEqual(['a', 'b']);
  });

  it(`after a reconciled boot only the newest ${CLEAR_MARKER_IDS_KEPT} markers keep ids; a failed boot prunes nothing`, async () => {
    desktop();
    let j = await boot();
    clearTimes(5, 2);
    await settled(j.journal); stopAll();
    j = await failBoot();
    expect(markers(localEntries()).filter(([, v]) => JSON.parse(v).ids)).toHaveLength(5);
    stopAll();
    j = await boot();
    await settled(j.journal);
    const local = markers(localEntries());
    expect(local).toHaveLength(5);
    expect(local.map(([, v]) => Object.keys(JSON.parse(v)).sort().join())).toEqual(['at,ids', 'at,ids', 'at,ids', 'at', 'at']);
    // The trimmed markers are committed, so a restore cannot bring the lists back.
    expect(markers(journalRecord().entries)).toEqual(local);
  });

  it('repeated Clears of a large desktop Library stay within a fixed size', async () => {
    desktop();
    const j = await boot();
    const size = 1000;
    clearTimes(10, size);
    await settled(j.journal); stopAll();
    const one = JSON.stringify({ at: new Date().toISOString(), ids: Array.from({ length: size }, (_, i) => `p0-${String(i).padStart(4, '0')}-${'x'.repeat(24)}`) }).length;
    await settled((await boot()).journal);
    const bytes = (entries) => markers(entries).reduce((total, [key, value]) => total + key.length + value.length, 0);
    const bound = CLEAR_MARKER_IDS_KEPT * (one + 128) + 10 * 128;
    expect(bytes(localEntries())).toBeLessThanOrEqual(bound);
    expect(bytes(journalRecord().entries)).toBeLessThanOrEqual(bound);
  });
});

// R-33: the probe's H cases. The app dies after a push was applied on the
// account, while the follow-up pull is in flight.
describe('R-33: crash after a successful push', () => {
  const entry = (id) => ({ id, title: id, original: id, enhanced: id, tags: [], createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z' });
  const stopAll = () => { for (const stop of stops.splice(0)) stop(); };
  const visible = (key) => filterDeletedLibraryRecords(JSON.parse(localStorage.getItem(key) || '[]'), readLibraryDeletionState(localStorage)).map(r => r.id);
  function server() {
    const rows = new Map(); let seq = 0; const pushes = []; const ctl = { hangPullAfterPush: null, pushedOnce: false };
    const put = (id, payload, deleted = false) => { const v = (rows.get(id)?.version || 0) + 1; rows.set(id, { kind: 'prompt', item_id: id, payload, deleted, version: v, lamport: 1, change_seq: ++seq }); return v; };
    const transport = {
      pull: async (cursor, limit) => {
        if (ctl.pushedOnce && ctl.hangPullAfterPush) await ctl.hangPullAfterPush.promise;
        return [...rows.values()].filter(r => r.change_seq > cursor).sort((a, b) => a.change_seq - b.change_seq).slice(0, limit);
      },
      push: async (device, items) => {
        const out = items.map((item) => {
          pushes.push(item);
          if (item.kind !== 'prompt') return { kind: item.kind, item_id: item.item_id, status: 'applied', version: 1 };
          const current = rows.get(item.item_id);
          if ((current?.version || 0) !== Number(item.base_version)) return { kind: item.kind, item_id: item.item_id, status: 'conflict_lost', version: current.version };
          return { kind: item.kind, item_id: item.item_id, status: 'applied', version: put(item.item_id, item.payload, item.deleted) };
        });
        ctl.pushedOnce = true;
        return out;
      },
      manifest: async () => [...rows.values()].map(({ kind, item_id, version }) => ({ kind, item_id, version })),
      fetchItems: async (keys) => keys.map(({ item_id }) => rows.get(item_id)).filter(Boolean),
    };
    return { rows, put, pushes, transport, ctl };
  }
  const bootBoth = async () => {
    const library = await boot();
    const settings = await startSettingsJournal({ storage: localStorage, idb });
    stops.push(settings.stop);
    return library;
  };

  for (const mode of ['kept', 'lost']) {
    for (const op of ['edit', 'delete']) {
      it(`H-${mode}-${op}: no re-push and no self-conflict copy`, async () => {
        const srv = server();
        const engine = () => createSyncEngine({ storage: localStorage, transport: srv.transport, userId: 'u1', deviceId: 'd1', notifyWrite: notifyLocalWrite });
        srv.put('a', { state: 'active', entry: entry('a') });
        localStorage.setItem(storageKeys.library, '[]');
        let library = await bootBoth();
        await engine().syncOnce();
        await settled(library.journal);
        srv.ctl.pushedOnce = false;
        if (op === 'edit') saveJson(storageKeys.library, [...JSON.parse(localStorage.getItem(storageKeys.library)), entry('c')]);
        else { saveJson(storageKeys.library, []); markLibraryDeleted(['a']); }
        await settled(library.journal);
        let release;
        srv.ctl.hangPullAfterPush = { promise: new Promise((_, reject) => { release = reject; }) };
        const inFlight = engine().syncOnce();
        for (let i = 0; i < 50 && !srv.ctl.pushedOnce; i += 1) await new Promise(r => setTimeout(r, 2));
        expect(srv.ctl.pushedOnce).toBe(true);
        await new Promise(r => setTimeout(r, 20));
        await settled(library.journal);
        const atCrash = localEntries();
        stopAll();
        release(new Error('app closed'));
        await inFlight;
        replaceLocal(mode === 'kept' ? atCrash : {});
        srv.ctl.hangPullAfterPush = null;

        library = await bootBoth();
        srv.pushes.length = 0;
        const result = await engine().syncOnce();
        expect(srv.pushes.filter(item => item.kind === 'prompt')).toEqual([]);
        expect(result.conflicts).toBe(0);
        const onServer = [...srv.rows.values()].map(r => `${r.item_id}${r.deleted ? '(del)' : ''}v${r.version}`).sort();
        expect(onServer).toEqual(op === 'edit' ? ['av1', 'cv1'] : ['a(del)v2']);
        expect(visible(storageKeys.library).sort()).toEqual(op === 'edit' ? ['a', 'c'] : []);
      });
    }
  }
});
