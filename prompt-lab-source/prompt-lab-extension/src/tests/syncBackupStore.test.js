import { afterEach, describe, expect, it } from 'vitest';
import { createSyncBackupStore, openSyncBackupStorage } from '../lib/sync/syncBackupStore.js';
import { readLocalSnapshot, snapshotKey, takeLocalSnapshot } from '../lib/sync/syncBackup.js';
import { createSyncEngine } from '../lib/sync/syncEngine.js';
import { resetStorageHealth, storageQuotaFull } from '../lib/storageHealth.js';
import { saveJson } from '../lib/storage.js';

const memory = () => {
  const map = new Map();
  return { get length() { return map.size; }, key: (i) => [...map.keys()][i] ?? null, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
};

const memoryAdapter = ({ failPut = false, stored = {} } = {}) => {
  const data = new Map(Object.entries(stored));
  return {
    data,
    loadAll: async () => Object.fromEntries(data),
    put: async (key, value) => { if (failPut) throw new Error('disk full'); data.set(key, value); },
    remove: async (key) => { data.delete(key); },
  };
};

describe('sync backup store (snapshot kept out of localStorage)', () => {
  it('moves a snapshot left in localStorage into the backup store and frees the key', async () => {
    const storage = memory();
    storage.setItem('pl2-library', '[]');
    storage.setItem(snapshotKey('user_1'), '{"format":"prompt-lab-local-snapshot","data":{}}');
    const adapter = memoryAdapter();
    const store = createSyncBackupStore({ storage, adapter });
    await store.ready;
    expect(storage.getItem(snapshotKey('user_1'))).toBeNull();
    expect(adapter.data.get(snapshotKey('user_1'))).toContain('prompt-lab-local-snapshot');
    expect(store.getItem(snapshotKey('user_1'))).toContain('prompt-lab-local-snapshot');
    expect(storage.getItem('pl2-library')).toBe('[]');
  });

  it('keeps the localStorage copy when the backup store cannot take it', async () => {
    const storage = memory();
    storage.setItem(snapshotKey('user_1'), '{"old":true}');
    const store = createSyncBackupStore({ storage, adapter: memoryAdapter({ failPut: true }) });
    await expect(store.ready).rejects.toThrow(/disk full/);
    expect(storage.getItem(snapshotKey('user_1'))).toBe('{"old":true}');
  });

  it('writes a new snapshot to the backup store, not to localStorage', async () => {
    const storage = memory();
    storage.setItem('pl2-library', JSON.stringify([{ id: 'a', title: 'A' }]));
    const adapter = memoryAdapter();
    const store = createSyncBackupStore({ storage, adapter });
    expect(takeLocalSnapshot(storage, 'user_1', { reason: 'first-sync' }, store)).not.toBeNull();
    await store.flush();
    expect(storage.getItem(snapshotKey('user_1'))).toBeNull();
    expect(readLocalSnapshot(store, 'user_1').reason).toBe('first-sync');
    expect(JSON.parse(adapter.data.get(snapshotKey('user_1'))).data['pl2-library']).toContain('"id":"a"');
  });

  it('does not let an older stored snapshot replace one written before the load finished', async () => {
    const storage = memory();
    const adapter = memoryAdapter({ stored: { [snapshotKey('user_1')]: '{"format":"prompt-lab-local-snapshot","reason":"old"}' } });
    const store = createSyncBackupStore({ storage, adapter });
    takeLocalSnapshot(storage, 'user_1', { reason: 'new' }, store);
    await store.flush();
    expect(readLocalSnapshot(store, 'user_1').reason).toBe('new');
  });

  it('rejects flush when the newest write failed', async () => {
    const store = createSyncBackupStore({ storage: memory(), adapter: memoryAdapter({ failPut: true }) });
    store.setItem('k', 'v');
    await expect(store.flush()).rejects.toThrow();
  });

  it('falls back to the given storage where IndexedDB is missing', () => {
    const storage = memory();
    expect(openSyncBackupStorage(storage, null)).toBe(storage);
  });

  it('drops no first-sync duplicate when the backup could not be written', async () => {
    const storage = memory();
    const entry = { id: 'copy', title: 'Same', original: 'body', updatedAt: '2026-12-01T00:00:00.000Z' };
    storage.setItem('pl2-library', JSON.stringify([entry]));
    const transport = {
      pull: async (cursor) => (cursor > 0 ? [] : [{
        kind: 'prompt', item_id: 'remote', version: 1, change_seq: 1, deleted: false, lamport: 1,
        payload: { state: 'active', entry: { ...entry, id: 'remote' } },
      }]),
      push: async (_device, changes) => changes.map((change) => ({ kind: change.kind, item_id: change.item_id, status: 'applied', version: 1, change_seq: 2 })),
      manifest: async () => [],
      fetchItems: async () => [],
    };
    const backupStorage = createSyncBackupStore({ storage, adapter: memoryAdapter({ failPut: true }) });
    const result = await createSyncEngine({ storage, backupStorage, transport, userId: 'user_1', deviceId: 'd' }).syncOnce();
    expect(result.dropped).toBe(0);
    expect(JSON.parse(storage.getItem('pl2-library')).map((item) => item.id)).toContain('copy');
    expect(storage.getItem(snapshotKey('user_1'))).toBeNull();
  });

  it('keeps the localStorage copy while a newer write made before the load is still uncommitted', async () => {
    const storage = memory();
    storage.setItem(snapshotKey('user_1'), '{"old":true}');
    let releaseLoad;
    const adapter = {
      loadAll: () => new Promise((resolve) => { releaseLoad = () => resolve({}); }),
      put: async () => { throw new Error('disk full'); },
      remove: async () => {},
    };
    const store = createSyncBackupStore({ storage, adapter });
    store.setItem(snapshotKey('user_1'), '{"new":true}');
    releaseLoad();
    await store.ready;
    await expect(store.flush()).rejects.toThrow();
    expect(storage.getItem(snapshotKey('user_1'))).toBe('{"old":true}');
  });

  it('removes the localStorage copy once the newer write commits', async () => {
    const storage = memory();
    storage.setItem(snapshotKey('user_1'), '{"old":true}');
    let releaseLoad;
    const data = new Map();
    const adapter = {
      loadAll: () => new Promise((resolve) => { releaseLoad = () => resolve({}); }),
      put: async (key, value) => { data.set(key, value); },
      remove: async (key) => { data.delete(key); },
    };
    const store = createSyncBackupStore({ storage, adapter });
    store.setItem(snapshotKey('user_1'), '{"new":true}');
    releaseLoad();
    await store.flush();
    expect(storage.getItem(snapshotKey('user_1'))).toBeNull();
    expect(data.get(snapshotKey('user_1'))).toBe('{"new":true}');
  });

  it('names the deletion marker in the snapshot before it is written, so no later write is needed', async () => {
    const storage = memory();
    const entry = { id: 'copy', title: 'Same', original: 'body', updatedAt: '2026-12-01T00:00:00.000Z' };
    storage.setItem('pl2-library', JSON.stringify([entry]));
    const transport = {
      pull: async (cursor) => (cursor > 0 ? [] : [{
        kind: 'prompt', item_id: 'remote', version: 1, change_seq: 1, deleted: false, lamport: 1,
        payload: { state: 'active', entry: { ...entry, id: 'remote' } },
      }]),
      push: async (_device, changes) => changes.map((change) => ({ kind: change.kind, item_id: change.item_id, status: 'applied', version: 1, change_seq: 2 })),
      manifest: async () => [],
      fetchItems: async () => [],
    };
    const data = new Map();
    let puts = 0;
    // Only the first write (the snapshot) commits; any later write fails.
    const adapter = {
      loadAll: async () => ({}),
      put: async (key, value) => { puts += 1; if (puts > 1) throw new Error('disk full'); data.set(key, value); },
      remove: async (key) => { data.delete(key); },
    };
    const backupStorage = createSyncBackupStore({ storage, adapter });
    const result = await createSyncEngine({ storage, backupStorage, transport, userId: 'user_1', deviceId: 'd', makeId: () => 'm1' }).syncOnce();
    expect(result.dropped).toBe(1);
    const persisted = JSON.parse(data.get(snapshotKey('user_1')));
    const markers = Object.keys(Object.fromEntries([...Array(storage.length)].map((_, i) => [storage.key(i), 1]))).filter((key) => persisted.undoKeys.includes(key));
    expect(markers).toHaveLength(1);
  });
});

describe('storage health (save banners can say storage is full)', () => {
  afterEach(() => { resetStorageHealth(); localStorage.clear(); });

  it('marks storage full on a quota error and clears it when that key saves again', () => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function quota() {
      const error = new Error('quota');
      error.name = 'QuotaExceededError';
      throw error;
    };
    try {
      expect(saveJson('pl2-library', [{ id: 'a' }])).toBe(false);
      expect(storageQuotaFull()).toBe(true);
    } finally {
      Storage.prototype.setItem = setItem;
    }
    expect(saveJson('pl2-folders', [])).toBe(true);
    expect(storageQuotaFull()).toBe(true);
    expect(saveJson('pl2-library', [])).toBe(true);
    expect(storageQuotaFull()).toBe(false);
  });

  it('does not call an ordinary write error a full storage', () => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function blocked() { throw new Error('SecurityError'); };
    try {
      expect(saveJson('pl2-library', [])).toBe(false);
      expect(storageQuotaFull()).toBe(false);
    } finally {
      Storage.prototype.setItem = setItem;
    }
  });
});
