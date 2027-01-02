import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BugReportHost } from '../modals/BugReportModal.jsx';
import { openBugReport } from '../lib/openFeedback.js';
import { clearShownErrors, noteShownError } from '../lib/shownErrors.js';
import { FEEDBACK_NOTE_ID } from '../lib/feedbackEntries.js';
import { SCRATCH_KEY } from '../lib/scratchSchema.js';
import { resetStorageHealth } from '../lib/storageHealth.js';
import { APP_VERSION } from '../constants.js';

const PROMPT = 'Private prompt body that must never be attached to feedback.';
const FAKE_KEY = 'sk-ant-api03-FAKEKEYONLY0001';
let network; let writeText;

function open(props = {}) {
  const notify = vi.fn();
  render(<><button type="button">Trigger</button><BugReportHost m={{}} notify={notify} prompt={PROMPT} enhanced="Private enhanced text" view={{ primaryView: 'runs', workspaceView: 'editor', runsView: 'history' }} {...props} /></>);
  screen.getByRole('button', { name: 'Trigger' }).focus();
  let handled;
  act(() => { handled = openBugReport(); });
  expect(handled).toBe(true);
  return { notify, dialog: screen.getByTestId('bug-report-dialog') };
}
const fill = (name, value) => fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
const chooseFeature = () => fireEvent.click(screen.getByRole('radio', { name: 'Feature request' }));
const add = () => fireEvent.click(screen.getByRole('button', { name: 'Add to feedback note' }));
const copy = () => fireEvent.click(screen.getByRole('button', { name: 'Copy as Markdown' }));
const noteText = () => JSON.parse(localStorage.getItem(SCRATCH_KEY))?.pads.find(pad => pad.id === FEEDBACK_NOTE_ID)?.content;

beforeEach(() => {
  localStorage.clear(); resetStorageHealth(); clearShownErrors();
  network = { fetch: vi.fn(() => Promise.reject(new Error('blocked'))), beacon: vi.fn(), xhr: vi.fn(), socket: vi.fn() };
  writeText = vi.fn().mockResolvedValue();
  vi.stubGlobal('fetch', network.fetch);
  vi.stubGlobal('XMLHttpRequest', network.xhr);
  vi.stubGlobal('WebSocket', network.socket);
  Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: network.beacon });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  vi.spyOn(window, 'open').mockImplementation(() => null);
});
afterEach(() => { cleanup(); clearShownErrors(); vi.unstubAllGlobals(); vi.restoreAllMocks(); delete document.execCommand; });

const expectNoNetwork = () => {
  for (const call of Object.values(network)) expect(call).not.toHaveBeenCalled();
  expect(window.open).not.toHaveBeenCalled();
};

