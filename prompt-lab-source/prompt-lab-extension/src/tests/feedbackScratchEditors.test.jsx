import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ScratchWorkspace from '../ScratchWorkspace.jsx';
import ScratchSidePanel from '../ScratchSidePanel.jsx';
import { appendToFeedbackNote } from '../lib/feedbackNote.js';
import { FEEDBACK_NOTE_ID, buildFeedbackEntry } from '../lib/feedbackEntries.js';
import { SCRATCH_KEY, SCRATCH_SCHEMA_VERSION_KEY } from '../lib/scratchSchema.js';
import { clearUnsavedScratchDraft } from '../lib/scratchUnsavedDraft.js';
import { resetStorageHealth } from '../lib/storageHealth.js';

const entry = (summary, minute) => buildFeedbackEntry({
  type: 'bug', summary, context: { appVersion: '1', revision: 'r', shell: 'web', view: 'Write' }, at: new Date(Date.UTC(2027, 0, 2, 3, minute)),
});
const ONE = entry('one', 1);
const TWO = entry('two', 2);
const stored = () => JSON.parse(localStorage.getItem(SCRATCH_KEY));
const content = () => stored().pads.find(pad => pad.id === FEEDBACK_NOTE_ID).content;
const surfaces = [
  ['full Scratch page', ScratchWorkspace, 'Scratchpad'],
  ['panel beside Write', ScratchSidePanel, 'Scratch note text'],
];

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear(); clearUnsavedScratchDraft(); resetStorageHealth();
  localStorage.setItem(SCRATCH_KEY, JSON.stringify({ revision: 3, activePadId: FEEDBACK_NOTE_ID, tombstones: {}, pads: [
    { id: FEEDBACK_NOTE_ID, name: 'Feedback', content: ONE, updatedAt: 1000, timestamp: 1000 },
    { id: 'other', name: 'Other', content: 'Other text', updatedAt: 900, timestamp: 900 },
  ] }));
  localStorage.setItem(SCRATCH_SCHEMA_VERSION_KEY, '4');
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

// Another tab appends: it writes storage, then this tab hears the event (or has not heard it yet).
async function appendFromOtherTab(text, { announce = true } = {}) {
  const stop = event => event.stopImmediatePropagation();
  window.addEventListener('promptlab:scratch-changed', stop, true);
  await appendToFeedbackNote(text);
  window.removeEventListener('promptlab:scratch-changed', stop, true);
  if (announce) act(() => { window.dispatchEvent(new StorageEvent('storage', { key: SCRATCH_KEY, newValue: localStorage.getItem(SCRATCH_KEY) })); });
}

describe.each(surfaces)('an append while the note is open on the %s', (_name, Surface, label) => {
  const editor = () => screen.getByRole('textbox', { name: label, exact: true });
  const open = () => { const notify = vi.fn(); const view = render(<Surface m={{}} notify={notify} />); return { notify, ...view }; };
  const type = value => fireEvent.change(editor(), { target: { value } });

  it('shows up in this tab when nothing is pending', async () => {
    open();
    await act(async () => { await appendToFeedbackNote(TWO); });
    expect(editor().value).toBe(`${ONE}\n${TWO}`);
  });

  it('keeps both the entry and typing that has not been saved yet (same tab)', async () => {
    const { notify } = open();
    type(`Half a thought\n\n${ONE}`);
    await act(async () => { await appendToFeedbackNote(TWO); });
    act(() => vi.advanceTimersByTime(2000));
    expect(content()).toBe(`Half a thought\n\n${ONE}\n${TWO}`);
    expect(editor().value).toBe(content());
    expect(notify).not.toHaveBeenCalled();
  });

  it('keeps both when another tab appends', async () => {
    open();
    type(`Half a thought\n\n${ONE}`);
    await appendFromOtherTab(TWO);
    act(() => vi.advanceTimersByTime(2000));
    expect(content()).toBe(`Half a thought\n\n${ONE}\n${TWO}`);
    expect(editor().value).toBe(content());
  });

  it('keeps both when the save runs before this tab hears about the append', async () => {
    open();
    type(`Half a thought\n\n${ONE}`);
    await appendFromOtherTab(TWO, { announce: false });
    act(() => vi.advanceTimersByTime(2000));
    expect(content()).toBe(`Half a thought\n\n${ONE}\n${TWO}`);
    expect(editor().value).toBe(content());
  });

  it('keeps the caret where the user is typing', async () => {
    open();
    type(`Half\n\n${ONE}`);
    editor().focus(); editor().setSelectionRange(4, 4);
    await act(async () => { await appendToFeedbackNote(TWO); });
    act(() => vi.advanceTimersByTime(2000));
    expect(editor().value).toContain(TWO);
    expect(editor().selectionStart).toBe(4);
  });

  it('keeps the entry when the surface closes with unsaved typing', async () => {
    const { unmount } = open();
    type(`Half a thought\n\n${ONE}`);
    await appendFromOtherTab(TWO, { announce: false });
    unmount();
    expect(content()).toBe(`Half a thought\n\n${ONE}\n${TWO}`);
  });

  it('keeps the entry when a different note is open and being edited', async () => {
    const raw = stored(); raw.activePadId = 'other'; localStorage.setItem(SCRATCH_KEY, JSON.stringify(raw));
    open();
    type('Other text, edited');
    await appendFromOtherTab(TWO, { announce: false });
    act(() => vi.advanceTimersByTime(2000));
    expect(content()).toBe(`${ONE}\n${TWO}`);
    expect(stored().pads.find(pad => pad.id === 'other').content).toBe('Other text, edited');
  });
});

it('keeps an entry added while the closed panel was holding text it could not save', async () => {
  const first = render(<ScratchSidePanel m={{}} notify={vi.fn()} />);
  const editor = () => screen.getByRole('textbox', { name: 'Scratch note text' });
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('quota', 'QuotaExceededError'); });
  fireEvent.change(editor(), { target: { value: `Kept\n\n${ONE}` } });
  first.unmount();
  full.mockRestore();
  await appendToFeedbackNote(TWO);
  render(<ScratchSidePanel m={{}} notify={vi.fn()} />);
  expect(editor().value).toBe(`Kept\n\n${ONE}\n${TWO}`);
  expect(content()).toBe(editor().value);
});
