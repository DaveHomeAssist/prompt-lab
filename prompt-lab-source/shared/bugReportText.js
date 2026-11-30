// Field limits and the GitHub issue text. Redaction is injected by the caller:
// the browser passes piiEngine.redactText (which compiles shared/pii-patterns.json),
// and the API passes the same catalog through api/_lib/patternCatalogRedaction.js.
// This module must not import piiEngine.js. That file's JSON import uses
// `with { type: 'json' }`, which the Vercel edge compiler cannot parse, and
// importing it here would pull that syntax into /api/bug-report.

export const BUG_REPORT_LIMITS = Object.freeze({
  summary: 160,
  steps: 4000,
  email: 160,
  field: 8000,
  context: 300,
  // Four 8,000-character attachment fields, plus summary, steps, and JSON
  // overhead, fit under this cap. A smaller cap rejects a report the form allows.
  bodyBytes: 80_000,
  issueBody: 20_000,
  issueUrlBody: 1_500,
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

function attachmentFrom(source, redact) {
  const attached = source.attachment && typeof source.attachment === 'object' ? source.attachment : {};
  const library = source.libraryItem && typeof source.libraryItem === 'object' ? source.libraryItem : {};
  return {
    prompt: redact(clampText(firstString(source.prompt, attached.prompt), BUG_REPORT_LIMITS.field)),
    enhanced: redact(clampText(firstString(source.enhanced, attached.enhanced), BUG_REPORT_LIMITS.field)),
    libraryTitle: redact(clampText(firstString(library.title, attached.libraryTitle), 200)),
    libraryOriginal: redact(clampText(firstString(library.original, attached.libraryOriginal), BUG_REPORT_LIMITS.field)),
    libraryEnhanced: redact(clampText(firstString(library.enhanced, attached.libraryEnhanced), BUG_REPORT_LIMITS.field)),
  };
}

export function prepareBugReport(input = {}, redact = (value) => (typeof value === 'string' ? value : '')) {
  const clean = (value, options) => redact(value, options);
  const source = input && typeof input === 'object' ? input : {};
  const contextIn = source.context && typeof source.context === 'object' ? source.context : {};
  const context = {};
  for (const key of CONTEXT_KEYS) {
    context[key] = clean(clampText(contextIn[key], key === 'browser' ? BUG_REPORT_LIMITS.context : 120));
  }
  const includeSensitive = source.includeSensitive === true;
  return {
    summary: clean(clampText(source.summary ?? source.title, BUG_REPORT_LIMITS.summary)),
    steps: clean(clampText(source.steps, BUG_REPORT_LIMITS.steps)),
    email: clean(clampText(source.email ?? source.contact, BUG_REPORT_LIMITS.email), { keepEmail: true }),
    website: clampText(source.website, 200),
    context,
    includeSensitive,
    attachment: includeSensitive ? attachmentFrom(source, (value) => clean(value)) : null,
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
