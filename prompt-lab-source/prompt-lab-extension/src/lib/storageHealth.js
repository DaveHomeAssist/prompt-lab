// Tracks which localStorage keys are failing to save because the browser's
// per-site storage is full, so the save banners can say so instead of a bare
// "could not be saved". A key is cleared the next time its own write succeeds.
const fullKeys = new Set();

export function isQuotaError(error) {
  if (!error) return false;
  const name = String(error.name || '');
  return name === 'QuotaExceededError'
    || name === 'NS_ERROR_DOM_QUOTA_REACHED'
    || error.code === 22
    || error.code === 1014;
}

export function noteStorageWrite(key, error = null) {
  if (error && isQuotaError(error)) fullKeys.add(String(key));
  else fullKeys.delete(String(key));
}

export const storageQuotaFull = () => fullKeys.size > 0;

export const STORAGE_FULL_MESSAGE = 'Browser storage is full. Your open text is still safe in this tab. Export your Library, remove prompts or Scratch notes you no longer need, then retry.';

// For tests.
export const resetStorageHealth = () => fullKeys.clear();
