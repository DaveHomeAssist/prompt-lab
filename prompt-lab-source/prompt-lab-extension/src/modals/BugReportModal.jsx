import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import useDialogA11y, { openAfterDialogCloses } from '../hooks/useDialogA11y.js';
import { BUILD_REVISION } from '../buildIdentity.js';
import { copyTextToClipboard } from '../lib/copyText.js';
import { openProblemReport } from '../lib/diagnostics.js';
import { FEEDBACK_TYPES, buildFeedbackEntry } from '../lib/feedbackEntries.js';
import { appendToFeedbackNote } from '../lib/feedbackNote.js';
import { viewLabel } from '../lib/navigationRegistry.js';
import { BUG_REPORT_EVENT } from '../lib/openFeedback.js';
import { attachableError, latestShownError } from '../lib/shownErrors.js';
import {
  collectBugContext,
  detectBugReportShell,
  redactReportField,
  submitBugReport,
} from '../lib/bugReporter.js';
import { prepareBugReport } from '../../../shared/bugReportText.js';

const EMPTY = Object.freeze({
  type: 'bug',
  summary: '',
  steps: '',
  email: '',
  includeSensitive: false,
  website: '',
});

function fieldClass(m) {
  return `w-full rounded-lg border px-3 py-2 text-sm ${m.input || ''} ${m.text || ''} focus:outline-none focus:border-violet-500`;
}

