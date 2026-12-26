// Provider API keys for the desktop app, kept in the system keychain (macOS
// Keychain, Windows Credential Manager, Secret Service on Linux) instead of
// WebView storage. All keys share one entry, so macOS asks about one item.
// Keys are never logged or put in error strings.
use crate::account_auth::SecretStore;
use std::collections::BTreeMap;

const ENTRY: &str = "provider_api_keys";
const FIELDS: [&str; 4] = ["apiKey", "openaiApiKey", "geminiApiKey", "openrouterApiKey"];
const MAX_TOTAL: usize = 8192;

type Keys = BTreeMap<String, String>;

/// Named after the app identifier, so a separate test build has its own keys.
struct ProviderKeychain { service: String }

impl ProviderKeychain {
    fn new(app: &tauri::AppHandle) -> Self {
        Self { service: format!("{}.provider-keys", app.config().identifier) }
    }
    fn entry(&self) -> Result<keyring::Entry, String> {
        keyring::Entry::new(&self.service, ENTRY).map_err(|_| "keychain unavailable".to_string())
    }
}

impl SecretStore for ProviderKeychain {
    fn get(&self) -> Result<Option<String>, String> {
        match self.entry()?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err("keychain read failed".into()),
        }
    }
    fn set(&self, value: &str) -> Result<(), String> {
        self.entry()?.set_password(value).map_err(|_| "keychain write failed".to_string())
    }
    fn delete(&self) -> Result<(), String> {
        match self.entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err("keychain delete failed".into()),
        }
    }
}

fn read_keys(store: &impl SecretStore) -> Result<Keys, String> {
    match store.get()? {
        Some(raw) => serde_json::from_str(&raw).map_err(|_| "keychain entry is not readable".to_string()),
        None => Ok(Keys::new()),
    }
}

/// Replaces the whole set. An empty set removes the entry.
fn write_keys(store: &impl SecretStore, keys: &Keys) -> Result<(), String> {
    if keys.iter().any(|(field, value)| !FIELDS.contains(&field.as_str()) || value.trim().is_empty()) {
        return Err("invalid provider key".into());
    }
    if keys.is_empty() {
        return store.delete();
    }
    let raw = serde_json::to_string(keys).map_err(|_| "invalid provider key".to_string())?;
    if raw.len() > MAX_TOTAL {
        return Err("invalid provider key".into());
    }
    store.set(&raw)
}

// The keychain can wait on a system prompt, so neither command may hold the UI thread.
#[tauri::command]
pub async fn provider_keys_read(app: tauri::AppHandle) -> Result<Keys, String> {
    let store = ProviderKeychain::new(&app);
    tauri::async_runtime::spawn_blocking(move || read_keys(&store)).await.map_err(|_| "keychain read failed".to_string())?
}

#[tauri::command]
pub async fn provider_keys_write(app: tauri::AppHandle, keys: Keys) -> Result<(), String> {
    let store = ProviderKeychain::new(&app);
    tauri::async_runtime::spawn_blocking(move || write_keys(&store, &keys)).await.map_err(|_| "keychain write failed".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    #[derive(Default)]
    struct Memory(RefCell<Option<String>>);
    impl SecretStore for Memory {
        fn get(&self) -> Result<Option<String>, String> { Ok(self.0.borrow().clone()) }
        fn set(&self, value: &str) -> Result<(), String> { *self.0.borrow_mut() = Some(value.into()); Ok(()) }
        fn delete(&self) -> Result<(), String> { *self.0.borrow_mut() = None; Ok(()) }
    }
    fn keys(pairs: &[(&str, &str)]) -> Keys {
        pairs.iter().map(|(field, value)| (field.to_string(), value.to_string())).collect()
    }

    #[test]
    fn keys_round_trip_and_an_empty_set_removes_the_entry() {
        let store = Memory::default();
        assert_eq!(read_keys(&store), Ok(Keys::new()));
        let saved = keys(&[("apiKey", "fake-one"), ("geminiApiKey", "fake-two")]);
        write_keys(&store, &saved).unwrap();
        assert_eq!(read_keys(&store), Ok(saved));
        write_keys(&store, &Keys::new()).unwrap();
        assert_eq!(*store.0.borrow(), None);
    }

    #[test]
    fn unknown_blank_and_oversized_values_are_refused_without_a_change() {
        let store = Memory::default();
        write_keys(&store, &keys(&[("apiKey", "fake-one")])).unwrap();
        let long = "x".repeat(MAX_TOTAL);
        for bad in [keys(&[("other", "value")]), keys(&[("apiKey", " ")]), keys(&[("apiKey", &long)])] {
            assert!(write_keys(&store, &bad).is_err());
        }
        assert_eq!(read_keys(&store), Ok(keys(&[("apiKey", "fake-one")])));
    }

    #[test]
    fn a_damaged_entry_is_an_error_that_does_not_repeat_it() {
        let store = Memory::default();
        store.set("fake-secret").unwrap();
        assert!(!read_keys(&store).unwrap_err().contains("fake-secret"));
    }
}
