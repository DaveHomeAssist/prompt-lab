import { APP_VERSION } from '../constants.js';
import { redactText } from './piiEngine.js';
import { isExtension } from './platform.js';
import {
  BUG_REPORT_LIMITS,
  buildGithubIssueUrl,
  prepareBugReport,
  reportRoute,
  validatePreparedBugReport,
} from '../../../shared/bugReportText.js';

export const HOSTED_BUG_REPORT_ENDPOINT = 'https://promptlab.tools/api/bug-report';

// piiEngine compiles shared/pii-patterns.json. The browser uses that compiler;
// the API applies the same catalog without importing this module.
export function redactReportField(value, { keepEmail = false } = {}) {
  const text = typeof value === 'string' ? value : '';
  if (!text) return '';
  return redactText(text, keepEmail ? { patterns: { email: false } } : undefined);
}
export const BUG_REPORT_EVENT = 'promptlab:report-bug';

export function openBugReport() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(BUG_REPORT_EVENT));
}

export function detectBugReportShell() {
  if (isExtension) return 'extension';
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_PROMPTLAB_SURFACE === 'desktop') return 'desktop';
  if (typeof window !== 'undefined' && window.__TAURI_INTERNALS__) return 'desktop';
  return 'web';
}

export function collectBugContext(location = globalThis.location, navigator = globalThis.navigator) {
  return {
    appVersion: APP_VERSION,
    shell: detectBugReportShell(),
    browser: typeof navigator?.userAgent === 'string' ? navigator.userAgent : '',
    route: reportRoute(location?.hash || '', location?.pathname || ''),
  };
}

export function resolveBugReportEndpoint({ override, shell, locationOrigin } = {}) {
  if (override) return override;
  const origin = typeof locationOrigin === 'string' ? locationOrigin : '';
  if (shell === 'web' && /^https?:/i.test(origin)) return `${origin.replace(/\/$/, '')}/api/bug-report`;
  return HOSTED_BUG_REPORT_ENDPOINT;
}

export class BugReportRejected extends Error {
  constructor(message) {
    super(message);
    this.name = 'BugReportRejected';
  }
}

export async function submitBugReport(input, options = {}) {
  const report = prepareBugReport({ ...input, context: input.context || collectBugContext() }, redactReportField);
  const problem = validatePreparedBugReport(report);
  if (problem) throw new BugReportRejected(problem);
  const raw = JSON.stringify(report);
  if (raw.length > BUG_REPORT_LIMITS.bodyBytes) {
    throw new BugReportRejected('Report is too large.');
  }
  const endpoint = resolveBugReportEndpoint(options);
  const fetchImpl = options.fetchImpl || fetch;
  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: raw,
    });
  } catch {
    return { fallback: true, url: buildGithubIssueUrl(report), report };
  }
  const data = await response.json().catch(() => ({}));
  if (response.ok && data?.ok && !data.ignored) return { ...data, report };
  if (data?.fallback === true) return { fallback: true, url: buildGithubIssueUrl(report), report };
  throw new BugReportRejected(typeof data?.error === 'string' ? data.error : 'Bug report failed');
}
