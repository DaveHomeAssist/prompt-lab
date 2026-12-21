import { isQuotaError, noteStorageWrite } from './storageHealth.js';
import { logWarn } from './logger.js';

export const storageKeys = Object.freeze({
  library: 'pl2-library',
  trash: 'pl2-library-trash',
  collections: 'pl2-collections',
  folders: 'pl2-collection-folders',
  sortBy: 'pl2-sort-by',
  mode: 'pl2-mode',
  pad: 'pl2-pad',
  scratch: 'pl2-pads',
  scratchSchemaVersion: 'pl2-pads-schema-version',
  experimentHistory: 'pl2-experiment-history',
  billing: 'pl2-billing',
  telemetry: 'pl2-telemetry',
  packs: 'pl2-packs',
  loadedPacks: 'pl2-loaded-packs',
  projectProfiles: 'pl2-project-profiles',
  projectProfilesSchemaVersion: 'pl2-project-profiles-schema-version',
});

const writeListeners = new Set();

// Observers run after a localStorage write has succeeded. The desktop Library
// journal uses this to follow every Library writer without wrapping Storage.
export function onLocalWrite(listener) {
  writeListeners.add(listener);
  return () => writeListeners.delete(listener);
}

export function notifyLocalWrite(key) {
  for (const listener of writeListeners) {
    try {
      listener(key);
    } catch (e) {
      logWarn(`local write listener "${key}"`, e);
    }
  }
}

// R-28: while a sync runs, its many sync-state and outbox saves are held
// back from the desktop Library journal (each commit rewrites the whole
// record); the engine announces them once when the sync ends. Writes outside a
// sync are announced as they happen.
let syncWriteHolds = 0;
export function holdSyncWrites() {
  syncWriteHolds += 1;
  let released = false;
  return () => { if (!released) { released = true; syncWriteHolds -= 1; } };
}
export const syncWritesHeld = () => syncWriteHolds > 0;

export function loadJson(key, fallback = null) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch (e) {
    logWarn(`loadJson "${key}"`, e);
    return fallback;
  }
}

export function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    noteStorageWrite(key);
    notifyLocalWrite(key);
    return true;
  } catch (e) {
    noteStorageWrite(key, e);
    if (isQuotaError(e)) {
      logWarn(`saveJson "${key}" — storage quota exceeded. Data may not be saved.`);
    } else {
      logWarn(`saveJson "${key}"`, e);
    }
    return false;
  }
}

export function getAnticipation() {
  try { return JSON.parse(localStorage.getItem('pl2-anticipation') || '{}'); } catch { return {}; }
}

export function setAnticipation(data) {
  return saveJson('pl2-anticipation', data);
}

export function removeKey(key) {
  try {
    localStorage.removeItem(key);
    notifyLocalWrite(key);
    return true;
  } catch (e) {
    logWarn(`removeKey "${key}"`, e);
    return false;
  }
}