describe('local feedback', () => {
  it('adds a bug to the note with its context and the shown error, and sends nothing', async () => {
    noteShownError('run', `Request failed for ${FAKE_KEY}.`);
    const { notify } = open();
    fill('Summary', 'Save does nothing'); fill('Steps', 'Clicked Save.');
    add();
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Added to Feedback in Scratch.'));
    expect(screen.queryByTestId('bug-report-dialog')).not.toBeInTheDocument();
    expect(noteText()).toMatch(/^## Bug: Save does nothing\n\n- When: \d{4}-\d\d-\d\dT[\d:.]+Z\n- Type: Bug\n/);
    expect(noteText()).toContain(`- App version: ${APP_VERSION}`);
    expect(noteText()).toMatch(/- Build: \S+/);
    // The shared test setup installs a chrome runtime.
    expect(noteText()).toContain('- Shell: extension');
    expect(noteText()).toContain('- View: Evaluate: History');
    expect(noteText()).toContain('- Error shown: Request failed for');
    expect(noteText()).toContain('Clicked Save.');
    for (const secret of [FAKE_KEY, PROMPT, 'Private enhanced text']) expect(noteText()).not.toContain(secret);
    expectNoNetwork();
  });

  it('offers a feature request with both local actions and no way to send', async () => {
    noteShownError('run', 'An error.');
    const { dialog } = open();
    chooseFeature();
    expect(screen.getByRole('heading', { name: 'Request a feature' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /send/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /Email/ })).not.toBeInTheDocument();
    fill('Summary', 'Bigger buttons');
    fireEvent.submit(dialog.querySelector('form'));
    copy();
    expect(await screen.findByText('Copied as Markdown.')).toBeInTheDocument();
    expect(writeText.mock.calls[0][0]).toContain('## Feature request: Bigger buttons');
    expect(writeText.mock.calls[0][0]).not.toContain('An error.');
    add();
    await waitFor(() => expect(noteText()).toContain('## Feature request: Bigger buttons'));
    expectNoNetwork();
  });

  it('keeps the text when the type changes', () => {
    open();
    fill('Summary', 'One line'); fill('Steps', 'More words');
    chooseFeature();
    expect(screen.getByRole('textbox', { name: 'Summary' })).toHaveValue('One line');
    expect(screen.getByRole('textbox', { name: 'Details' })).toHaveValue('More words');
  });

  it('asks for text before a local action', () => {
    open();
    add();
    expect(screen.getByRole('alert')).toHaveTextContent('Write a summary or some details first.');
    expect(screen.getByRole('textbox', { name: 'Summary' })).toHaveFocus();
    copy();
    expect(writeText).not.toHaveBeenCalled();
    expect(noteText()).toBeUndefined();
  });

  it('keeps the text and explains when storage is full', async () => {
    const { notify } = open();
    fill('Summary', 'Keep this');
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('quota', 'QuotaExceededError'); });
    add();
    expect(await screen.findByRole('alert')).toHaveTextContent(/not saved.*storage is full/i);
    expect(screen.getByRole('textbox', { name: 'Summary' })).toHaveValue('Keep this');
    expect(notify).not.toHaveBeenCalled();
    spy.mockRestore();
    add();
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Added to Feedback in Scratch.'));
    expect(noteText().match(/Keep this/g)).toHaveLength(1);
  });

  it('shows the Markdown to copy by hand when the clipboard is blocked', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    document.execCommand = vi.fn(() => false);
    open();
    fill('Summary', 'Keep this');
    copy();
    expect(await screen.findByRole('alert')).toHaveTextContent(/Copy failed/);
    expect(screen.getByRole('textbox', { name: 'Feedback as Markdown' }).value).toContain('## Bug: Keep this');
    expect(screen.getByRole('textbox', { name: 'Summary' })).toHaveValue('Keep this');
    expect(screen.queryByText('Copied as Markdown.')).not.toBeInTheDocument();
  });

  it('keeps app shortcuts away from text typed in the dialog and returns focus on close', async () => {
    const shortcut = vi.fn(); window.addEventListener('keydown', shortcut);
    open();
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Summary' })).toHaveFocus());
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Summary' }), { key: 'Enter', ctrlKey: true });
    expect(shortcut).not.toHaveBeenCalled();
    window.removeEventListener('keydown', shortcut);
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Summary' }), { key: 'Escape' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Trigger' })).toHaveFocus());
  });

  it('hands the typed text to the diagnostic report, and focus still returns to the trigger', async () => {
    const seen = vi.fn(); window.addEventListener('promptlab:report-problem', seen);
    open();
    fill('Summary', 'Freeze'); fill('Steps', 'Scrolled.');
    fireEvent.click(screen.getByRole('button', { name: 'Open diagnostic report' }));
    await waitFor(() => expect(seen).toHaveBeenCalledOnce());
    expect(seen.mock.calls[0][0].detail).toEqual({ description: 'Freeze\n\nScrolled.' });
    expect(screen.getByRole('button', { name: 'Trigger' })).toHaveFocus();
    window.removeEventListener('promptlab:report-problem', seen);
  });
});

describe('sending a bug', () => {
  it('stays a separate section that posts the same report as before', async () => {
    network.fetch.mockResolvedValue({ ok: true, json: async () => ({ ok: true, url: 'https://example.com/1' }) });
    const { notify } = open();
    fill('Summary', 'Broken'); fill('Steps', `Key ${FAKE_KEY}`);
    const send = screen.getByRole('region', { name: 'Send to Prompt Lab' });
    fireEvent.click(within(send).getByRole('button', { name: 'Send report' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Bug report filed on GitHub.'));
    const body = JSON.parse(network.fetch.mock.calls[0][1].body);
    expect(Object.keys(body)).toEqual(['summary', 'steps', 'email', 'website', 'context', 'includeSensitive', 'attachment']);
    expect(Object.keys(body.context)).toEqual(['appVersion', 'shell', 'browser', 'route']);
    expect(body.attachment).toBeNull();
    expect(JSON.stringify(body)).not.toContain(FAKE_KEY);
    expect(noteText()).toBeUndefined();
  });

  it('does not send when Enter is pressed in the shared Summary field', () => {
    open();
    fill('Summary', 'Broken'); fill('Steps', 'Steps');
    const summary = screen.getByRole('textbox', { name: 'Summary' });
    // A prevented Enter is what stops the browser's implicit form submission.
    expect(fireEvent.keyDown(summary, { key: 'Enter' })).toBe(false);
    expectNoNetwork();
  });
});
