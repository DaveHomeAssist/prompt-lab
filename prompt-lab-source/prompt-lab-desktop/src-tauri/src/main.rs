// Prevents additional console window on Windows in release
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod account_auth;
mod diagnostics;
mod diagnostics_store;
mod highlight;
mod provider_keys;
use tauri::{Emitter, Manager};
use tauri::menu::{Menu, MenuItem, MenuItemKind};

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(account_auth::SignInState::default())
        .manage(account_auth::ClerkSessionState::default())
        .manage(highlight::HighlightState::new())
        .invoke_handler(tauri::generate_handler![diagnostics::diagnostics_record, diagnostics::diagnostics_heartbeat, diagnostics::diagnostics_read, diagnostics::diagnostics_prepare, diagnostics::diagnostics_export, diagnostics::diagnostics_open_issue, account_auth::account_oauth_begin, account_auth::account_oauth_finish, account_auth::account_access_token, account_auth::account_sync_session, account_auth::account_sign_out, highlight::highlight_configure, highlight::highlight_accept, highlight::highlight_cancel, highlight::highlight_take_payload, provider_keys::provider_keys_read, provider_keys::provider_keys_write])
        .setup(|app| {
            app.manage(diagnostics::initialize(app.handle()));
            highlight::install(app.handle())?;
            let menu = Menu::default(app.handle())?;
            for item in menu.items()? {
                if let MenuItemKind::Submenu(help) = item {
                    if help.text()? == "Help" {
                        help.append(&MenuItem::with_id(app, "report-problem", "Report a problem…", true, None::<&str>)?)?;
                        help.append(&MenuItem::with_id(app, "export-diagnostics", "Export diagnostics and open folder", true, None::<&str>)?)?;
                    }
                }
            }
            app.set_menu(menu)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            if event.id() == "report-problem" { let _ = app.emit("promptlab:report-problem", ()); }
            if event.id() == "export-diagnostics" {
                let result = app.state::<diagnostics::Diagnostics>().export();
                if let Ok(path) = &result { diagnostics::reveal_report(path); }
                if let Some(MenuItemKind::MenuItem(item)) = app.menu().and_then(|menu| menu.get("export-diagnostics")) {
                    let _ = item.set_text(if result.is_ok() { "Export diagnostics and open folder" } else { "Export failed — restart and try again" });
                }
                let _ = app.emit("promptlab:native-export", result);
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Prompt Lab")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event { app.state::<diagnostics::Diagnostics>().finish(); }
        });
}
