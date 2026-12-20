import { describe, expect, it } from 'vitest';
import { createSyncEngine } from '../lib/sync/syncEngine.js';

const memory = () => {
  const map = new Map();
  return { get length() { return map.size; }, key: (i) => [...map.keys()][i] ?? null, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
};

describe('first sync conflict count', () => {
  it('counts a first-run conflict once, not once locally and again from the push', async () => {
    const storage = memory();
    storage.setItem('pl2-library', JSON.stringify([{ id: 'a', title: 'local copy', original: 'mine', updatedAt: '2026-12-02T00:00:00.000Z' }]));
    const pushed = [];
    const transport = {
      pull: async (cursor) => (cursor > 0 ? [] : [{
        kind: 'prompt', item_id: 'a', version: 1, change_seq: 1, deleted: false, lamport: 1,
        payload: { state: 'active', entry: { id: 'a', title: 'account copy', original: 'theirs', updatedAt: '2026-12-01T00:00:00.000Z' } },
      }]),
      push: async (_device, changes) => {
        pushed.push(...changes);
        return changes.map((change) => ({
          kind: change.kind,
          item_id: change.item_id,
          status: change.kind === 'prompt' ? 'conflict_won' : 'applied',
          version: 2,
          change_seq: 2,
        }));
      },
      manifest: async () => [],
      fetchItems: async () => [],
    };
    const result = await createSyncEngine({ storage, transport, userId: 'user_1', deviceId: 'd' }).syncOnce();
    expect(pushed.some((change) => change.kind === 'prompt' && change.item_id === 'a')).toBe(true);
    expect(result.firstRun).toBe(true);
    expect(result.conflicts).toBe(1);
  });
});
