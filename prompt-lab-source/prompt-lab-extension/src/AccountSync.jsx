// Account sync UI (docs/ACCOUNT_SYNC_DESIGN.md): a one-line status bar under
// the header and a details dialog with conflict copies, the "different
// account on this device" block, the sign-in prompt and sign-out. Renders
// nothing unless the build turns sync on (VITE_PL_ACCOUNT_SYNC=on).
import { useEffect, useRef, useState } from 'react';
import { describeConflictCopy } from './lib/sync/syncConflicts.js';

export const SIGN_IN_URL = 'https://promptlab.tools/app/';

const ago = (at, now = Date.now()) => {
  if (!at) return '';
  const minutes = Math.floor((now - at) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.floor(hours / 24)} d ago`;
};

/** User-facing wording for a sync state. tone: ok | busy | warn | blocked | idle */
export function describeSyncStatus(sync, now = Date.now()) {
  const pending = Number(sync?.pending) || 0;
  const queued = pending ? ` ${pending} ${pending === 1 ? 'change' : 'changes'} waiting.` : '';
  if (sync?.queueCorrupt) {
    return { tone: 'blocked', label: 'Sync hit a problem', detail: 'Pending changes could not be read' };
  }
  switch (sync?.status) {
    case 'signed-out':
      return sync.needsReopen
        ? { tone: 'idle', label: 'Signed in on promptlab.tools?', detail: 'Close and reopen this panel to start syncing.' }
        : { tone: 'idle', label: 'Sync is off on this device', detail: 'Sign in to keep your Library on every device.' };
    case 'syncing': return { tone: 'busy', label: 'Syncing…', detail: 'Your Library stays usable while it syncs.' };
    case 'synced': return { tone: 'ok', label: `Synced${sync.at ? ` ${ago(sync.at, now)}` : ''}`, detail: pending ? queued.trim() : 'Your Library is up to date on this account.' };
    case 'offline': return { tone: 'warn', label: 'Offline', detail: `Changes are saved on this device and sync when you are back online.${queued}` };
    case 'throttled': return { tone: 'warn', label: 'Sync is busy', detail: `Retrying shortly.${queued}` };
    case 'paused': return { tone: 'warn', label: 'Sync is paused', detail: `Prompt Lab paused sync for everyone. Your Library is safe on this device.${queued}` };
    case 'quota': return { tone: 'blocked', label: 'Synced Library is full', detail: 'New changes stay on this device. Delete prompts or conflict copies to free space.' };
    case 'auth': return { tone: 'blocked', label: 'Sign in again to sync', detail: `Your session ended. Nothing on this device was removed.${queued}` };
    case 'owner-mismatch': return { tone: 'blocked', label: 'Different account on this device', detail: 'This Library is linked to another Prompt Lab account, so sync is off here.' };
    case 'kept-separate': return { tone: 'idle', label: 'Libraries kept separate', detail: 'This device\'s Library is not merged with this account.' };
    case 'uploads-suspended': return { tone: 'idle', label: 'Uploads are off', detail: 'Synced data for this account was deleted. This device\'s Library stays here and is not uploaded.' };
    case 'error': return { tone: 'warn', label: 'Sync hit a problem', detail: `It will try again.${queued}` };
    default: return { tone: 'idle', label: 'Sync is off', detail: '' };
  }
}

const DOT = { ok: 'bg-emerald-500', busy: 'bg-sky-400 animate-pulse', warn: 'bg-amber-400', blocked: 'bg-red-500', idle: 'bg-slate-400' };

function openSignIn(onSignIn) {
  if (onSignIn) { onSignIn(); return; }
  try { window.open(SIGN_IN_URL, '_blank', 'noopener'); } catch { /* popup blocked: the link is in the dialog too */ }
}

export function AccountSyncBar({ sync, m, onOpen, onSignIn }) {
  if (!sync?.enabled) return null;
  const view = describeSyncStatus(sync);
  const signedOut = sync.status === 'signed-out';
  // Copies kept since the user last opened the list (falls back to this sync's count).
  const unseen = sync.signedIn && sync.status !== 'owner-mismatch' ? Number(sync.unseenConflicts ?? sync.conflicts) || 0 : 0;
  return (
    <div data-testid="account-sync-bar" data-sync-status={sync.status} className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-1.5 text-xs ${m.surface} ${m.border}`} role="status" aria-live="polite">
      <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${DOT[view.tone]}`} aria-hidden="true" />
      <span className="font-medium">{view.label}</span>
      {['warn', 'blocked'].includes(view.tone) && view.detail && <span className={`hidden sm:inline ${m.textSub}`}>{view.detail}</span>}
      {unseen > 0 && (
        <button type="button" data-testid="sync-conflicts-link" className={`ui-control rounded px-1 font-medium text-orange-600 underline underline-offset-2 hover:text-orange-400`}
          onClick={() => onOpen?.('conflicts')} aria-haspopup="dialog" title="Open the conflict copies kept from edits made on two devices">
          {unseen} conflict {unseen === 1 ? 'copy' : 'copies'}
        </button>
      )}
      {sync.tooLarge > 0 && <span className={m.textSub}>{sync.tooLarge} too large to sync, kept on this device</span>}
      <span className="ml-auto flex items-center gap-2">
        {signedOut && !sync.needsReopen && (
          <button type="button" disabled={sync.signInPending} className="ui-control rounded-md bg-orange-600 px-2.5 py-1 font-medium text-white hover:bg-orange-500" onClick={() => openSignIn(onSignIn)}>{sync.signInPending ? 'Waiting for sign-in…' : 'Sign in to sync'}</button>
        )}
        <button type="button" className={`ui-control rounded-md border px-2.5 py-1 ${m.border} ${m.btn}`} onClick={() => onOpen?.()} aria-haspopup="dialog">Sync details</button>
      </span>
      {sync.signInError && <span role="alert">{sync.signInError}</span>}
    </div>
  );
}

function ConflictCopies({ sync, m }) {
  const [state, setState] = useState({ loading: true, rows: [], error: '' });
  const [restored, setRestored] = useState(() => new Set());
  useEffect(() => {
    let live = true;
    if (!sync.listConflicts || !sync.signedIn || sync.status === 'owner-mismatch') { setState({ loading: false, rows: [], error: '' }); return undefined; }
    sync.listConflicts()
      .then((rows) => { if (live) { setState({ loading: false, rows, error: '' }); sync.markConflictsSeen?.(); } })
      .catch(() => { if (live) setState({ loading: false, rows: [], error: 'Could not load conflict copies right now. Try again in a minute.' }); });
    return () => { live = false; };
  }, [sync.listConflicts, sync.signedIn, sync.status]);
  if (state.loading) return <p className={`text-sm ${m.textSub}`}>Loading conflict copies…</p>;
  if (state.error) return <p className={`text-sm ${m.textSub}`}>{state.error}</p>;
  if (!state.rows.length) return <p className={`text-sm ${m.textSub}`}>No conflict copies. When two devices edit the same prompt, the newer edit wins and the other one is kept here.</p>;
  return (
    <ul className="flex max-h-64 flex-col gap-2 overflow-y-auto" data-testid="sync-conflict-list">
      {state.rows.map((row) => {
        const info = describeConflictCopy(row);
        const done = row.restored || restored.has(String(row.id));
        return (
          <li key={row.id} className={`rounded-lg border p-3 ${m.border}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{info.title}</p>
                {info.detail && <p className={`mt-0.5 line-clamp-2 text-xs ${m.textSub}`}>{info.detail}</p>}
                <p className={`mt-1 text-[11px] ${m.textMuted}`}>Kept {row.created_at ? new Date(row.created_at).toLocaleString() : ''}</p>
              </div>
              {info.restorable && (
                <button
                  type="button"
                  disabled={done}
                  className={`ui-control shrink-0 rounded-md border px-2.5 py-1 text-xs ${m.border} ${m.btn} disabled:opacity-60`}
                  onClick={() => { sync.restoreConflict?.(row); setRestored((prev) => new Set(prev).add(String(row.id))); }}
                >{done ? 'Restored' : 'Restore this copy'}</button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function AccountSyncPanel({ sync, m, open, focus, onClose, onSignOut, onSignIn }) {
  const closeRef = useRef(null);
  const conflictsRef = useRef(null);
  const deleteConfirmRef = useRef(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const keptSeparate = sync?.status === 'kept-separate' || sync?.keptSeparate;
  useEffect(() => {
    if (!open) return undefined;
    // Opened from the "N conflict copies" link: go straight to the list.
    if (confirmDelete) deleteConfirmRef.current?.focus();
    else if (focus === 'conflicts' && conflictsRef.current) {
      conflictsRef.current.scrollIntoView?.({ block: 'start' });
      conflictsRef.current.focus();
    } else closeRef.current?.focus();
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      if (confirmDelete) { setConfirmDelete(false); return; }
      onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, focus, onClose, confirmDelete]);
  if (!open || !sync?.enabled) return null;
  const view = describeSyncStatus(sync);
  const mismatch = sync.status === 'owner-mismatch';
  return (
    <div className={`fixed inset-0 z-[90] flex items-end justify-center p-0 sm:items-center sm:p-4 ${m.modalBg}`} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose?.(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="account-sync-title" data-testid="account-sync-panel" className={`flex max-h-[90vh] w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-t-2xl border p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl ${m.modal} ${m.text}`}>
        <header className="flex items-start justify-between gap-3">
          <div>
            <h2 id="account-sync-title" className="text-base font-semibold">Library sync</h2>
            <p className={`mt-1 flex items-center gap-2 text-sm ${m.textSub}`}><span className={`inline-block h-2 w-2 rounded-full ${DOT[view.tone]}`} aria-hidden="true" />{view.label}. {view.detail}</p>
          </div>
          <button ref={closeRef} type="button" className={`ui-control rounded-md border px-2.5 py-1 text-sm ${m.border} ${m.btn}`} onClick={onClose}>Close</button>
        </header>

        {mismatch && !keptSeparate && (
          <div role="alert" data-testid="sync-owner-mismatch" className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm">
            <p className="font-medium">This device's Library belongs to a different account</p>
            <p className="mt-1">It was first synced with another Prompt Lab account. To keep the two accounts' prompts apart, nothing is uploaded or merged while you are signed in as this account. Your prompts on this device are untouched.</p>
            <p className="mt-1">To sync this Library, sign out and sign back in with the account that first synced it.</p>
            <button
              type="button"
              className={`ui-control mt-3 rounded-md border px-2.5 py-1 text-sm ${m.border} ${m.btn}`}
              onClick={() => sync.keepSeparate?.()}
            >Keep separate</button>
          </div>
        )}

        {keptSeparate && (
          <div data-testid="sync-kept-separate" className={`rounded-lg border p-3 text-sm ${m.border}`}>
            <p className="font-medium">Libraries kept separate</p>
            <p className="mt-1">This device's Library stays here. The signed-in account's synced Library is not merged in, and nothing on this device is uploaded.</p>
          </div>
        )}

        {sync.status === 'signed-out' && (
          <div data-testid="sync-sign-in" className={`rounded-lg border p-3 text-sm ${m.border}`}>
            <p className="font-medium">Sign in to sync your Library</p>
            <p className={`mt-1 ${m.textSub}`}>Prompts, collections and folders follow your account to the web app, the extension and the desktop app. Prompts already on this device stay and are merged in the first time you sign in.</p>
            {sync.needsReopen
              ? <p className="mt-2">Signed in on promptlab.tools already? Close and reopen this panel.</p>
              : <button type="button" disabled={sync.signInPending} className="ui-control mt-3 rounded-md bg-orange-600 px-3 py-1.5 font-medium text-white hover:bg-orange-500" onClick={() => openSignIn(onSignIn)}>{sync.signInPending ? 'Waiting for sign-in…' : 'Sign in'}</button>}
            {sync.signInError && <p role="alert" className="mt-2">{sync.signInError}</p>}
          </div>
        )}

        {sync.signedIn && !mismatch && (
          <section aria-labelledby="sync-conflicts-title" className="flex flex-col gap-2">
            <h3 id="sync-conflicts-title" ref={conflictsRef} tabIndex={-1} className="text-sm font-semibold outline-none">Conflict copies</h3>
            <ConflictCopies sync={sync} m={m} />
          </section>
        )}

        <p className={`text-xs ${m.textMuted}`}>Synced: prompts, trash, collections, folders, loaded packs and project profiles. Not synced: runs, evaluations, Scratch, provider keys and settings.</p>

        {sync.signedIn && (
          <section aria-labelledby="sync-account-data-title" className="flex flex-col gap-2">
            <h3 id="sync-account-data-title" className="text-sm font-semibold">This account</h3>
            <p className={`text-xs ${m.textSub}`}>Export downloads the Library synced to the account you are signed in as. Delete removes only that account's synced rows. Prompts on this device stay, and this device stops uploading them.</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={exporting}
                className={`ui-control rounded-md border px-2.5 py-1 text-sm ${m.border} ${m.btn} disabled:opacity-60`}
                onClick={async () => {
                  setExportError('');
                  setExporting(true);
                  try { await sync.exportSyncedLibrary?.(); }
                  catch (error) { setExportError(String(error?.message || 'Could not export the synced Library.').slice(0, 200)); }
                  finally { setExporting(false); }
                }}
              >{exporting ? 'Exporting…' : 'Export synced Library'}</button>
              <button
                type="button"
                className={`ui-control rounded-md border px-2.5 py-1 text-sm ${m.border} ${m.btn}`}
                onClick={() => { setDeleted(false); setDeleteError(''); setConfirmDelete(true); }}
              >Delete my synced data</button>
            </div>
            {exportError && <p role="alert" className="text-sm text-red-500">{exportError}</p>}
            {deleted && <p className={`text-sm ${m.textSub}`}>Synced data for this account was deleted. This device's Library was not changed, and it will not be uploaded again from this device.</p>}
            {deleteError && <p role="alert" className="text-sm text-red-500">{deleteError}</p>}
          </section>
        )}

        {confirmDelete && (
          <div ref={deleteConfirmRef} tabIndex={-1} role="alertdialog" aria-modal="true" aria-labelledby="sync-delete-title" data-testid="sync-delete-confirm" className={`rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm`}>
            <p id="sync-delete-title" className="font-medium">Delete synced data?</p>
            <p className="mt-1">This deletes the synced Library for the account you are signed in as, including prompts, trash, collections, folders, loaded packs, project profiles and conflict copies. This device's Library stays here and will not be uploaded again. Other signed-in devices also stop uploading until sync is turned back on for the account. This cannot be undone.</p>
            <div className="mt-3 flex gap-2">
              <button type="button" className={`ui-control rounded-md border px-2.5 py-1 ${m.border} ${m.btn}`} onClick={() => setConfirmDelete(false)}>Cancel</button>
              <button
                type="button"
                disabled={deleting}
                className="ui-control rounded-md bg-red-600 px-2.5 py-1 font-medium text-white hover:bg-red-500 disabled:opacity-60"
                onClick={async () => {
                  setDeleting(true);
                  setDeleteError('');
                  try {
                    await sync.deleteSyncedData?.();
                    setConfirmDelete(false);
                    setDeleted(true);
                  } catch (error) {
                    setDeleteError(String(error?.message || 'Could not delete synced data.').slice(0, 200));
                  } finally { setDeleting(false); }
                }}
              >{deleting ? 'Deleting…' : 'Delete synced data'}</button>
            </div>
          </div>
        )}

        {sync.signedIn && (
          <footer className={`flex flex-wrap items-center justify-between gap-3 border-t pt-3 ${m.border}`}>
            <p className={`text-xs ${m.textSub}`}>Signing out stops sync. Everything stays on this device.</p>
            <div className="flex gap-2">
              {!mismatch && sync.status !== 'uploads-suspended' && !sync.uploadsSuspended && <button type="button" className={`ui-control rounded-md border px-2.5 py-1 text-sm ${m.border} ${m.btn}`} onClick={() => sync.syncNow?.()}>Sync now</button>}
              {(sync.status === 'uploads-suspended' || sync.uploadsSuspended) && <button type="button" className={`ui-control rounded-md border px-2.5 py-1 text-sm ${m.border} ${m.btn}`} onClick={() => sync.resumeSyncedUploads?.()}>Turn sync back on</button>}
              {onSignOut && <button type="button" className={`ui-control rounded-md border px-2.5 py-1 text-sm ${m.border} ${m.btn}`} onClick={onSignOut}>Sign out, keep local data</button>}
            </div>
          </footer>
        )}
      </section>
    </div>
  );
}
