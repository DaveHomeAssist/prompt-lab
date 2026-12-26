/**
 * Provider API keys in the desktop app live in the system keychain, not in
 * WebView storage. The desktop entry points hand over a native bridge
 * ({ read, write }); the extension and hosted web never do, and keep their own
 * storage. Synchronous readers use the copy held in memory here.
 */
import { PROVIDER_SECRET_FIELDS } from './providerRegistry.js';
import { PROVIDER_SETTINGS_CHANGED } from './providerSettingsEvents.js';

const SETTINGS_KEY = 'pl2-provider-settings';
const NOT_SAVED = 'The system keychain did not accept the change to your API keys. Your other settings were saved. '
  + 'New keys work until you quit Prompt Lab.';

let bridge = null;
let keys = null;        // null until the keychain has answered
let readable = false;   // false while the keychain contents are unknown
let ready = Promise.resolve();

const filled = (value) => typeof value === 'string' && value.trim() !== '';

function secretsIn(settings) {
  return Object.fromEntries(PROVIDER_SECRET_FIELDS
    .filter((field) => filled(settings?.[field]))
    .map((field) => [field, settings[field]]));
}

function withoutSecrets(settings) {
  return Object.fromEntries(Object.entries(settings || {})
    .filter(([field]) => !PROVIDER_SECRET_FIELDS.includes(field)));
}

function readStored() {
  try {
    const value = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

const sameKeys = (left, right) => PROVIDER_SECRET_FIELDS.every((field) => (left[field] || '') === (right[field] || ''));

/** Store the full set of keys, and count it only once it reads back. */
async function writeVerified(next) {
  await bridge.write(next);
  if (!sameKeys(secretsIn(await bridge.read()), next)) throw new Error('keychain readback differs');
}

/** Older versions kept keys in WebView storage. Move them, then drop that copy. */
async function migrate() {
  const plaintext = secretsIn(readStored());
  if (!Object.keys(plaintext).length) return;
  const next = { ...keys, ...plaintext };
  await writeVerified(next);
  keys = next;
  // Read again: only a value that is now in the keychain may be removed.
  const current = readStored();
  for (const [field, value] of Object.entries(plaintext)) {
    if (current[field] === value) delete current[field];
  }
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(current));
}

async function hydrate() {
  try {
    keys = secretsIn(await bridge.read());
    readable = true;
    await migrate();
  } catch {
    // Locked, refused or missing keychain: a key not yet moved keeps working
    // from where it is, and the next start tries again.
  }
  window.dispatchEvent(new Event(PROVIDER_SETTINGS_CHANGED));
}

/** Use the native keychain (desktop), or pass null to go back to plain storage. */
export function connectNativeProviderKeys(native) {
  bridge = native;
  keys = null;
  readable = false;
  ready = native ? hydrate() : Promise.resolve();
  return ready;
}

export const providerKeysManaged = () => bridge !== null;

/** Resolves once the keychain has answered, right away outside the desktop app. */
export const providerKeysReady = () => ready;

/** Read the keychain again, for a window that did not make the last change. */
export function refreshProviderKeys() {
  if (bridge) ready = ready.then(hydrate);
  return ready;
}

/** Stored settings plus the keys held in memory. */
export function withProviderKeys(settings) {
  return keys ? { ...settings, ...keys } : settings;
}

/** Save settings with the keys in the keychain. Rejects when it refuses them. */
export async function saveWithProviderKeys(settings) {
  await ready;
  const next = secretsIn(settings);
  const stored = secretsIn(readStored());
  let refused = false;
  try {
    // After a failed read, blank fields say nothing about what is stored.
    if (!readable) {
      const found = secretsIn(await bridge.read());
      readable = true;
      if (!sameKeys(found, { ...found, ...next })) await writeVerified({ ...found, ...next });
      keys = { ...found, ...next };
    } else {
      await writeVerified(next);
      keys = next;
    }
  } catch {
    refused = true;
    keys = next;
  }
  // A key that never reached the keychain stays where an older version put it,
  // but no key is newly written here.
  const kept = refused
    ? Object.fromEntries(Object.entries(stored).filter(([field, value]) => next[field] === value))
    : {};
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...withoutSecrets(settings), ...kept }));
  return { refused, message: refused ? NOT_SAVED : '' };
}
