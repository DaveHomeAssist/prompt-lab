import { invoke } from '@tauri-apps/api/core';

/** Provider API keys in the system keychain (src-tauri/src/provider_keys.rs). */
export const nativeProviderKeys = {
  read: () => invoke('provider_keys_read'),
  write: (keys) => invoke('provider_keys_write', { keys }),
};
