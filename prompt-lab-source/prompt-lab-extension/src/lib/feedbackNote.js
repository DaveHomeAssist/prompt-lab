import { FEEDBACK_NOTE_ID, FEEDBACK_NOTE_NAME, appendFeedbackText } from './feedbackEntries.js';
import {
  SCRATCH_CHANGED_EVENT, migrateScratchStorage, normalizeScratchPad, persistScratchState, readScratchPayload,
} from './scratchSchema.js';
import { STORAGE_FULL_MESSAGE, storageQuotaFull } from './storageHealth.js';

const findNote = (payload) => payload?.pads.find((pad) => pad.id === FEEDBACK_NOTE_ID);

const failed = () => ({
  ok: false,
  message: `Your feedback was not saved. ${storageQuotaFull() ? STORAGE_FULL_MESSAGE : 'Your text is still here. Try again, or copy it as Markdown.'}`,
});

/**
 * Appends an entry to the feedback note in Scratch, creating the note when it
 * does not exist. Uses the same revision-checked persistence as the editors and
 * resolves ok only after the write is acknowledged (on desktop, after the
 * durable journal commit). `replaces` is an entry from a failed attempt, which
 * may have reached the local copy; it is replaced instead of added twice.
 */
export async function appendToFeedbackNote(entry, { replaces = '' } = {}) {
  const { payload, error, errorStage } = migrateScratchStorage();
  if (error && errorStage === 'read') {
    return { ok: false, message: 'Your Scratch notes could not be read, so nothing was changed. Copy your feedback as Markdown instead.' };
  }
  const existing = findNote(payload);
  const content = existing?.content || '';
  // Newer than the stored note and than its deletion, so a merge in an open
  // editor or another tab keeps the entry.
  const updatedAt = Math.max(Date.now(), (existing?.updatedAt || 0) + 1, (payload.tombstones?.[FEEDBACK_NOTE_ID] || 0) + 1);
  const note = normalizeScratchPad({
    ...(existing || { id: FEEDBACK_NOTE_ID, name: FEEDBACK_NOTE_NAME, createdAt: updatedAt }),
    content: replaces && content.includes(replaces) ? content.replace(replaces, () => entry) : appendFeedbackText(content, entry),
    updatedAt,
    timestamp: updatedAt,
  });
  const result = persistScratchState({
    ...payload,
    pads: existing ? payload.pads.map((pad) => (pad.id === FEEDBACK_NOTE_ID ? note : pad)) : [...payload.pads, note],
  }, { lastKnownRevision: payload.revision, preferLocalIds: [FEEDBACK_NOTE_ID] });
  if (!result.ok) return failed();
  // Storage events reach other tabs only. Tell a Scratch editor in this one.
  window.dispatchEvent(new Event(SCRATCH_CHANGED_EVENT));
  try { await result.durable; } catch { return failed(); }
  const saved = findNote(readScratchPayload());
  return saved?.content.includes(entry) ? { ok: true, noteName: saved.name } : failed();
}
