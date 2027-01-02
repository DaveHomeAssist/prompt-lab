import { describe, expect, it } from 'vitest';
import {
  FEEDBACK_NOTE_ID, appendFeedbackText, buildFeedbackEntry, mergeFeedbackText,
} from '../lib/feedbackEntries.js';
import { mergeScratchPayloads } from '../lib/scratchSchema.js';
import { attachableError } from '../lib/shownErrors.js';

const context = { appVersion: '1.10.0', revision: 'abc1234', shell: 'extension', view: 'Scratch' };
const at = new Date('2027-01-02T03:04:05.006Z');
const entry = (summary, when = at, type = 'bug') => buildFeedbackEntry({ type, summary, details: `About ${summary}`, context, at: when });

describe('feedback entries', () => {
  it('writes every required field for a bug', () => {
    expect(buildFeedbackEntry({
      type: 'bug', summary: 'Save does\nnothing', details: 'Clicked Save.\n\nNothing happened.', context, error: 'Library could not be saved.', at,
    })).toBe([
      '## Bug: Save does nothing', '',
      '- When: 2027-01-02T03:04:05.006Z',
      '- Type: Bug',
      '- App version: 1.10.0',
      '- Build: abc1234',
      '- Shell: extension',
      '- View: Scratch',
      '- Error shown: Library could not be saved.', '',
      'Clicked Save.', '', 'Nothing happened.', '',
    ].join('\n'));
  });

  it('never attaches an error to a feature request', () => {
    const text = buildFeedbackEntry({ type: 'feature', summary: 'Bigger buttons', context, error: 'Some error', at });
    expect(text).toContain('## Feature request: Bigger buttons');
    expect(text).toContain('- Type: Feature request');
    expect(text).not.toContain('Some error');
  });

  it('appends after existing text without changing it', () => {
    expect(appendFeedbackText('', '## Bug\n')).toBe('## Bug\n');
    expect(appendFeedbackText('My words', '## Bug\n')).toBe('My words\n\n## Bug\n');
    expect(appendFeedbackText('My words\n', '## Bug\n')).toBe('My words\n\n## Bug\n');
  });

  it('adds an entry another writer appended to text that is still being typed', () => {
    const first = entry('one');
    const second = entry('two', new Date('2027-01-02T03:05:00.000Z'));
    const base = appendFeedbackText('', first);
    const external = appendFeedbackText(base, second);
    const local = `My typing\n\n${base}`;
    const merged = mergeFeedbackText({ base, local, external });
    expect(merged).toBe(appendFeedbackText(local, second));
    expect(mergeFeedbackText({ base: external, local: merged, external })).toBe(merged);
  });

  it('does not bring back an entry the user deleted here, or merge ordinary typing', () => {
    const base = appendFeedbackText('', entry('one'));
    expect(mergeFeedbackText({ base, local: 'Cleared', external: `${base}typed elsewhere` })).toBe('Cleared');
  });

  it('keeps a whole entry whose text quotes an earlier entry', () => {
    const first = entry('one');
    const quoting = buildFeedbackEntry({ type: 'bug', summary: 'two', details: `${first}\nafter the quote`, context, at: new Date('2027-01-02T03:05:00.000Z') });
    const external = appendFeedbackText(first, quoting);
    expect(mergeFeedbackText({ base: first, local: `${first}x`, external })).toContain('after the quote');
  });

  it('merges only the feedback note, and only when the last known text is given', () => {
    const added = entry('one');
    const pads = (content, id, updatedAt) => ({ revision: 1, activePadId: id, pads: [{ id, name: 'N', content, updatedAt, timestamp: updatedAt }], tombstones: {} });
    const run = (id, withBase) => mergeScratchPayloads(pads('typed', id, 5), pads(added, id, 9), {
      preferLocalIds: [id], ...(withBase ? { base: pads('', id, 1) } : {}),
    }).pads[0].content;
    expect(run(FEEDBACK_NOTE_ID, true)).toBe(`typed\n\n${added}`);
    expect(run(FEEDBACK_NOTE_ID, false)).toBe('typed');
    expect(run('other', true)).toBe('typed');
  });
});

describe('attachableError', () => {
  it('redacts the error, flattens it and limits its length', () => {
    const key = 'sk-ant-api03-FAKEKEYONLY0001';
    const text = attachableError({ message: `Bad key ${key}\nfor fake-user@example.com ${'x'.repeat(900)}` });
    expect(text).not.toContain(key);
    expect(text).not.toContain('fake-user@example.com');
    expect(text).not.toContain('\n');
    expect(text.length).toBeLessThanOrEqual(501);
  });

  it('redacts before it shortens, so a key cut in half never stays', () => {
    const text = attachableError({ message: `${'word '.repeat(98)}sk-ant-api03-FAKEKEYONLY0001` });
    expect(text).not.toContain('sk-ant');
  });

  it('leaves out an error that repeats prompt text', () => {
    const prompt = 'Write a private letter to my landlord about the broken heater.';
    const text = attachableError({ message: `Invalid input: "private letter to my landlord about the"` }, [prompt]);
    expect(text).not.toContain('landlord');
    expect(text).toMatch(/left out/);
    expect(attachableError({ message: `Bad: private letter to my landlord about`, privateTexts: [prompt] })).not.toContain('landlord');
    expect(attachableError(null, [prompt])).toBe('');
  });
});
