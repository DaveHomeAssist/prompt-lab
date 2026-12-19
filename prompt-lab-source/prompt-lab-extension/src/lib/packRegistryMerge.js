/**
 * Workspace import merge for the pack registry (pl2-packs).
 *
 * The import used to write the file's registry over the stored one, so packs
 * authored or loaded on this device were dropped whenever the file did not
 * list them. Every other import stage merges; packs now merge too.
 *
 * Rules:
 * - A pack only on this device stays as it is.
 * - A pack only in the file is added.
 * - A pack in both takes the file's fields, keeps the earliest createdAt and
 *   the latest updatedAt.
 * - Entries that are not plain objects are ignored on both sides.
 */
function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function earliest(a, b) {
  if (!a) return b;
  if (!b) return a;
  return String(a) <= String(b) ? a : b;
}

function latest(a, b) {
  if (!a) return b;
  if (!b) return a;
  return String(a) >= String(b) ? a : b;
}

export function mergePackRegistry(current, incoming) {
  const merged = {};
  const define = (id, record) => {
    // defineProperty keeps an id such as "__proto__" as plain data.
    Object.defineProperty(merged, id, { value: record, enumerable: true, configurable: true, writable: true });
  };
  if (isRecord(current)) {
    for (const [id, record] of Object.entries(current)) {
      if (isRecord(record)) define(id, record);
    }
  }
  if (isRecord(incoming)) {
    for (const [id, record] of Object.entries(incoming)) {
      if (!isRecord(record)) continue;
      const existing = Object.hasOwn(merged, id) ? merged[id] : null;
      if (!existing) {
        define(id, record);
        continue;
      }
      const next = { ...existing, ...record };
      const createdAt = earliest(existing.createdAt, record.createdAt);
      const updatedAt = latest(existing.updatedAt, record.updatedAt);
      if (createdAt) next.createdAt = createdAt;
      if (updatedAt) next.updatedAt = updatedAt;
      define(id, next);
    }
  }
  return merged;
}