// One dialog for feedback. Both types can be kept on this device (a Scratch
// note, or copied as Markdown). Only a bug can also be sent, from its own
// section, through lib/bugReporter.js.
export default function BugReportModal({
  show,
  onClose,
  m,
  colorMode = 'dark',
  notify,
  view = null,
  prompt = '',
  enhanced = '',
  libraryItem = null,
}) {
  const [form, setForm] = useState(EMPTY);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [fallbackUrl, setFallbackUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [local, setLocal] = useState({ error: '', status: '', manualCopy: '' });
  const summaryRef = useRef(null);
  const savingRef = useRef(false);
  const failedEntryRef = useRef('');
  // A note save finishes in moments. Closing during it could lose the text if
  // the save then failed.
  const close = () => { if (!savingRef.current) onClose(); };
  const dialogRef = useDialogA11y({ open: show, onClose: close, initialFocusRef: summaryRef });
  const context = useMemo(() => (show ? collectBugContext() : null), [show]);
  // What was on screen when the dialog opened. Prompt text is passed only so
  // an error that quotes it can be left out.
  const localContext = useMemo(() => (show ? {
    appVersion: context.appVersion,
    revision: BUILD_REVISION,
    shell: context.shell,
    view: view ? viewLabel(view.primaryView, view.workspaceView, view.runsView) : context.route,
    error: attachableError(latestShownError(), [
      prompt, enhanced, libraryItem?.original, libraryItem?.enhanced,
    ]),
    // Fixed while the dialog is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  } : {}), [show]);

  // Before the dialog is painted. Later would wipe text typed straight away.
  useLayoutEffect(() => {
    if (!show) return;
    setForm(EMPTY);
    setSubmitting(false);
    setError('');
    setFallbackUrl('');
    setSaving(false);
    setLocal({ error: '', status: '', manualCopy: '' });
    savingRef.current = false;
    failedEntryRef.current = '';
  }, [show]);

  const preview = useMemo(() => prepareBugReport({
    ...form,
    prompt,
    enhanced,
    libraryItem,
    context: context || {},
  }, redactReportField), [context, enhanced, form, libraryItem, prompt]);

  if (!show) return null;

  const isBug = form.type === 'bug';
  const errorClass = colorMode === 'light'
    ? 'rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800'
    : 'rounded-lg border border-red-400/40 bg-red-950/20 px-3 py-2 text-sm text-red-300';

  const update = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setLocal({ error: '', status: '', manualCopy: '' });
  };

  const buildLocalEntry = () => {
    if (!form.summary.trim() && !form.steps.trim()) {
      setLocal({ error: 'Write a summary or some details first.', status: '', manualCopy: '' });
      summaryRef.current?.focus();
      return '';
    }
    return buildFeedbackEntry({
      type: form.type, summary: form.summary, details: form.steps, context: localContext, error: localContext.error,
    });
  };

  const handleAppend = async () => {
    if (savingRef.current) return;
    const entry = buildLocalEntry();
    if (!entry) return;
    savingRef.current = true;
    setSaving(true);
    setLocal({ error: '', status: '', manualCopy: '' });
    let result;
    try {
      result = await appendToFeedbackNote(entry, { replaces: failedEntryRef.current });
    } catch {
      result = { ok: false, message: 'Your feedback was not saved. Your text is still here. Try again, or copy it as Markdown.' };
    }
    savingRef.current = false;
    setSaving(false);
    if (!result.ok) {
      failedEntryRef.current = entry;
      setLocal({ error: result.message, status: '', manualCopy: '' });
      return;
    }
    notify?.(`Added to ${result.noteName} in Scratch.`);
    onClose();
  };

  const handleCopy = async () => {
    const entry = buildLocalEntry();
    if (!entry) return;
    try {
      await copyTextToClipboard(entry);
      setLocal({ error: '', status: 'Copied as Markdown.', manualCopy: '' });
    } catch {
      setLocal({ error: 'Copy failed. Select the text below and copy it yourself.', status: '', manualCopy: entry });
    }
  };

  const handleDiagnostics = () => {
    const description = [form.summary, form.steps].map((value) => value.trim()).filter(Boolean).join('\n\n');
    close();
    openAfterDialogCloses(() => openProblemReport(description));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!isBug) return;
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

  const labelClass = `text-xs font-semibold uppercase tracking-wider ${m.textSub || ''}`;
  const secondaryButton = `ui-control pl-secondary-button min-h-11 px-3 py-2 rounded-lg text-xs font-semibold disabled:opacity-50 ${m.btn || ''} ${m.textBody || ''}`;

  return (
    <div className={`fixed inset-0 z-[90] flex items-center justify-center p-4 ${m.modalBg || ''}`} onClick={close}>
      <div
        ref={dialogRef}
        className={`pl-modal-panel ${m.modal || ''} border rounded-xl p-4 sm:p-5 w-full max-w-lg max-h-[90vh] overflow-y-auto flex flex-col gap-3`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="bug-report-title"
        tabIndex={-1}
        data-testid="bug-report-dialog"
        onClick={(event) => event.stopPropagation()}
        // App shortcuts act on the prompt or note behind this dialog, and one
        // of them runs the prompt. None of them apply to text typed here.
        onKeyDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="bug-report-title" className={`font-bold text-base ${m.text || ''}`}>{isBug ? 'Report a problem' : 'Request a feature'}</h2>
          <button type="button" onClick={close} className={`min-h-11 min-w-11 rounded-lg px-2 ${m.textSub || ''}`}>Close</button>
        </div>
        <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
          <fieldset>
            <legend className={labelClass}>Type</legend>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              {Object.entries(FEEDBACK_TYPES).map(([id, label]) => (
                <label key={id} className={`flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 text-sm ${form.type === id ? 'border-violet-500' : m.border || ''} ${m.textBody || m.text || ''}`}>
                  <input type="radio" name="feedback-type" value={id} className="accent-violet-500" checked={form.type === id} onChange={() => update('type', id)} />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex flex-col gap-1.5">
            <span className={labelClass}>Summary</span>
            <input
              ref={summaryRef}
              className={fieldClass(m)}
              value={form.summary}
              onChange={(event) => update('summary', event.target.value)}
              // This field is shared with the local actions, so Enter must not send.
              onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault(); }}
              placeholder={isBug ? 'What went wrong, in one line' : 'What you want, in one line'}
              required={isBug}
              maxLength={160}
              name="summary"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={labelClass}>{isBug ? 'Steps' : 'Details'}</span>
            <textarea
              className={`${fieldClass(m)} min-h-24 resize-y`}
              value={form.steps}
              onChange={(event) => update('steps', event.target.value)}
              placeholder={isBug ? 'What you did, and what you expected' : 'What it would help you do'}
              required={isBug}
              maxLength={4000}
              name="steps"
            />
          </label>
          <section aria-labelledby="feedback-local-title" className={`flex flex-col gap-2 rounded-lg border p-3 ${m.border || ''}`}>
            <h3 id="feedback-local-title" className={`text-sm font-semibold ${m.text || ''}`}>Keep on this device</h3>
            <p className={`text-xs ${m.textMuted || m.textSub || ''}`}>Nothing is sent. Your words are kept as you typed them, with the time and these details:</p>
            <ul data-testid="feedback-context" className={`flex flex-col gap-1 text-xs [overflow-wrap:anywhere] ${m.textBody || m.text || ''}`}>
              <li>{`Version ${localContext.appVersion}, build ${localContext.revision}, ${localContext.shell}, ${localContext.view} view`}</li>
              {isBug && localContext.error && <li>{`Error shown: ${localContext.error}`}</li>}
            </ul>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" disabled={saving} onClick={handleAppend} className="ui-control pl-primary-button min-h-11 px-3 py-2 rounded-lg text-xs font-semibold disabled:opacity-50">
                {saving ? 'Saving…' : 'Add to feedback note'}
              </button>
              <button type="button" disabled={saving} onClick={handleCopy} className={secondaryButton}>Copy as Markdown</button>
              {isBug && <button type="button" disabled={saving} data-testid="open-diagnostic-report" onClick={handleDiagnostics} className={`min-h-11 px-2 text-xs underline ${m.textSub || ''}`}>Open diagnostic report</button>}
            </div>
            <p role="status" className={`text-xs ${local.status ? '' : 'sr-only'} ${m.text || ''}`}>{local.status}</p>
            {local.error && <p role="alert" className={errorClass}>{local.error}</p>}
            {local.manualCopy && (
              <textarea readOnly rows={6} aria-label="Feedback as Markdown" value={local.manualCopy} onFocus={(event) => event.target.select()} className={`${fieldClass(m)} font-mono text-xs`} />
            )}
          </section>
          {isBug && (
            <section aria-labelledby="feedback-send-title" className={`flex flex-col gap-3 rounded-lg border p-3 ${m.border || ''}`}>
              <div>
                <h3 id="feedback-send-title" className={`text-sm font-semibold ${m.text || ''}`}>Send to Prompt Lab</h3>
                <p className={`text-xs mt-1 ${m.textMuted || m.textSub || ''}`}>
                  Summary, steps, and any optional content are checked for keys and other sensitive patterns before they leave this app.
                </p>
              </div>
              <label className="flex flex-col gap-1.5">
                <span className={labelClass}>Email <span className="font-normal normal-case tracking-normal">(optional)</span></span>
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
              <div className="text-xs">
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
              {error && <p role="alert" className={errorClass}>{error}</p>}
              {fallbackUrl && (
                <a href={fallbackUrl} target="_blank" rel="noopener noreferrer" className="text-sm underline break-all">Open the GitHub issue draft</a>
              )}
              <div className="flex items-center justify-end gap-2">
                <button type="button" onClick={close} className={`ui-control min-h-11 px-3 py-2 rounded-lg text-xs font-semibold ${m.btn || ''} ${m.textBody || ''}`}>Cancel</button>
                <button type="submit" disabled={submitting} className="ui-control min-h-11 px-3 py-2 rounded-lg text-xs font-semibold bg-violet-600 text-white disabled:opacity-50">
                  {submitting ? 'Sending…' : 'Send report'}
                </button>
              </div>
            </section>
          )}
        </form>
      </div>
    </div>
  );
}

export function BugReportHost(props) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = (event) => { event.preventDefault(); setOpen(true); };
    window.addEventListener(BUG_REPORT_EVENT, show);
    return () => window.removeEventListener(BUG_REPORT_EVENT, show);
  }, []);
  return <BugReportModal show={open} onClose={() => setOpen(false)} {...props} />;
}
