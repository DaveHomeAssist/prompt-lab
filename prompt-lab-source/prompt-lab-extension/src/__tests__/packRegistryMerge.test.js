import { describe, expect, it } from 'vitest';
import { mergePackRegistry } from '../lib/packRegistryMerge.js';

const local = { id: 'local', title: 'Local', source: 'authored', createdAt: '2026-07-01T00:00:00.000Z', updatedAt: '2026-07-02T00:00:00.000Z' };
const shared = { id: 'shared', title: 'Device copy', source: 'imported', createdAt: '2026-06-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z' };
const incomingShared = { id: 'shared', title: 'File copy', source: 'imported', version: '2.0.0', createdAt: '2026-08-01T00:00:00.000Z', updatedAt: '2026-08-15T00:00:00.000Z' };
const added = { id: 'added', title: 'Added', source: 'imported' };

describe('mergePackRegistry', () => {
  it('keeps packs that only exist on this device and adds packs from the file', () => {
    expect(mergePackRegistry({ local }, { added })).toEqual({ local, added });
  });

  it('takes the file fields for a shared pack and keeps the earliest createdAt and latest updatedAt', () => {
    expect(mergePackRegistry({ shared }, { shared: incomingShared })).toEqual({
      shared: { ...incomingShared, createdAt: shared.createdAt, updatedAt: shared.updatedAt },
    });
  });

  it('leaves the device registry as is when the file registry is empty or not an object', () => {
    expect(mergePackRegistry({ local }, {})).toEqual({ local });
    expect(mergePackRegistry({ local }, [])).toEqual({ local });
    expect(mergePackRegistry({ local }, null)).toEqual({ local });
  });

  it('ignores entries that are not objects on either side', () => {
    expect(mergePackRegistry({ local, junk: 'x' }, { added, bad: 3, list: [] })).toEqual({ local, added });
  });

  it('keeps a __proto__ id as plain data', () => {
    const incoming = JSON.parse('{"__proto__": {"id": "__proto__", "title": "Odd"}}');
    const merged = mergePackRegistry({}, incoming);
    expect(Object.getPrototypeOf(merged)).toBe(Object.prototype);
    expect(Object.hasOwn(merged, '__proto__')).toBe(true);
    expect(JSON.parse(JSON.stringify(merged))).toEqual(incoming);
  });

  it('does not change its inputs', () => {
    const current = { shared: { ...shared } };
    const incoming = { shared: { ...incomingShared } };
    mergePackRegistry(current, incoming);
    expect(current).toEqual({ shared });
    expect(incoming).toEqual({ shared: incomingShared });
  });
});
