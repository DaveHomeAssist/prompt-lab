import { useEffect, useMemo, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  acceptedAutoSortRows, entryExcerpt, localAutoSortPlan, mergeOrganization, parseOrganizationReply,
} from './lib/libraryAutoSort.js';
import { buildOrganizationPayload, providerConfigured, requestModelText } from './lib/modelAssist.js';
import { callModel } from './api.js';

function askExtensionProviders() {
  if (typeof chrome === 'undefined' || typeof chrome.runtime?.sendMessage !== 'function') return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value || null);
    };
    const timer = setTimeout(() => finish(null), 800);
    try {
      const result = chrome.runtime.sendMessage({ type: 'GET_PROVIDER_SETTINGS' }, (response) => finish(response));
      if (result && typeof result.then === 'function') result.then((response) => finish(response), () => finish(null));
    } catch {
      finish(null);
    }
  });
}

async function modelAvailable() {
  if (providerConfigured()) return true;
  try {
    if (import.meta.env?.VITE_WEB_MODE === 'true') return true;
    const response = await askExtensionProviders();
    return Array.isArray(response?.providers) && response.providers.length > 0;
  } catch {
    return false;
  }
}

export default function LibraryAutoSortDialog({ entries, onClose, onApply }) {
  const localPlan = useMemo(() => localAutoSortPlan(entries), [entries]);
  const [plan, setPlan] = useState(localPlan);
  const [status, setStatus] = useState('Using the local organizer.');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dialogRef = useRef(null);
  useEffect(() => { setPlan(localPlan); }, [localPlan]);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    try { if (!dialog.open) dialog.showModal(); }
    catch { dialog.setAttribute('open', ''); }
    return () => { if (typeof dialog.close === 'function' && dialog.open) dialog.close(); };
  }, []);
  useEffect(() => {
    let cancelled = false;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    (async () => {
      if (!await modelAvailable()) {
        if (!cancelled) setStatus('No provider is configured, so this plan stays on this device.');
        return;
      }
      if (!cancelled) setStatus('Asking your configured model. The local plan is already shown.');
      try {
        const items = entries.slice(0, 40).map((entry) => ({
          id: entry.id, title: entry.title || '', excerpt: entryExcerpt(entry, 360), tags: entry.tags || [], collection: entry.collection || '',
        }));
        const result = await requestModelText({
          payload: buildOrganizationPayload(items), callModel, signal: controller?.signal,
        });
        const modelRows = parseOrganizationReply(result.text, entries.map((entry) => entry.id));
        if (cancelled) return;
        if (!modelRows.length) {
          setStatus('The model did not return a plan. These suggestions are local.');
          return;
        }
        setPlan(mergeOrganization(localPlan, modelRows));
        setStatus(result.redacted
          ? 'Model suggestions are ready. Sensitive text was redacted before it was sent.'
          : 'Model suggestions are ready. Nothing changes until you apply.');
      } catch {
        if (!cancelled) setStatus('The model could not be reached. These suggestions are local.');
      }
    })();
    return () => { cancelled = true; controller?.abort(); };
  }, [entries, localPlan]);
  const toggle = (id, field) => setPlan((current) => current.map((row) => (row.id === id ? { ...row, [field]: !row[field] } : row)));
  const accepted = acceptedAutoSortRows(plan);
  const apply = async () => {
    setBusy(true); setError('');
    try {
      const result = await onApply(accepted);
      if (result?.ok === false) {
        setError(result.reason === 'stale'
          ? 'The library changed before these suggestions were saved. Review the plan and try again.'
          : 'Auto-sort was not saved. Your prompts are unchanged and this plan is still here.');
        return;
      }
      onClose();
    } finally { setBusy(false); }
  };
  return createPortal(<dialog ref={dialogRef} className="pl-org-dialog" aria-labelledby="auto-sort-title" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
    <form method="dialog" onSubmit={(event) => { event.preventDefault(); apply(); }}>
      <header>
        <div><p className="pl-eyebrow">Library</p><h2 id="auto-sort-title">Auto-sort</h2></div>
        <button type="button" onClick={onClose} disabled={busy}>Close</button>
      </header>
      <p role="status">{status}</p>
      <div className="pl-org-plan" data-testid="auto-sort-plan">
        {plan.map((row) => <article key={row.id} className="pl-org-row">
          <strong>{row.title}</strong>
          <small>{row.source === 'model' ? 'Model' : 'Local'}</small>
          <label><input type="checkbox" checked={Boolean(row.applyCollection)} onChange={() => toggle(row.id, 'applyCollection')} /> Collection: {row.collection || 'None'} → {row.suggestedCollection}</label>
          <label><input type="checkbox" checked={Boolean(row.applyTags)} disabled={!row.addTags?.length} onChange={() => toggle(row.id, 'applyTags')} /> Add tags: {row.addTags?.length ? row.addTags.join(', ') : 'None'}</label>
          <label><input type="checkbox" checked={Boolean(row.applyTitle)} disabled={!row.suggestedTitle} onChange={() => toggle(row.id, 'applyTitle')} /> Title: {row.suggestedTitle || 'Keep current title'}</label>
        </article>)}
        {plan.length === 0 && <p>Nothing in this view to organize.</p>}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="pl-org-actions">
        <button type="button" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="submit" disabled={busy || accepted.length === 0}>{busy ? 'Saving…' : `Apply ${accepted.length}`}</button>
      </div>
    </form>
  </dialog>, document.body);
}
