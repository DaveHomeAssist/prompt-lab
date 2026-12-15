// Field limits and the GitHub issue text. Redaction is injected by the caller:
// the browser passes piiEngine.redactText (which compiles shared/pii-patterns.json),
// and the API passes the same catalog through api/_lib/patternCatalogRedaction.js.
// This module must not import piiEngine.js. That file's JSON import uses
// `with { type: 'json' }`, which the Vercel edge compiler cannot parse, and
// importing it here would pull that syntax into /api/bug-report.

const FIELD_LIMITS = Object.freeze({
  summary: 160,
  steps: 4000,
  email: 160,
  website: 200,
  field: 8000,
  libraryTitle: 200,
  context: 300,
  contextShort: 120,
  issueBody: 20_000,
  issueUrlBody: 1_500,
});

// JSON.stringify writes U+0000 as \u0000, six bytes, the longest encoding of one
// code unit. A report filled to every field cap with that character is the
// largest body the form can send. The server uses that length as its cap.
function largestPreparedReportJsonLength() {
  const fill = (count) => '\u0000'.repeat(count);
  return JSON.stringify({
    summary: fill(FIELD_LIMITS.summary),
    steps: fill(FIELD_LIMITS.steps),
    email: fill(FIELD_LIMITS.email),
    website: fill(FIELD_LIMITS.website),
    context: {
      appVersion: fill(FIELD_LIMITS.contextShort),
      shell: fill(FIELD_LIMITS.contextShort),
      browser: fill(FIELD_LIMITS.context),
      route: fill(FIELD_LIMITS.contextShort),
    },
    includeSensitive: true,
    attachment: {
      prompt: fill(FIELD_LIMITS.field),
      enhanced: fill(FIELD_LIMITS.field),
      libraryTitle: fill(FIELD_LIMITS.libraryTitle),
      libraryOriginal: fill(FIELD_LIMITS.field),
      libraryEnhanced: fill(FIELD_LIMITS.field),
    },
  }).length;
}

export const BUG_REPORT_LIMITS = Object.freeze({
  ...FIELD_LIMITS,
  bodyBytes: largestPreparedReportJsonLength(),
});

export const BUG_REPORT_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CONTEXT_KEYS = Object.freeze(['appVersion', 'shell', 'browser', 'route']);

export function clampText(value, max) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

export function reportRoute(hash = '', pathname = '') {
  const fragment = String(hash || '');
  if (/^#(share|pack)=/i.test(fragment)) return '(shared link)';
  if (fragment.startsWith('#/')) return fragment.split('?')[0].slice(0, 120);
  const path = String(pathname || '/').split('?')[0];
  return (path || '/').slice(0, 120);
}

function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string') return value;
  }
  return '';
}

function bounded(value, max, redact, options) {
  const cleaned = redact(clampText(value, max), options);
  return clampText(typeof cleaned === 'string' ? cleaned : '', max);
}

function attachmentFrom(source, redact) {
  const attached = source.attachment && typeof source.attachment === 'object' ? source.attachment : {};
  const library = source.libraryItem && typeof source.libraryItem === 'object' ? source.libraryItem : {};
  return {
    prompt: bounded(firstString(source.prompt, attached.prompt), BUG_REPORT_LIMITS.field, redact),
    enhanced: bounded(firstString(source.enhanced, attached.enhanced), BUG_REPORT_LIMITS.field, redact),
    libraryTitle: bounded(firstString(library.title, attached.libraryTitle), BUG_REPORT_LIMITS.libraryTitle, redact),
    libraryOriginal: bounded(firstString(library.original, attached.libraryOriginal), BUG_REPORT_LIMITS.field, redact),
    libraryEnhanced: bounded(firstString(library.enhanced, attached.libraryEnhanced), BUG_REPORT_LIMITS.field, redact),
  };
}

export function prepareBugReport(input = {}, redact = (value) => (typeof value === 'string' ? value : '')) {
  const source = input && typeof input === 'object' ? input : {};
  const contextIn = source.context && typeof source.context === 'object' ? source.context : {};
  const context = {};
  for (const key of CONTEXT_KEYS) {
    const max = key === 'browser' ? BUG_REPORT_LIMITS.context : BUG_REPORT_LIMITS.contextShort;
    context[key] = bounded(contextIn[key], max, redact);
  }
  const includeSensitive = source.includeSensitive === true;
  return {
    summary: bounded(source.summary ?? source.title, BUG_REPORT_LIMITS.summary, redact),
    steps: bounded(source.steps, BUG_REPORT_LIMITS.steps, redact),
    email: bounded(source.email ?? source.contact, BUG_REPORT_LIMITS.email, redact, { keepEmail: true }),
    website: clampText(source.website, BUG_REPORT_LIMITS.website),
    context,
    includeSensitive,
    attachment: includeSensitive ? attachmentFrom(source, redact) : null,
  };
}

export function validatePreparedBugReport(report) {
  if (!report.summary) return 'A summary is required.';
  if (!report.steps) return 'Steps are required.';
  if (report.email && !BUG_REPORT_EMAIL.test(report.email)) return 'Email must be a single address, or left blank.';
  return '';
}

export function bugReportIssueBody(report, { maxLength = 0 } = {}) {
  const context = report.context || {};
  const lines = [
    '## Summary',
    report.summary || '(none)',
    '',
    '## Steps',
    report.steps || '(none)',
    '',
    '## Contact',
    report.email || '(not provided)',
    '',
    '## Context',
    `- App version: ${context.appVersion || '-'}`,
    `- Shell: ${context.shell || '-'}`,
    `- Browser: ${context.browser || '-'}`,
    `- Route: ${context.route || '-'}`,
    '',
  ];
  if (report.includeSensitive && report.attachment) {
    lines.push(
      '## Optional content the reporter chose to include',
      '```json',
      JSON.stringify(report.attachment, null, 2),
      '```',
    );
  } else {
    lines.push('Optional prompt and library content was not included.');
  }
  let body = lines.join('\n');
  if (maxLength > 0 && body.length > maxLength) {
    body = `${body.slice(0, Math.max(0, maxLength - 14))}\n\n[truncated]`;
  }
  return body;
}

export const GITHUB_NEW_ISSUE_URL = 'https://github.com/DaveHomeAssist/prompt-lab/issues/new';

export function buildGithubIssueUrl(report) {
  const url = new URL(GITHUB_NEW_ISSUE_URL);
  const summary = clampText(report?.summary, BUG_REPORT_LIMITS.summary) || 'Prompt Lab bug report';
  url.searchParams.set('labels', 'bug-report');
  url.searchParams.set('title', `[bug] ${summary}`.slice(0, 240));
  url.searchParams.set('body', bugReportIssueBody(report, { maxLength: BUG_REPORT_LIMITS.issueUrlBody }));
  return url.href;
}
