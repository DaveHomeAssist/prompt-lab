// Size limits for files a person imports. The size is checked before the file
// is read, so an oversized file cannot freeze the page.
const MB = 1024 * 1024;

export const IMPORT_LIMITS = Object.freeze({
  library: 50 * MB,
  pack: 10 * MB,
  profiles: 2 * MB,
});

export function importTooLargeMessage(limit) {
  return `This file is too large. The limit is ${Math.round(limit / MB)} MB.`;
}

/** Read a chosen file as text, or reject without reading when it is over the limit. */
export function readImportFile(file, limit) {
  if (!(Number(file?.size) <= limit)) return Promise.reject(new Error(importTooLargeMessage(limit)));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error || new Error('That file could not be read.'));
    reader.readAsText(file);
  });
}
