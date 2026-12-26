import { useEffect, useMemo, useRef, useState } from 'react';
import useDialogA11y from '../hooks/useDialogA11y.js';
import {
  BUG_REPORT_EVENT,
  collectBugContext,
  detectBugReportShell,
  redactReportField,
  submitBugReport,
} from '../lib/bugReporter.js';
import { prepareBugReport } from '../../../shared/bugReportText.js';

const EMPTY = Object.freeze({
  summary: '',
  steps: '',
  email: '',
  includeSensitive: false,
  website: '',
});

function fieldClass(m) {
  return `w-full rounded-lg border px-3 py-2 text-sm ${m.input || ''} ${m.text || ''} focus:outline-none focus:border-violet-500`;
}

export default function BugReportModal({
  show,
  onClose,
  m,
  notify,
  prompt = '',
  enhanced = '',
  libraryItem = null,
}) {
  const [form, setForm] = useState(EMPTY);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [fallbackUrl, setFallbackUrl] = useState('');
  const summaryRef = useRef(null);
  const dialogRef = useDialogA11y({ open: show, onClose, initialFocusRef: summaryRef });
  const context = useMemo(() => (show ? collectBugContext() : null), [show]);

  useEffect(() => {
    if (!show) return;
    setForm(EMPTY);
    setSubmitting(false);
    setError('');
    setFallbackUrl('');
  }, [show]);

  const preview = useMemo(() => prepareBugReport({
    ...form,
    prompt,
    enhanced,
    libraryItem,
    context: context || {},
  }, redactReportField), [context, enhanced, form, libraryItem, prompt]);

  if (!show) return null;

  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setFallbackUrl('');
    setSubmitting(true);
    try {
      const result = await submitBugReport({
        ...form,
        prompt,
        enhanced,
        libraryItem,
        context,
      }, {
        shell: detectBugReportShell(),
        locationOrigin: typeof window !== 'undefined' ? window.location.origin : '',
      });
      if (result.fallback) {
        const opened = typeof window !== 'undefined'
          ? window.open(result.url, '_blank', 'noopener,noreferrer')
          : null;
        if (opened) {
          notify?.('Opened a GitHub issue draft. You still choose whether to submit it.');
          onClose();
        } else {
          setFallbackUrl(result.url);
          setError('The hosted reporter is unavailable. Use the GitHub issue draft below.');
        }
        return;
      }
      notify?.(result.url ? 'Bug report filed on GitHub.' : 'Bug report filed.');
      onClose();
    } catch (caught) {
      setError(caught?.message || 'Bug report failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={`fixed inset-0 z-[90] flex items-center justify-center p-4 ${m.modalBg || ''}`} onClick={onClose}>
      <div
        ref={dialogRef}
        className={`pl-modal-panel ${m.modal || ''} border rounded-xl p-4 sm:p-5 w-full max-w-lg max-h-[90vh] overflow-y-auto flex flex-col gap-3`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="bug-report-title"
        tabIndex={-1}
        data-testid="bug-report-dialog"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="bug-report-title" className={`font-bold text-base ${m.text || ''}`}>Report a problem</h2>
            <p className={`text-xs mt-1 ${m.textMuted || m.textSub || ''}`}>
              Summary, steps, and any optional content are checked for keys and other sensitive patterns before they leave this app.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close bug report" className={`min-h-11 min-w-11 rounded-lg px-2 ${m.textSub || ''}`}>Close</button>
        </div>
        <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
          <label className="flex flex-col gap-1.5">
            <span className={`text-xs font-semibold uppercase tracking-wider ${m.textSub || ''}`}>Summary</span>
            <input
              ref={summaryRef}
              className={fieldClass(m)}
              value={form.summary}
              onChange={(event) => update('summary', event.target.value)}
              placeholder="What went wrong, in one line"
              required
              maxLength={160}
              name="summary"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={`text-xs font-semibold uppercase tracking-wider ${m.textSub || ''}`}>Steps</span>
            <textarea
              className={`${fieldClass(m)} min-h-24 resize-y`}
              value={form.steps}
              onChange={(event) => update('steps', event.target.value)}
              placeholder="What you did, and what you expected"
              required
              maxLength={4000}
              name="steps"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={`text-xs font-semibold uppercase tracking-wider ${m.textSub || ''}`}>Email <span className="font-normal normal-case tracking-normal">(optional)</span></span>
            <input
              className={fieldClass(m)}
              type="email"
              value={form.email}
              onChange={(event) => update('email', event.target.value)}
              placeholder="Only if you want a reply"
              maxLength={160}
              autoComplete="email"
              name="email"
            />
          </label>
          <div className={`rounded-lg border px-3 py-2 text-xs ${m.border || ''} ${m.surface || ''}`}>
            <p className={`font-semibold ${m.text || ''}`}>Sent with every report</p>
            <dl className={`mt-1 grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-2 gap-y-1 ${m.textMuted || m.textSub || ''}`}>
              <dt>App version</dt><dd className="break-all">{preview.context.appVersion || '—'}</dd>
              <dt>Shell</dt><dd className="break-all">{preview.context.shell || '—'}</dd>
              <dt>Browser</dt><dd className="break-all">{preview.context.browser || '—'}</dd>
              <dt>Route</dt><dd className="break-all">{preview.context.route || '—'}</dd>
            </dl>
          </div>
          <label className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${m.border || ''} ${m.textBody || m.text || ''}`}>
            <input
              type="checkbox"
              className="mt-1 accent-violet-500"
              checked={form.includeSensitive}
              onChange={(event) => update('includeSensitive', event.target.checked)}
            />
            <span>
              Include the current prompt and the open library item
              <span className={`block text-xs mt-0.5 ${m.textMuted || m.textSub || ''}`}>
                Off unless you tick this. An email typed in the steps is removed. The contact field above is the address that is sent.
              </span>
            </span>
          </label>
          {form.includeSensitive && (
            <div>
              <p className={`text-xs font-semibold ${m.textSub || ''}`}>This is exactly what will be added</p>
              <pre
                data-testid="bug-report-preview"
                className={`mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border p-2 text-xs ${m.border || ''} ${m.codeBlock || m.surface || ''}`}
              >{JSON.stringify(preview.attachment, null, 2)}</pre>
            </div>
          )}
          <div aria-hidden="true" className="h-0 overflow-hidden">
            <label>
              Leave blank
              <input
                tabIndex={-1}
                autoComplete="off"
                name="hp_company"
                value={form.website}
                onChange={(event) => update('website', event.target.value)}
                className="h-0 w-0 border-0 p-0"
              />
            </label>
          </div>
          {error && <p role="alert" className="rounded-lg border border-red-400/40 bg-red-950/20 px-3 py-2 text-sm text-red-300">{error}</p>}
          {fallbackUrl && (
            <a href={fallbackUrl} target="_blank" rel="noopener noreferrer" className="text-sm underline break-all">Open the GitHub issue draft</a>
          )}
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} className={`ui-control min-h-11 px-3 py-2 rounded-lg text-xs font-semibold ${m.btn || ''} ${m.textBody || ''}`}>Cancel</button>
            <button type="submit" disabled={submitting} className="ui-control min-h-11 px-3 py-2 rounded-lg text-xs font-semibold bg-violet-600 text-white disabled:opacity-50">
              {submitting ? 'Sending…' : 'Send report'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function BugReportHost(props) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(BUG_REPORT_EVENT, show);
    return () => window.removeEventListener(BUG_REPORT_EVENT, show);
  }, []);
  return <BugReportModal show={open} onClose={() => setOpen(false)} {...props} />;
}
