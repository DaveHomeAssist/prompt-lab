import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ScratchWorkspace from '../ScratchWorkspace.jsx';
import { SCRATCH_KEY, SCRATCH_SCHEMA_VERSION_KEY } from '../lib/scratchSchema.js';

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('migrates older scratch notes without telling the reader about schema v4', () => {
  localStorage.setItem('pl2-pad', 'legacy note');
  const notify = vi.fn();
  render(<ScratchWorkspace m={{}} notify={notify} />);
  expect(screen.getByRole('textbox', { name: 'Scratchpad' })).toHaveValue('legacy note');
  expect(notify).not.toHaveBeenCalledWith('Scratch notes upgraded to schema v4.');
  expect(screen.queryByText(/schema v4/i)).not.toBeInTheDocument();
  expect(localStorage.getItem(SCRATCH_SCHEMA_VERSION_KEY)).toBe('4');
});

it('keeps the readable note visible during failed migration and retries saving it', () => {
  localStorage.setItem(SCRATCH_KEY, JSON.stringify({
    pads: [{ id: 'note', name: 'Research', content: 'Recover this note', timestamp: 10 }],
    activePadId: 'note',
  }));
  localStorage.setItem(SCRATCH_SCHEMA_VERSION_KEY, '3');
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  render(<ScratchWorkspace m={{}} notify={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Focus note' }));
  expect(screen.getByRole('textbox', { name: 'Scratchpad' })).toHaveValue('Recover this note');
  expect(screen.getByText(/Save failed/)).toBeInTheDocument();
  spy.mockRestore();
  fireEvent.click(screen.getByRole('button', { name: 'Retry saving' }));
  expect(screen.queryByText(/Save failed/)).toBeNull();
  expect(JSON.parse(localStorage.getItem(SCRATCH_KEY)).pads[0]).toMatchObject({ id: 'note', content: 'Recover this note' });
  expect(localStorage.getItem(SCRATCH_SCHEMA_VERSION_KEY)).toBe('4');
});

it('does not overwrite unreadable stored notes and offers loading retry', () => {
  localStorage.setItem(SCRATCH_KEY, '{broken');
  render(<ScratchWorkspace m={{}} notify={vi.fn()} />);
  expect(screen.getByRole('textbox', { name: 'Scratchpad' })).toHaveAttribute('readonly');
  expect(localStorage.getItem(SCRATCH_KEY)).toBe('{broken');
  localStorage.setItem(SCRATCH_KEY, JSON.stringify({ pads: [{ id: 'fixed', content: 'Recovered' }] }));
  fireEvent.click(screen.getByRole('button', { name: 'Retry loading' }));
  expect(screen.getByRole('textbox', { name: 'Scratchpad' })).toHaveValue('Recovered');
  expect(screen.getByRole('textbox', { name: 'Scratchpad' })).not.toHaveAttribute('readonly');
});

function seedTwoNotes() {
  localStorage.setItem(SCRATCH_KEY, JSON.stringify({
    pads: [
      { id: 'one', name: 'Alpha note', content: 'Alpha body text', timestamp: Date.now() - 60_000 },
      { id: 'two', name: 'Beta note', content: 'Beta body text', timestamp: Date.now() - 120_000 },
    ],
    activePadId: 'one',
  }));
  localStorage.setItem(SCRATCH_SCHEMA_VERSION_KEY, '4');
}

it('lists notes as one-line rows by default and remembers the Detailed choice', () => {
  seedTwoNotes();
  render(<ScratchWorkspace m={{}} notify={vi.fn()} />);
  const index = screen.getByRole('complementary', { name: 'Scratch note index' });
  const row = () => index.querySelector('button[data-density]');
  expect(row()).toHaveAttribute('data-density', 'compact');
  expect(index).not.toHaveTextContent('Beta body text');

  fireEvent.click(screen.getByRole('button', { name: 'Detailed' }));
  expect(row()).toHaveAttribute('data-density', 'detailed');
  expect(index).toHaveTextContent('Beta body text');
  expect(JSON.parse(localStorage.getItem('pl2-scratch-list-density'))).toBe('detailed');
});

it('resizes the note index by keyboard and remembers the width', () => {
  seedTwoNotes();
  render(<ScratchWorkspace m={{}} notify={vi.fn()} />);
  const index = screen.getByRole('complementary', { name: 'Scratch note index' });
  const handle = screen.getByRole('separator', { name: 'Resize note list' });
  expect(index).toHaveStyle({ width: '240px' });
  fireEvent.keyDown(handle, { key: 'ArrowRight' });
  expect(index).toHaveStyle({ width: '264px' });
  expect(JSON.parse(localStorage.getItem('pl2-scratch-index-width'))).toBe(264);
});

it('opens a requested note in Focus when asked', () => {
  seedTwoNotes();
  const { container } = render(<ScratchWorkspace m={{}} notify={vi.fn()} openNoteId="two" focusOpenedNote />);
  expect(screen.getByRole('textbox', { name: 'Scratchpad' })).toHaveValue('Beta body text');
  expect(container.querySelector('[data-note-focused]')).toHaveAttribute('data-note-focused', 'true');
});

it('opens a requested note without Focus by default', () => {
  seedTwoNotes();
  const { container } = render(<ScratchWorkspace m={{}} notify={vi.fn()} openNoteId="two" />);
  expect(container.querySelector('[data-note-focused]')).toHaveAttribute('data-note-focused', 'false');
});

it('adds underline, heading 1, a toggle list, and text color around the selection', () => {
  render(<ScratchWorkspace m={{}} notify={vi.fn()} />);
  const editor = screen.getByRole('textbox', { name: 'Scratchpad' });
  fireEvent.change(editor, { target: { value: 'alpha beta gamma' } });
  editor.setSelectionRange(6, 10);
  fireEvent.select(editor);

  fireEvent.click(screen.getByRole('button', { name: 'Underline' }));
  expect(editor).toHaveValue('alpha ++beta++ gamma');

  fireEvent.change(editor, { target: { value: 'keep\ntarget\ntail' } });
  editor.setSelectionRange('keep\n'.length, 'keep\ntarget'.length);
  fireEvent.select(editor);
  fireEvent.click(screen.getByRole('button', { name: 'Heading 1' }));
  expect(editor).toHaveValue('keep\n# target\ntail');

  fireEvent.change(editor, { target: { value: 'alpha beta gamma' } });
  editor.setSelectionRange(6, 10);
  fireEvent.select(editor);
  fireEvent.click(screen.getByRole('button', { name: 'Toggle list' }));
  expect(editor).toHaveValue('alpha \n:::toggle Toggle title\nbeta\n:::\n gamma');

  fireEvent.change(editor, { target: { value: 'alpha beta gamma' } });
  editor.setSelectionRange(6, 10);
  fireEvent.select(editor);
  fireEvent.click(screen.getByRole('button', { name: 'Text color Orange' }));
  expect(editor).toHaveValue('alpha {orange}beta{/orange} gamma');
});

it('renames a scratchpad from a double-click on the title and on a note row', () => {
  seedTwoNotes();
  render(<ScratchWorkspace m={{}} notify={vi.fn()} />);
  fireEvent.doubleClick(screen.getByTestId('scratch-note-title'));
  const dialog = screen.getByRole('dialog', { name: 'Rename scratch note' });
  expect(within(dialog).getByLabelText('Note name')).toHaveValue('Alpha note');
  fireEvent.change(within(dialog).getByLabelText('Note name'), { target: { value: 'Field notes' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));
  expect(screen.queryByRole('dialog', { name: 'Rename scratch note' })).toBeNull();
  expect(screen.getByTestId('scratch-note-title')).toHaveTextContent('Field notes');

  fireEvent.doubleClick(screen.getByRole('button', { name: /Beta note/ }));
  const rowDialog = screen.getByRole('dialog', { name: 'Rename scratch note' });
  expect(within(rowDialog).getByLabelText('Note name')).toHaveValue('Beta note');
});

it('shows dictation on the scratch editor', () => {
  render(<ScratchWorkspace m={{}} notify={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'Dictate into scratch' })).toBeInTheDocument();
});

it('ends dictation before a note switch so later speech cannot replace the next note', () => {
  class Recognition {
    constructor() { Recognition.latest = this; }
    start() {}
    stop() { this.stopped = true; this.onend?.(); }
    abort() { this.onend?.(); }
  }
  window.SpeechRecognition = Recognition;
  seedTwoNotes();
  try {
    render(<ScratchWorkspace m={{}} notify={vi.fn()} />);
    const editor = screen.getByRole('textbox', { name: 'Scratchpad' });
    editor.setSelectionRange(editor.value.length, editor.value.length);
    fireEvent.click(screen.getByRole('button', { name: 'Dictate into scratch' }));
    act(() => {
      Recognition.latest.onresult({ results: [{ isFinal: true, 0: { transcript: ' extra' } }] });
    });
    expect(editor).toHaveValue('Alpha body text extra');
    const recognition = Recognition.latest;
    fireEvent.click(screen.getByRole('button', { name: /Beta note/ }));
    expect(editor).toHaveValue('Beta body text');
    act(() => {
      recognition.onresult({ results: [{ isFinal: false, 0: { transcript: ' leaked' } }] });
    });
    expect(editor).toHaveValue('Beta body text');
    expect(JSON.parse(localStorage.getItem(SCRATCH_KEY)).pads.find((pad) => pad.id === 'one').content).toBe('Alpha body text extra');
    expect(JSON.parse(localStorage.getItem(SCRATCH_KEY)).pads.find((pad) => pad.id === 'two').content).toBe('Beta body text');
  } finally {
    delete window.SpeechRecognition;
  }
});
