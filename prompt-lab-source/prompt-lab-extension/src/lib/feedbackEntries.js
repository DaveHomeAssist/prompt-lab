// The text of a feedback entry and how entries merge into the feedback note.
// Pure functions: storage lives in feedbackNote.js.

// The note is found by this fixed ID, so renaming it does not lose it and no
// extra storage key is needed.
export const FEEDBACK_NOTE_ID = 'feedback-note';
export const FEEDBACK_NOTE_NAME = 'Feedback';
export const FEEDBACK_TYPES = Object.freeze({ bug: 'Bug', feature: 'Feature request' });

const oneLine = (value) => String(value || '').replace(/\s+/g, ' ').trim();

export function buildFeedbackEntry({ type = 'bug', summary = '', details = '', context = {}, error = '', at = new Date() }) {
  const label = FEEDBACK_TYPES[type] || FEEDBACK_TYPES.bug;
  const title = oneLine(summary);
  const body = String(details || '').trim();
  const shownError = type === 'bug' ? oneLine(error) : '';
  return [
    `## ${label}${title ? `: ${title}` : ''}`,
    '',
    `- When: ${at.toISOString()}`,
    `- Type: ${label}`,
    `- App version: ${context.appVersion || 'unknown'}`,
    `- Build: ${context.revision || 'unknown'}`,
    `- Shell: ${context.shell || 'unknown'}`,
    `- View: ${context.view || 'unknown'}`,
    ...(shownError ? [`- Error shown: ${shownError}`] : []),
    ...(body ? ['', body] : []),
    '',
  ].join('\n');
}

export function appendFeedbackText(content, entry) {
  if (!content) return entry;
  const gap = content.endsWith('\n\n') ? '' : content.endsWith('\n') ? '\n' : '\n\n';
  return `${content}${gap}${entry}`;
}

// An entry starts with its heading and its time, which identifies it.
const ENTRY_START = /^## (?:Bug|Feature request)(?:: [^\n]*)?\n\n- When: (\S+)$/gm;
const entryStarts = (text) => [...text.matchAll(ENTRY_START)].map((match) => ({ time: match[1], index: match.index }));

/**
 * Three-way merge for a note that is open in an editor while an entry is
 * appended elsewhere. `base` is the stored text the editor last knew, `local`
 * its current text, `external` what storage holds now. Entries are only ever
 * appended, so everything from the first entry the editor has not seen goes
 * after the local text. Other outside edits keep the existing rule.
 */
export function mergeFeedbackText({ base = '', local = '', external = '' }) {
  if (external === local || external === base) return local;
  const known = new Set([...entryStarts(base), ...entryStarts(local)].map(({ time }) => time));
  const added = entryStarts(external).find(({ time }) => !known.has(time));
  return added ? appendFeedbackText(local, external.slice(added.index)) : local;
}
