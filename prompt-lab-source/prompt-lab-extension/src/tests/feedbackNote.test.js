import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { appendToFeedbackNote } from '../lib/feedbackNote.js';
import { FEEDBACK_NOTE_ID, FEEDBACK_NOTE_NAME } from '../lib/feedbackEntries.js';
import { SCRATCH_KEY, SCRATCH_SCHEMA_VERSION_KEY, persistScratchState, readScratchPayload } from '../lib/scratchSchema.js';
import { startScratchJournal } from '../lib/scratchJournal.js';
import { STORAGE_FULL_MESSAGE, resetStorageHealth } from '../lib/storageHealth.js';
import { createFakeIndexedDb } from './helpers/fakeIndexedDb.js';

const note = () => readScratchPayload().pads.find(pad => pad.id === FEEDBACK_NOTE_ID);
const stops = [];
beforeEach(() => { localStorage.clear(); resetStorageHealth(); });
afterEach(() => { stops.splice(0).forEach(stop => stop()); delete window.__TAURI_INTERNALS__; vi.restoreAllMocks(); resetStorageHealth(); });

it('creates the note on first use, keeps the open note selected and leaves other notes alone', async () => {
  localStorage.setItem(SCRATCH_KEY, JSON.stringify({ revision: 4, activePadId: 'mine', pads: [{ id: 'mine', name: 'Mine', content: 'Keep me', updatedAt: 5 }] }));
  localStorage.setItem(SCRATCH_SCHEMA_VERSION_KEY, '4');
  expect(await appendToFeedbackNote('## Bug: one\n')).toEqual({ ok: true, noteName: FEEDBACK_NOTE_NAME });
  const payload = readScratchPayload();
  expect(payload).toMatchObject({ activePadId: 'mine', revision: 5 });
  expect(payload.pads.find(pad => pad.id === 'mine').content).toBe('Keep me');
  expect(note()).toMatchObject({ name: FEEDBACK_NOTE_NAME, content: '## Bug: one\n' });
});

it('keeps an old single note that was never migrated', async () => {
  localStorage.setItem('pl2-pad', 'legacy words');
  expect((await appendToFeedbackNote('## Bug: one\n')).ok).toBe(true);
  expect(readScratchPayload().pads.map(pad => pad.content)).toEqual(['legacy words', '## Bug: one\n']);
});

it('reuses a renamed note', async () => {
  await appendToFeedbackNote('## Bug: one\n');
  const payload = readScratchPayload();
  persistScratchState({ ...payload, pads: payload.pads.map(pad => pad.id === FEEDBACK_NOTE_ID ? { ...pad, name: 'Ideas for Dot' } : pad) }, { lastKnownRevision: payload.revision });
  expect(await appendToFeedbackNote('## Bug: two\n')).toEqual({ ok: true, noteName: 'Ideas for Dot' });
  expect(note().content).toBe('## Bug: one\n\n## Bug: two\n');
  expect(readScratchPayload().pads).toHaveLength(2);
});

it('recreates a deleted note without the old text, and the new one survives later merges', async () => {
  await appendToFeedbackNote('## Bug: one\n');
  const payload = readScratchPayload();
  const future = Date.now() + 60_000;
  persistScratchState({ ...payload, pads: payload.pads.filter(pad => pad.id !== FEEDBACK_NOTE_ID), tombstones: { [FEEDBACK_NOTE_ID]: future } },
    { lastKnownRevision: payload.revision, removedIds: [FEEDBACK_NOTE_ID] });
  expect(note()).toBeUndefined();
  expect((await appendToFeedbackNote('## Bug: two\n')).ok).toBe(true);
  expect(note()).toMatchObject({ name: FEEDBACK_NOTE_NAME, content: '## Bug: two\n' });
});

it('reports full storage in plain words and changes nothing', async () => {
  await appendToFeedbackNote('## Bug: one\n');
  const before = localStorage.getItem(SCRATCH_KEY);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('quota', 'QuotaExceededError'); });
  const result = await appendToFeedbackNote('## Bug: two\n');
  expect(result.ok).toBe(false);
  expect(result.message).toContain(STORAGE_FULL_MESSAGE);
  expect(localStorage.getItem(SCRATCH_KEY)).toBe(before);
});

it('never replaces Scratch data it cannot read', async () => {
  localStorage.setItem(SCRATCH_KEY, '{broken');
  const result = await appendToFeedbackNote('## Bug: one\n');
  expect(result).toMatchObject({ ok: false, message: expect.stringContaining('could not be read') });
  expect(localStorage.getItem(SCRATCH_KEY)).toBe('{broken');
});

it('waits for the durable desktop write, and a retry after a failure leaves one entry', async () => {
  const idb = createFakeIndexedDb();
  window.__TAURI_INTERNALS__ = {};
  expect((await appendToFeedbackNote('## Bug: one\n')).ok).toBe(false);
  const started = await startScratchJournal({ storage: localStorage, idb });
  stops.push(started.stop);
  const commit = vi.spyOn(started.journal, 'flush').mockRejectedValue(new Error('disk'));
  const failed = await appendToFeedbackNote('## Bug: one\n');
  expect(failed.ok).toBe(false);
  commit.mockRestore();
  expect((await appendToFeedbackNote('## Bug: edited\n', { replaces: '## Bug: one\n' })).ok).toBe(true);
  expect(note().content).toBe('## Bug: edited\n');
  expect(JSON.parse(idb.rows().get('scratch').entries[SCRATCH_KEY]).pads.find(pad => pad.id === FEEDBACK_NOTE_ID).content).toBe('## Bug: edited\n');
  expect((await appendToFeedbackNote('## Bug: edited\n', { replaces: '## Bug: edited\n' })).ok).toBe(true);
  expect(note().content).toBe('## Bug: edited\n');
});
