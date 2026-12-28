// The signed-in Library sync boundary, end to end in memory: the real engine
// and the real Supabase transport on two devices, with a mocked fetch standing
// in for the account. supabase/tests/sync-engine.e2e.test.mjs covers the same
// engine against the real SQL; this file checks what leaves the device.
import { describe, expect, it } from 'vitest';
import { markLibraryDeleted } from '../lib/libraryDeletion.js';
import { storageKeys } from '../lib/storage.js';
import { createSupabaseTransport } from '../lib/sync/supabaseTransport.js';
import { createSyncEngine } from '../lib/sync/syncEngine.js';

const USER = 'user_test';
const NOW = Date.parse('2026-12-28T06:00:00.000Z');

const memory = () => {
  const map = new Map();
  return { get length() { return map.size; }, key: (i) => [...map.keys()][i] ?? null, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
};

/** One account behind the REST endpoint. Keeps every request body it was sent. */
function mockAccount() {
  const rows = new Map();
  const bodies = [];
  let seq = 0;
  const all = () => [...rows.values()].sort((a, b) => a.change_seq - b.change_seq);
  const rpc = {
    sync_pull: ({ p_cursor, p_limit }) => all().filter((row) => row.change_seq > p_cursor).slice(0, p_limit),
    sync_push: ({ p_changes }) => p_changes.map(({ kind, item_id, base_version, lamport, payload, deleted }) => {
      const key = `${kind}:${item_id}`;
      const version = rows.get(key)?.version || 0;
      if (base_version !== version) throw new Error(`Unexpected conflict on ${key}`);
      seq += 1;
      rows.set(key, { kind, item_id, version: version + 1, change_seq: seq, lamport, deleted, payload });
      return { kind, item_id, status: 'applied', version: version + 1, change_seq: seq };
    }),
    sync_manifest: () => all().map(({ kind, item_id, version, deleted }) => ({ kind, item_id, version, deleted, page_truncated: false })),
    sync_fetch: ({ p_keys }) => p_keys.map(({ kind, item_id }) => rows.get(`${kind}:${item_id}`)).filter(Boolean),
    sync_status: () => ({ enabled: true, erasure_active: false, erasure_generation: 0 }),
    sync_reenable: () => ({ erasure_active: false, erasure_generation: 1 }),
  };
  const fetchImpl = async (url, { body }) => {
    bodies.push(body);
    const result = rpc[url.split('/rpc/')[1]](JSON.parse(body));
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(result)) };
  };
  return { rows, bodies, fetchImpl, pushes: () => bodies.map((body) => JSON.parse(body)).filter((body) => body.p_changes) };
}

function device(account, deviceId, storage = memory()) {
  const transport = createSupabaseTransport({ url: 'https://sync.invalid', publishableKey: 'test-publishable', getToken: async () => 'test-token', fetchImpl: account.fetchImpl });
  return {
    storage,
    read: (key) => JSON.parse(storage.getItem(key) || '[]'),
    write: (key, value) => storage.setItem(key, JSON.stringify(value)),
    sync: async () => {
      const result = await createSyncEngine({ storage, transport, userId: USER, deviceId, now: () => NOW, random: () => 0.5 }).syncOnce();
      expect(result).toMatchObject({ status: 'synced', pending: 0, conflicts: 0 });
      return result;
    },
  };
}

const prompt = (id, text, updatedAt = '2026-12-27T00:00:00.000Z') => ({ id, title: `Title ${id}`, original: text, enhanced: '', notes: '', tags: [], collection: '', createdAt: '2026-12-27T00:00:00.000Z', updatedAt });

// Every category the app and the public FAQ say stays on the device.
const LOCAL_ONLY = {
  'pl2-session-pl2-session': 'draft',
  [storageKeys.pad]: 'scratch-legacy',
  [storageKeys.scratch]: 'scratch-notes',
  [storageKeys.experimentHistory]: 'compare-runs',
  'pl2-run-fallback': 'runs',
  'pl2-eval-run-fallback': 'evaluations',
  'pl2-test-case-fallback': 'test-cases',
  'pl2-provider-settings': 'provider-key',
  'pl2-redaction-settings': 'redaction-settings',
  'pl2-custom-authoring-modes-v1': 'custom-modes',
  'pl2-appearance': 'appearance',
  'pl2-prompt-variable-values': 'variable-values',
  [storageKeys.billing]: 'billing',
  [storageKeys.telemetry]: 'telemetry',
};
const marker = (name) => `LOCAL-ONLY-${name}`;
const fillLocalOnly = (dev) => Object.entries(LOCAL_ONLY).forEach(([key, name]) => dev.write(key, [{ id: marker(name), text: marker(name), apiKey: marker(name) }]));

