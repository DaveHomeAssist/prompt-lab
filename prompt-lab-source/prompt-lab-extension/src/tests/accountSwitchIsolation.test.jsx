import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useAccountSync from '../hooks/useAccountSync.js';
import { createSyncEngine, OWNER_KEY } from '../lib/sync/syncEngine.js';

const memory = () => {
  const map = new Map();
  return { get length() { return map.size; }, key: (i) => [...map.keys()][i] ?? null, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
};
const entry = (id, text) => ({ id, title: id, original: text, enhanced: text, updatedAt: '2026-12-01T00:00:00.000Z' });
const row = (id, text) => ({ kind: 'prompt', item_id: id, version: 1, change_seq: 1, lamport: 1, deleted: false, payload: { state: 'active', entry: entry(id, text) } });
const gate = () => { let open; const wait = new Promise((resolve) => { open = resolve; }); return { wait, open }; };
const accept = (changes) => changes.map((change) => ({ kind: change.kind, item_id: change.item_id, status: 'applied', version: 1 }));
const SECRET = 'Private prompt of account A';

describe('sync engine: account changes while a request is in flight', () => {
  it('does not write a download that arrives after its account signed out', async () => {
    const storage = memory();
    const pull = gate();
    let current = true;
    const push = vi.fn(async (device, changes) => accept(changes));
    const engine = createSyncEngine({ storage, userId: 'user_A', isCurrent: () => current,
      transport: { pull: async () => { await pull.wait; return [row('a1', SECRET)]; }, push, manifest: async () => [], fetchItems: async () => [] } });
    const run = engine.syncOnce();
    current = false;
    pull.open();
    await expect(run).resolves.toMatchObject({ status: 'stale' });
    expect(storage.getItem('pl2-library') || '').not.toContain(SECRET);
    expect(storage.getItem(OWNER_KEY)).toBe(null);
    expect(push).not.toHaveBeenCalled();
  });

  it('does not upload a Library another account claimed during the first download', async () => {
    const storage = memory();
    const pullB = gate();
    const pushB = vi.fn(async (device, changes) => accept(changes));
    const idle = { manifest: async () => [], fetchItems: async () => [] };
    const engineA = createSyncEngine({ storage, userId: 'user_A', transport: { ...idle, pull: async (cursor) => (cursor ? [] : [row('a1', SECRET)]), push: async (device, changes) => accept(changes) } });
    const engineB = createSyncEngine({ storage, userId: 'user_B', transport: { ...idle, pull: async () => { await pullB.wait; return []; }, push: pushB } });
    const runB = engineB.syncOnce();
    await engineA.syncOnce();
    expect(storage.getItem('pl2-library')).toContain(SECRET);
    pullB.open();
    await expect(runB).resolves.toMatchObject({ status: 'owner-mismatch' });
    expect(pushB).not.toHaveBeenCalled();
    expect(storage.getItem(OWNER_KEY)).toBe('user_A');
  });

  it('claims the device before it writes the account rows, so a failed write is not left unowned', async () => {
    const storage = memory();
    const set = storage.setItem;
    storage.setItem = (key, value) => {
      if (key === 'pl2-library' && value.includes(SECRET)) expect(storage.getItem(OWNER_KEY)).toBe('user_A');
      set(key, value);
    };
    const engine = createSyncEngine({ storage, userId: 'user_A', transport: { pull: async (cursor) => (cursor ? [] : [row('a1', SECRET)]), push: async (device, changes) => accept(changes), manifest: async () => [], fetchItems: async () => [] } });
    await expect(engine.syncOnce()).resolves.toMatchObject({ status: 'synced' });
    expect(storage.getItem('pl2-library')).toContain(SECRET);
  });

  it('still records an upload the server accepted just before the switch', async () => {
    const storage = memory();
    storage.setItem('pl2-library', JSON.stringify([entry('p1', 'Mine')]));
    let current = true;
    const engine = createSyncEngine({ storage, userId: 'user_A', isCurrent: () => current, transport: { pull: async () => [], push: async (device, changes) => { current = false; return accept(changes); }, manifest: async () => [], fetchItems: async () => [] } });
    await expect(engine.syncOnce()).resolves.toMatchObject({ status: 'stale' });
    expect(engine.pendingCount()).toBe(0);
  });
});

describe('useAccountSync without Web Locks', () => {
  beforeEach(() => { localStorage.clear(); });
  afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

  it('never sends account A\'s prompts to account B when the switch happens mid-sync', async () => {
    expect(navigator.locks?.request).toBeUndefined();
    const pullA = gate();
    const pushes = [];
    vi.stubGlobal('fetch', vi.fn(async (url, { headers, body }) => {
      const who = headers.Authorization;
      const reply = (value) => ({ ok: true, status: 200, json: async () => value });
      if (url.endsWith('sync_pull')) {
        const { p_cursor: cursor } = JSON.parse(body);
        if (who === 'Bearer token-A' && !cursor) { await pullA.wait; return reply([row('a1', SECRET)]); }
        return reply([]);
      }
      if (url.endsWith('sync_push')) { pushes.push([who, body]); return reply(accept(JSON.parse(body).p_changes)); }
      return reply([]);
    }));
    const config = { enabled: true, url: 'https://abc.supabase.co', publishableKey: 'sb_publishable_x' };
    const users = { user_A: { id: 'user_A' }, user_B: { id: 'user_B' } };
    const tokens = { user_A: async () => 'token-A', user_B: async () => 'token-B' };
    const { result, rerender, unmount } = renderHook(({ id }) => useAccountSync({ clerkUser: users[id], clerkGetToken: tokens[id], config }), { initialProps: { id: 'user_A' } });
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    rerender({ id: 'user_B' });
    await act(async () => { pullA.open(); await new Promise((resolve) => setTimeout(resolve, 50)); });
    await waitFor(() => expect(result.current.status).toBe('synced'));
    expect(pushes.length).toBeGreaterThan(0);
    expect(JSON.stringify(pushes)).not.toContain(SECRET);
    expect(pushes.every(([who]) => who === 'Bearer token-B')).toBe(true);
    expect(localStorage.getItem('pl2-library') || '').not.toContain(SECRET);
    expect(localStorage.getItem(OWNER_KEY)).toBe('user_B');
    unmount();
  });
});
