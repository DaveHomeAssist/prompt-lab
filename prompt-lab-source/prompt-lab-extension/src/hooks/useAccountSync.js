// Runs account sync while a user is signed in and the build enables it.
// With VITE_PL_ACCOUNT_SYNC unset (the default) this hook does nothing.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { logWarn } from '../lib/logger.js';
import { notifyLocalWrite, onLocalWrite, saveJson, storageKeys } from '../lib/storage.js';
import { readSyncConfig } from '../lib/sync/syncConfig.js';
import { readAccountAuth, subscribeAccountAuth } from '../lib/sync/accountAuthBridge.js';
import { areUploadsSuspended, createSyncEngine, withSyncLock, forgetUploadsSuspended, isKeptSeparate, rememberKeptSeparate, rememberUploadsSuspended, KEPT_SEPARATE_KEY, UPLOADS_SUSPENDED_KEY } from '../lib/sync/syncEngine.js';
import { createSupabaseTransport, downloadAccountExport, exportAccountData } from '../lib/sync/supabaseTransport.js';
import { backoffDelay } from '../lib/sync/syncQueue.js';
import { openSyncBackupStorage } from '../lib/sync/syncBackupStore.js';
import { addUnseenConflicts, clearUnseenConflicts, readRestoredConflictIds, readUnseenConflicts, restoreConflictCopy } from '../lib/sync/syncConflicts.js';

const IDLE = { status: 'off', pending: 0 };
const LOCAL_DEBOUNCE_MS = 2000;
// Background poll is slow on purpose (free-tier egress, docs/ACCOUNT_SYNC_DESIGN.md);
// local edits, focus, visibility and coming back online sync right away.
const INTERVAL_MS = 5 * 60 * 1000;

