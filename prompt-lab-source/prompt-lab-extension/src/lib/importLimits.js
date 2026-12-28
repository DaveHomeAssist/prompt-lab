// Size limits for files a person imports. The size is checked before the file
// is read, so an oversized file cannot freeze the page.
const MB = 1024 * 1024;

export const IMPORT_LIMITS = Object.freeze({
  library: 50 * MB,
  pack: 10 * MB,
  profiles: 2 * MB,
});

// Shared pack-preview budgets. Applied to raw text before JSON.parse, then to
// the decoded value before duplicate analysis.
export const PACK_IMPORT_BUDGETS = Object.freeze({
  rawBytes: IMPORT_LIMITS.pack,
  decodedChars: IMPORT_LIMITS.pack,
  records: 2000,
  existingRecords: 10000,
  stringLength: 200000,
  titleLength: 500,
  idLength: 200,
  metadataDepth: 8,
  collections: 500,
  conflicts: 250,
  titleCompareChars: 128,
});

export function importTooLargeMessage(limit) {
  return `This file is too large. The limit is ${Math.round(limit / MB)} MB.`;
}

export function importBudgetMessage(reason) {
  return `This import is too large or too nested (${reason}).`;
}

function utf8Bytes(text) {
  return new TextEncoder().encode(String(text ?? '')).length;
}

/** Reject oversized raw import text before FileReader consumers or JSON.parse. */
export function assertImportTextBudget(text, budgets = PACK_IMPORT_BUDGETS) {
  const value = String(text ?? '');
  if (value.length > budgets.decodedChars) {
    throw new Error(importTooLargeMessage(budgets.rawBytes));
  }
  if (utf8Bytes(value) > budgets.rawBytes) {
    throw new Error(importTooLargeMessage(budgets.rawBytes));
  }
  return value;
}

function walkBudget(value, depth, budgets, state) {
  if (depth > budgets.metadataDepth) {
    throw new Error(importBudgetMessage('metadata depth'));
  }
  if (typeof value === 'string') {
    if (value.length > budgets.stringLength) {
      throw new Error(importBudgetMessage('string length'));
    }
    return;
  }
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    if (value.length > budgets.records && depth === 0) {
      throw new Error(importBudgetMessage('record count'));
    }
    for (const item of value) walkBudget(item, depth + 1, budgets, state);
    return;
  }
  for (const [key, item] of Object.entries(value)) {
    if (key.length > budgets.stringLength) {
      throw new Error(importBudgetMessage('string length'));
    }
    walkBudget(item, depth + 1, budgets, state);
  }
}

function collectRecords(json) {
  if (Array.isArray(json)) return json;
  if (!json || typeof json !== 'object') return [];
  if (Array.isArray(json.presets)) return json.presets;
  if (Array.isArray(json.library)) return json.library;
  if (Array.isArray(json.prompts)) return json.prompts;
  if (Array.isArray(json.libraries)) {
    return json.libraries.flatMap((library) => (Array.isArray(library?.prompts) ? library.prompts : []));
  }
  return [];
}

function collectCollections(records) {
  const names = new Set();
  for (const record of records) {
    const name = String(record?.category || record?.collection || '').trim();
    if (name) names.add(name);
  }
  return names;
}

/** Reject decoded packs that exceed record, string, depth, or collection budgets. */
export function assertImportJsonBudget(json, budgets = PACK_IMPORT_BUDGETS) {
  walkBudget(json, 0, budgets, {});
  const records = collectRecords(json);
  if (records.length > budgets.records) {
    throw new Error(importBudgetMessage('record count'));
  }
  if (collectCollections(records).size > budgets.collections) {
    throw new Error(importBudgetMessage('collections'));
  }
  for (const record of records) {
    if (!record || typeof record !== 'object') continue;
    const id = record.id == null ? '' : String(record.id);
    const title = record.title == null ? '' : String(record.title);
    if (id.length > budgets.idLength) throw new Error(importBudgetMessage('id length'));
    if (title.length > budgets.titleLength) throw new Error(importBudgetMessage('title length'));
  }
  return json;
}

/** Read a chosen file as text, or reject without reading when it is over the limit. */
export function readImportFile(file, limit) {
  if (!(Number(file?.size) <= limit)) return Promise.reject(new Error(importTooLargeMessage(limit)));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        resolve(assertImportTextBudget(String(reader.result ?? ''), { ...PACK_IMPORT_BUDGETS, rawBytes: limit, decodedChars: limit }));
      } catch (error) {
        reject(error);
      }
    };
    reader.onerror = () => reject(reader.error || new Error('That file could not be read.'));
    reader.readAsText(file);
  });
}
