// Keeps the account-sync safety snapshot (syncBackup.js) out of localStorage.
//
// A snapshot is a full second copy of the Library, Trash, collections, folders
// and packs. In localStorage it shares the ~5 MB per-site quota with the
// Library itself, the editor session and Scratch, so one large snapshot made
// every one of those saves fail. This store holds the snapshot in IndexedDB.
//
// The engine reads and writes snapshots synchronously (getItem / setItem), so
// the store keeps an in-memory copy that is loaded once (`ready`) and writes
// every change through to IndexedDB in order. `flush()` resolves once every
// write so far has committed and rejects if the newest one failed; the engine
// only drops first-sync duplicates after a successful flush.
//
// On load, a snapshot left in localStorage by an earlier version is copied into
// IndexedDB and then removed from localStorage, which frees the quota on
// devices that already synced.
import { SNAPSHOT_KEY_PREFIX } from './syncBackup.js';

export const SYNC_BACKUP_DB = 'prompt_lab_sync_backup';
export const SYNC_BACKUP_STORE = 'snapshots';
const DB_VERSION = 1;

const legacyKeys = (storage) => {
  const keys = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (typeof key === 'string' && key.startsWith(SNAPSHOT_KEY_PREFIX)) keys.push(key);
  }
  return keys;
};

export function createSyncBackupStore({ storage, adapter }) {
  const values = new Map();
  const ready = (async () => {
    const stored = await adapter.loadAll();
    // A snapshot written before the load finished is newer than the stored one.
    for (const [key, value] of Object.entries(stored || {})) if (!values.has(key)) values.set(key, value);
    for (const key of legacyKeys(storage)) {
      const value = storage.getItem(key);
      if (value === null) continue;
      if (!values.has(key)) {
        await adapter.put(key, value);
        values.set(key, value);
      }
      // Only removed once IndexedDB holds a copy (the put above, or the load).
      storage.removeItem(key);
    }
  })();

  let tail = ready.catch(() => {});
  let lastWrite = Promise.resolve();
  const enqueue = (operation) => {
    const next = tail.then(operation);
    tail = next.catch(() => {});
    lastWrite = next;
    next.catch(() => {}); // reported through flush()
  };

  return {
    ready,
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => {
      const text = String(value);
      values.set(key, text);
      enqueue(() => adapter.put(key, text));
    },
    removeItem: (key) => {
      values.delete(key);
      enqueue(() => adapter.remove(key));
    },
    flush: async () => {
      await ready;
      await lastWrite;
    },
  };
}

function request(result) {
  return new Promise((resolve, reject) => {
    result.onsuccess = () => resolve(result.result);
    result.onerror = () => reject(result.error);
  });
}

export function createIdbBackupAdapter(idb) {
  let opened = null;
  const open = () => {
    opened ||= new Promise((resolve, reject) => {
      const req = idb.open(SYNC_BACKUP_DB, DB_VERSION);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(SYNC_BACKUP_STORE)) req.result.createObjectStore(SYNC_BACKUP_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('Sync backup store open blocked.'));
    });
    return opened;
  };
  const write = async (operation) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(SYNC_BACKUP_STORE, 'readwrite');
      operation(transaction.objectStore(SYNC_BACKUP_STORE));
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('Sync backup write aborted.'));
    });
  };
  return {
    loadAll: async () => {
      const db = await open();
      const store = db.transaction(SYNC_BACKUP_STORE, 'readonly').objectStore(SYNC_BACKUP_STORE);
      const [keys, items] = await Promise.all([request(store.getAllKeys()), request(store.getAll())]);
      return Object.fromEntries(keys.map((key, index) => [key, items[index]]));
    },
    put: (key, value) => write((store) => store.put(value, key)),
    remove: (key) => write((store) => store.delete(key)),
  };
}

// The app's backup store: IndexedDB where the shell has it, otherwise the
// given storage (the earlier behavior), so sync still runs everywhere.
export function openSyncBackupStorage(storage, idb = typeof indexedDB !== 'undefined' ? indexedDB : null) {
  if (!idb) return storage;
  return createSyncBackupStore({ storage, adapter: createIdbBackupAdapter(idb) });
}