describe('signed-in Library sync round trip', () => {
  it('carries an add, an update and a delete to a second device', async () => {
    const account = mockAccount();
    const a = device(account, 'device-a');
    const b = device(account, 'device-b');

    a.write(storageKeys.library, [prompt('keep', 'first text'), prompt('drop', 'short lived')]);
    a.write(storageKeys.trash, [prompt('binned', 'in the trash')]);
    a.write(storageKeys.collections, ['Work']);
    a.write(storageKeys.loadedPacks, ['starter-pack']);
    await a.sync();
    await b.sync();
    expect(b.read(storageKeys.library).map(({ id, original }) => [id, original]).sort()).toEqual([['drop', 'short lived'], ['keep', 'first text']]);
    expect(b.read(storageKeys.trash).map(({ id }) => id)).toEqual(['binned']);
    expect(b.read(storageKeys.collections)).toEqual(['Work']);
    expect(b.read(storageKeys.loadedPacks)).toEqual(['starter-pack']);

    a.write(storageKeys.library, [prompt('keep', 'second text', '2026-12-28T00:00:00.000Z')]);
    markLibraryDeleted(['drop'], a.storage);
    await a.sync();
    await b.sync();
    expect(b.read(storageKeys.library).map(({ id, original }) => [id, original])).toEqual([['keep', 'second text']]);
    // The deleted prompt leaves a marker with no content in the account.
    expect(account.rows.get('prompt:drop')).toMatchObject({ deleted: true, payload: null });

    // Nothing changed, so nothing is sent, from either side.
    const sent = account.pushes().length;
    await a.sync();
    await b.sync();
    expect(account.pushes()).toHaveLength(sent);
  });

  it('syncs an empty Library without inventing or removing prompts', async () => {
    const account = mockAccount();
    const a = device(account, 'device-a');
    await a.sync();
    expect([...account.rows.keys()]).toEqual(['structure:main']);
    expect(account.rows.get('structure:main').payload).toEqual({ collections: [], folders: [], loadedPacks: [], projectProfiles: [] });

    // An empty device joining an account with prompts receives them. It never clears them.
    a.write(storageKeys.library, [prompt('only', 'the only prompt')]);
    await a.sync();
    const b = device(account, 'device-b');
    await b.sync();
    expect(b.read(storageKeys.library).map(({ id }) => id)).toEqual(['only']);
    expect(account.rows.get('prompt:only').deleted).toBe(false);

    // Deleting the last prompt empties both, and it stays gone.
    b.write(storageKeys.library, []);
    markLibraryDeleted(['only'], b.storage);
    await b.sync();
    await a.sync();
    await b.sync();
    expect(a.read(storageKeys.library)).toEqual([]);
    expect(b.read(storageKeys.library)).toEqual([]);
    expect(account.rows.get('prompt:only').deleted).toBe(true);
  });

  it('never sends the local-only categories, on an add, an update, a delete or an empty Library', async () => {
    const account = mockAccount();
    const a = device(account, 'device-a');
    fillLocalOnly(a);
    const before = Object.fromEntries(Object.keys(LOCAL_ONLY).map((key) => [key, a.storage.getItem(key)]));
    await a.sync();
    a.write(storageKeys.library, [prompt('p1', 'SYNCED-TEXT')]);
    await a.sync();
    a.write(storageKeys.library, [prompt('p1', 'SYNCED-TEXT-2', '2026-12-28T00:00:00.000Z')]);
    await a.sync();
    a.write(storageKeys.library, []);
    markLibraryDeleted(['p1'], a.storage);
    await a.sync();

    const wire = account.bodies.join('\n');
    expect(wire).toContain('SYNCED-TEXT-2');
    for (const name of Object.values(LOCAL_ONLY)) expect(wire, name).not.toContain(marker(name));
    // An allowlist too, so a new kind of record or field has to be added here on purpose.
    for (const { p_device_id, p_changes, ...other } of account.pushes()) {
      expect(p_device_id).toBe('device-a');
      expect(other).toEqual({});
      for (const change of p_changes) {
        expect(Object.keys(change).sort()).toEqual(['base_version', 'client_updated_at', 'deleted', 'item_id', 'kind', 'lamport', 'payload']);
        const fields = change.payload && Object.keys(change.payload).sort();
        if (change.kind === 'structure') expect(fields).toEqual(['collections', 'folders', 'loadedPacks', 'projectProfiles']);
        else expect([change.kind, fields]).toEqual(['prompt', change.deleted ? null : ['entry', 'state']]);
      }
    }
    // Sync leaves the local-only data itself untouched.
    for (const [key, value] of Object.entries(before)) expect(a.storage.getItem(key), key).toBe(value);
  });
});