export default function useAccountSync({ clerkUser, clerkGetToken, config = readSyncConfig() }) {
  const [syncState, setSyncState] = useState(IDLE);
  // Web passes Clerk props; the extension and desktop publish through the bridge.
  const [bridged, setBridged] = useState(readAccountAuth);
  useEffect(() => (config.enabled ? subscribeAccountAuth(setBridged) : undefined), [config.enabled]);
  const userId = clerkUser?.id || bridged.userId || '';
  // The hosted Library hydrates in a passive effect. Start a fresh signed-in
  // browser empty so its first merge cannot upload the device-only examples.
  const hostedUserId = clerkUser?.id;
  useLayoutEffect(() => {
    if (!config.enabled || !hostedUserId) return;
    try {
      if (window.localStorage.getItem(storageKeys.library) === null) {
        saveJson(storageKeys.library, []);
      }
    } catch (error) {
      logWarn('initialize hosted Library', error);
    }
  }, [config.enabled, hostedUserId]);
  const getToken = clerkUser ? clerkGetToken : bridged.getToken;
  const tokenRef = useRef(getToken);
  tokenRef.current = getToken;
  // Which account the current token getter belongs to. A run started for one
  // account must never send another account's token (#277 review).
  const tokenUserRef = useRef(userId);
  tokenUserRef.current = userId;

  const runRef = useRef(null);
  const transportRef = useRef(null);
  const engineRef = useRef(null);

  useEffect(() => {
    runRef.current = null; transportRef.current = null; engineRef.current = null;
    if (!config.enabled || typeof window === 'undefined') { setSyncState(IDLE); return undefined; }
    // Flag on but nobody signed in on this surface: the UI shows the sign-in prompt.
    if (!userId) { setSyncState({ ...IDLE, status: 'signed-out', needsReopen: Boolean(bridged.needsReopen) }); return undefined; }
    let stopped = false;
    // Bound to this effect's account: after sign-out or an account switch (or
    // cleanup), the in-flight engine gets no token, its requests fail as
    // "auth" and nothing more is read or written under the wrong identity.
    const runUserId = userId;
    const transport = createSupabaseTransport({
      url: config.url,
      publishableKey: config.publishableKey,
      getToken: async () => {
        if (stopped || tokenUserRef.current !== runUserId) return null;
        const token = await tokenRef.current?.();
        return stopped || tokenUserRef.current !== runUserId ? null : token;
      },
    });
    let engineWriting = false;
    const engine = createSyncEngine({
      storage: window.localStorage,
      // The safety snapshot lives in IndexedDB, not in the localStorage quota
      // the Library, session and Scratch saves depend on.
      backupStorage: openSyncBackupStorage(window.localStorage),
      transport,
      userId,
      isCurrent: () => !stopped && tokenUserRef.current === runUserId,
      // Engine writes feed the desktop journal like any other Library write,
      // then the open Library adopts them through its storage-event path.
      notifyWrite: notifyLocalWrite,
    });
    let timer = 0; let failures = 0;
    const run = async () => {
      if (stopped) return;
      window.clearTimeout(timer);
      const exec = async () => {
        engineWriting = true;
        try { return await engine.syncOnce(); } finally { engineWriting = false; }
      };
      const result = await withSyncLock(exec);
      if (stopped) return;
      for (const key of result.written || []) window.dispatchEvent(new StorageEvent('storage', { key }));
      const unseen = result.conflicts > 0 ? addUnseenConflicts(window.localStorage, runUserId, result.conflicts) : readUnseenConflicts(window.localStorage, runUserId);
      const keptSeparate = isKeptSeparate(window.localStorage, runUserId);
      const uploadsSuspended = result.status === 'uploads-suspended' || areUploadsSuspended(window.localStorage, runUserId);
      const status = uploadsSuspended ? 'uploads-suspended' : result.status === 'owner-mismatch' && keptSeparate ? 'kept-separate' : result.status;
      setSyncState({ status, keptSeparate: status === 'kept-separate', uploadsSuspended: status === 'uploads-suspended', pending: status === 'uploads-suspended' ? 0 : result.pending, conflicts: result.conflicts, unseenConflicts: unseen, tooLarge: result.tooLarge || 0, queueCorrupt: Boolean(result.queueCorrupt), error: result.error, at: Date.now(), needsReopen: Boolean(bridged.needsReopen) });
      failures = result.status === 'synced' || result.status === 'owner-mismatch' || status === 'uploads-suspended' ? 0 : failures + 1;
      // Signed out, another account's data on this device, over quota, or this
      // device chose not to upload after deleting synced data: wait instead of retrying.
      if (!['auth', 'owner-mismatch', 'quota', 'uploads-suspended'].includes(status)) {
        timer = window.setTimeout(() => { if (document.visibilityState !== 'hidden') run(); else timer = 0; }, failures ? backoffDelay(failures) : INTERVAL_MS);
      }
    };
    let debounce = 0;
    const stopWrites = onLocalWrite((key) => {
      if (engineWriting || !String(key).startsWith('pl2-') || String(key).startsWith('pl2-sync-')) return;
      window.clearTimeout(debounce);
      debounce = window.setTimeout(run, LOCAL_DEBOUNCE_MS);
    });
    const wake = () => { if (document.visibilityState !== 'hidden') run(); };
    window.addEventListener('focus', wake);
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', wake);
    setSyncState({ status: 'syncing', pending: engine.pendingCount(), unseenConflicts: readUnseenConflicts(window.localStorage, runUserId) });
    runRef.current = run;
    transportRef.current = transport;
    engineRef.current = engine;
    run();
    return () => {
      stopped = true;
      runRef.current = null; transportRef.current = null; engineRef.current = null;
      window.clearTimeout(timer); window.clearTimeout(debounce);
      stopWrites();
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
    };
  }, [config.enabled, config.url, config.publishableKey, userId, bridged.needsReopen]);

  const syncNow = useCallback(() => { runRef.current?.(); }, []);
  // Declines merging this device's Library with the signed-in account. Does not
  // upload, download, or change the Library or the account it already belongs to.
  const keepSeparate = useCallback(() => {
    if (!userId || typeof window === 'undefined') return false;
    rememberKeptSeparate(window.localStorage, userId);
    notifyLocalWrite(KEPT_SEPARATE_KEY);
    setSyncState((prev) => ({ ...prev, status: 'kept-separate', keptSeparate: true }));
    return true;
  }, [userId]);
  // Server deletes only the rows for the token's user id. The body carries no id.
  // Uploads are suspended, and the outbox dropped, before the erase and while
  // the sync lock is held, so an in-flight or following sync cannot put the
  // local Library back on the account. A failed erase lifts the suspension.
  const resumeSyncedUploads = useCallback(async () => {
    const transport = transportRef.current;
    if (!transport?.reenable || !userId || typeof window === 'undefined') throw new Error('Sync is not connected.');
    const result = await transport.reenable();
    if (result?.error) throw new Error(String(result.error).slice(0, 200));
    engineRef.current?.prepareReenable?.();
    forgetUploadsSuspended(window.localStorage, userId);
    notifyLocalWrite(UPLOADS_SUSPENDED_KEY);
    setSyncState((prev) => ({ ...prev, status: 'syncing', uploadsSuspended: false }));
    runRef.current?.();
    return result;
  }, [userId]);
  const deleteSyncedData = useCallback(async () => {
    const transport = transportRef.current;
    if (!transport?.deleteMyData || !userId || typeof window === 'undefined') throw new Error('Sync is not connected.');
    const storage = window.localStorage;
    rememberUploadsSuspended(storage, userId);
    notifyLocalWrite(UPLOADS_SUSPENDED_KEY);
    const erase = async () => {
      engineRef.current?.suspendUploads?.();
      const result = await transport.deleteMyData();
      if (result?.error) throw new Error(String(result.error).slice(0, 200));
      return result;
    };
    try {
      const result = await withSyncLock(erase);
      setSyncState((prev) => ({ ...prev, status: 'uploads-suspended', uploadsSuspended: true, pending: 0 }));
      return result;
    } catch (error) {
      forgetUploadsSuspended(storage, userId);
      notifyLocalWrite(UPLOADS_SUSPENDED_KEY);
      throw error;
    }
  }, [userId]);
  const exportSyncedLibrary = useCallback(async () => {
    const transport = transportRef.current;
    if (!transport) throw new Error('Sync is not connected.');
    const data = await exportAccountData(transport);
    downloadAccountExport(data);
    return data;
  }, []);
  // Conflict copies: the losing side of each conflict, kept by the server.
  const listConflicts = useCallback(async () => {
    const transport = transportRef.current;
    if (!transport) return [];
    const rows = await transport.listConflicts();
    const restored = readRestoredConflictIds(window.localStorage, userId);
    return (Array.isArray(rows) ? rows : []).map((row) => ({ ...row, restored: restored.has(String(row.id)) }));
  }, [userId]);
  // Opening the conflict list counts as having seen the copies.
  const markConflictsSeen = useCallback(() => {
    if (!userId) return;
    clearUnseenConflicts(window.localStorage, userId);
    setSyncState((prev) => (prev.unseenConflicts ? { ...prev, unseenConflicts: 0 } : prev));
  }, [userId]);
  // Restoring a copy is a normal local edit; the next sync uploads it.
  const restoreConflict = useCallback((copy) => {
    const result = restoreConflictCopy(window.localStorage, userId, copy, { notifyWrite: notifyLocalWrite });
    for (const key of result.written) window.dispatchEvent(new StorageEvent('storage', { key }));
    return result;
  }, [userId]);

  return {
    ...syncState,
    enabled: config.enabled,
    signedIn: Boolean(userId),
    surface: clerkUser ? 'web' : bridged.surface || '',
    signIn: bridged.signIn,
    signInPending: Boolean(bridged.signInPending),
    signInError: bridged.signInError,
    // Extension and desktop sign-out (for example desktopAuth's keychain sign-out),
    // published through the bridge. Web passes Clerk's own sign-out to the panel.
    signOut: !clerkUser && typeof bridged.signOut === 'function' ? bridged.signOut : undefined,
    syncNow,
    keepSeparate,
    deleteSyncedData,
    resumeSyncedUploads,
    exportSyncedLibrary,
    listConflicts,
    markConflictsSeen,
    restoreConflict,
  };
}
