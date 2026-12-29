//! The shell's command layer on Tauri's mock runtime: the commands it registers are the ones the
//! bridge names, a core command runs through `lockra_dispatch` with the core's typed errors, the
//! webview cannot name a file path nor reach a plugin's commands, the code stream subscribes
//! through a channel, and the quick search opens the palette and ends through the shell.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::Arc;

use lockra_bridge::SHELL_COMMANDS;
use lockra_core::KdfCost;
use lockra_core::fakes::{FakeClipboard, FakeTransport, FakeUpdater};
use lockra_core::ports::{MemorySecretStore, SyncTransport, Updater};
use lockra_core::ui::{BiometricKind, InstallMethod, Notice, UiEvent};
use lockra_desktop_lib::autostart::Autostart;
use lockra_desktop_lib::browser::manifest::System;
use lockra_desktop_lib::{COMMANDS, ShellOptions, build_app, dev_biometric_requested, dev_memory_store_requested, quick_access};
use serde_json::{Value, json};
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context, noop_assets};
use tauri::webview::InvokeRequest;
use tauri::{App, Manager as _, WebviewWindow, WebviewWindowBuilder};
use tempfile::TempDir;

const PASSWORD: &str = "correct horse battery";

struct Shell {
    _dir: TempDir,
    app: App<MockRuntime>,
    webview: WebviewWindow<MockRuntime>,
}

fn shell() -> Shell {
    shell_with(None)
}

/// The shell with `updater` as its update source (none: this copy cannot update itself).
fn shell_with(updater: Option<Arc<dyn Updater>>) -> Shell {
    shell_on(updater, Some(Arc::new(FakeTransport::default())))
}

/// The shell with `updater`, and `sync` as its sync storage (none: the shell's own, lockra-remote).
fn shell_on(updater: Option<Arc<dyn Updater>>, sync: Option<Arc<dyn SyncTransport>>) -> Shell {
    let dir = tempfile::tempdir().unwrap();
    let options = ShellOptions {
        secrets: Some(Arc::new(MemorySecretStore::default())),
        clipboard: Some(Arc::new(FakeClipboard::default())),
        data_dir: Some(dir.path().join("data")),
        config_dir: Some(dir.path().join("config")),
        kdf: KdfCost::FAST_INSECURE,
        single_instance: false,
        updater,
        plugin_updates: false,
        sync,
        // A socket of the test's own (never the user's running Lockra's), no tray, and no global
        // shortcut taken from the desktop the tests run on (the shell then reports every one
        // unavailable, as on Wayland).
        browser_socket: Some(dir.path().join("run").join("browser.sock")),
        tray: false,
        global_shortcuts: false,
        // A login entry in the test's own folders (the XDG kind, files alone, on every system).
        autostart: Some(Autostart {
            system: System::Linux,
            home: dir.path().join("home"),
            config: dir.path().join("xdg"),
            program: "/opt/lockra/lockra-desktop".into(),
            #[cfg(windows)]
            registry_root: None,
        }),
    };
    let mut app = build_app(mock_builder(), options).build(mock_context(noop_assets())).unwrap();
    let webview = WebviewWindowBuilder::new(&app, "main", Default::default()).build().unwrap();
    // Tauri runs the setup hook (which starts the core and wires the window) on the first turn of
    // the event loop; the mock runtime's turn returns at once.
    #[allow(deprecated)]
    app.run_iteration(|_, _| {});
    Shell { _dir: dir, app, webview }
}

impl Shell {
    fn invoke(&self, cmd: &str, body: Value) -> Result<Value, Value> {
        let request = InvokeRequest {
            cmd: cmd.into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: if cfg!(windows) { "http://tauri.localhost" } else { "tauri://localhost" }.parse().unwrap(),
            body: InvokeBody::Json(body),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        };
        get_ipc_response(&self.webview, request).map(|body| body.deserialize::<Value>().unwrap())
    }

    fn dispatch(&self, command: Value) -> Result<Value, Value> {
        self.invoke("lockra_dispatch", json!({ "command": command }))
    }

    fn core(&self) -> lockra_core::Core {
        self.app.state::<lockra_core::Core>().inner().clone()
    }

    fn state(&self) -> Value {
        self.dispatch(json!({ "command": "app_state" })).unwrap()
    }
}

/// Wait until `check` holds, for the core's background runs; fails after ten seconds.
fn until(what: &str, check: impl Fn() -> bool) {
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
    while !check() {
        assert!(std::time::Instant::now() < deadline, "timed out waiting for {what}");
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
}

/// The `.lks` files under `root`, wherever they are.
fn snapshots(root: &std::path::Path) -> Vec<std::path::PathBuf> {
    let mut found = Vec::new();
    let mut dirs = vec![root.to_path_buf()];
    while let Some(dir) = dirs.pop() {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                dirs.push(path);
            } else {
                found.push(path);
            }
        }
    }
    found
}

/// Two computers whose cloud drive keeps one folder in sync (here, the same folder), on the
/// shell's own storage: the folder chosen as the dialog does, an invitation with the key alone.
#[test]
fn two_computers_sync_through_a_cloud_drive_folder() {
    let drive = tempfile::tempdir().unwrap();
    let create = json!({ "command": "sync_create", "storage": { "kind": "folder" }, "password": PASSWORD, "device_name": "Windows" });
    let windows = shell_on(None, None);
    windows.dispatch(json!({ "command": "vault_create", "password": PASSWORD })).unwrap();
    windows.dispatch(json!({ "command": "entry_add_uri", "uri": "otpauth://totp/GitHub:octocat?secret=JBSWY3DPEHPK3PXP&issuer=GitHub" })).unwrap();
    assert_eq!(windows.dispatch(create.clone()).unwrap_err(), json!({ "code": "sync_folder_not_chosen" }));
    windows.core().sync_choose_folder(drive.path()).unwrap();
    windows.dispatch(create).unwrap();
    assert_eq!(windows.state()["sync"]["space"]["storage"], json!({ "kind": "folder", "path": drive.path().display().to_string() }));
    let invite = windows.dispatch(json!({ "command": "sync_invite", "password": PASSWORD })).unwrap();
    assert_eq!(invite["includes_storage"], false);

    let mac = shell_on(None, None);
    mac.core().sync_choose_folder(drive.path()).unwrap();
    let source = json!({ "type": "invite", "text": invite["invite"], "storage": { "kind": "folder" } });
    mac.dispatch(json!({ "command": "sync_join", "source": source, "password": PASSWORD, "device_name": "MacBook" })).unwrap();
    until("the account on the Mac", || mac.state()["entries"].as_array().is_some_and(|e| e.iter().any(|x| x["issuer"] == "GitHub")));
    // One snapshot per device in the drive's folder, and nothing else of Lockra's once the runs
    // are done (a write in progress has its `.tmp` beside, renamed over the snapshot at its end).
    let settled = || {
        let files = snapshots(drive.path());
        files.len() == 2 && files.iter().all(|path| path.extension().and_then(|e| e.to_str()) == Some("lks"))
    };
    until("both snapshots, no write in progress", settled);
    for path in snapshots(drive.path()) {
        let Ok(bytes) = std::fs::read(&path) else { continue };
        assert!(!String::from_utf8_lossy(&bytes).contains("GitHub"), "ciphertext only");
    }
    // Back the other way, by itself: the Mac writes its new account three seconds later, and
    // Windows, watching the folder, runs a second after it changed (its next look would come
    // only fifteen seconds after its last).
    mac.dispatch(json!({ "command": "entry_add_uri", "uri": "otpauth://totp/Mail:me?secret=GEZDGNBVGY3TQOJQ&issuer=Mail" })).unwrap();
    until("the account on Windows", || windows.state()["entries"].as_array().is_some_and(|e| e.iter().any(|x| x["issuer"] == "Mail")));
}

#[test]
fn the_shell_registers_exactly_the_commands_the_bridge_names() {
    assert_eq!(COMMANDS, SHELL_COMMANDS);
}

#[test]
fn a_core_command_runs_through_lockra_dispatch() {
    let shell = shell();
    let state = shell.dispatch(json!({ "command": "app_state" })).unwrap();
    assert_eq!(state["phase"], "no_vault");
    assert_eq!(shell.dispatch(json!({ "command": "vault_create", "password": PASSWORD })).unwrap(), Value::Null);
    let added = shell.dispatch(json!({ "command": "entry_add_uri", "uri": "otpauth://totp/Example:me?secret=JBSWY3DPEHPK3PXP" })).unwrap();
    assert!(added["id"].is_string());
    let state = shell.dispatch(json!({ "command": "app_state" })).unwrap();
    assert_eq!(state["phase"], "unlocked");
    assert_eq!(state["entries"].as_array().unwrap().len(), 1);
    // Nothing the webview receives in the state carries the secret.
    assert!(!state.to_string().contains("JBSWY3DPEHPK3PXP"));
    shell.dispatch(json!({ "command": "vault_lock" })).unwrap();
    let error = shell.dispatch(json!({ "command": "vault_unlock", "password": "wrong password" })).unwrap_err();
    assert_eq!(error["code"], "wrong_password");
    shell.dispatch(json!({ "command": "vault_unlock", "password": PASSWORD })).unwrap();
    assert_eq!(shell.dispatch(json!({ "command": "app_state" })).unwrap()["phase"], "unlocked");
}

#[test]
fn security_the_webview_cannot_name_a_file_path() {
    let shell = shell();
    shell.dispatch(json!({ "command": "vault_create", "password": PASSWORD })).unwrap();
    // The core can read files, but no command the webview may send carries a path: the shell
    // rejects such a message before the core sees it (an argument error, not a core error).
    let rejected = |result: Result<Value, Value>| {
        let error = result.unwrap_err();
        assert!(error.as_str().is_some_and(|e| e.contains("invalid args")), "{error}");
    };
    rejected(shell.dispatch(json!({ "command": "import_files", "paths": ["/etc/passwd"] })));
    rejected(shell.dispatch(json!({ "command": "restore_commit", "password": PASSWORD, "mode": "merge", "path": "/tmp/x" })));
    // Neither a shell command of that name nor the dialog plugin's own commands are reachable.
    assert!(shell.invoke("import_files", json!({ "paths": ["/etc/passwd"] })).is_err());
    assert!(shell.invoke("plugin:dialog|open", json!({})).is_err());
}

#[test]
fn security_the_webview_cannot_reach_the_global_shortcut_plugin() {
    let shell = shell();
    // In, as the shell adds it once a shortcut is to be registered: its commands stay the shell's.
    quick_access::load_plugin(shell.app.handle()).unwrap();
    let channel = concat!("__", "CHANNEL__:9");
    for (command, body) in [
        ("plugin:global-shortcut|register", json!({ "shortcuts": ["Alt+K"], "handler": channel })),
        ("plugin:global-shortcut|unregister_all", json!({})),
        ("plugin:global-shortcut|is_registered", json!({ "shortcut": "Alt+K" })),
    ] {
        let error = shell.invoke(command, body).unwrap_err();
        assert!(error.as_str().is_some_and(|e| e.contains("not allowed")), "{command}: {error}");
    }
}

/// The notices the core sent since the last look.
fn palettes(events: &mut tokio::sync::broadcast::Receiver<UiEvent>) -> usize {
    std::iter::from_fn(|| events.try_recv().ok()).filter(|e| matches!(e, UiEvent::Notice { notice: Notice::OpenPalette })).count()
}

#[test]
fn the_quick_search_brings_the_palette_up_while_unlocked_and_ends_through_the_shell() {
    let shell = shell();
    let mut events = shell.core().subscribe();
    // No vault yet: the window comes up, and no palette.
    quick_access::summon(shell.app.handle());
    assert_eq!(palettes(&mut events), 0);
    shell.dispatch(json!({ "command": "vault_create", "password": PASSWORD })).unwrap();
    quick_access::summon(shell.app.handle());
    assert_eq!(palettes(&mut events), 1);
    // The palette closed, after a copy or not: the shell answers nothing, and wants to be told.
    assert_eq!(shell.invoke("quick_access_done", json!({ "copied": true })).unwrap(), Value::Null);
    assert_eq!(shell.invoke("quick_access_done", json!({ "copied": false })).unwrap(), Value::Null);
    assert!(shell.invoke("quick_access_done", json!({})).is_err());
    // Locked: the unlock screen alone.
    shell.dispatch(json!({ "command": "vault_lock" })).unwrap();
    quick_access::summon(shell.app.handle());
    assert_eq!(palettes(&mut events), 0);
}

#[test]
fn a_shortcut_the_desktop_does_not_give_is_reported_to_settings() {
    let shell = shell();
    shell.dispatch(json!({ "command": "vault_create", "password": PASSWORD })).unwrap();
    let mut settings = shell.state()["settings"].clone();
    settings["quick_access_shortcut"] = json!("CommandOrControl+Shift+Space");
    shell.dispatch(json!({ "command": "settings_set", "settings": settings })).unwrap();
    // The shell follows the state: it cannot register here, and says so.
    until("the shell's report", || shell.state()["quick_access"]["error"] == "shortcut_unavailable");
    assert_eq!(shell.state()["quick_access"]["shortcut"], "CommandOrControl+Shift+Space");
    settings["quick_access_shortcut"] = Value::Null;
    shell.dispatch(json!({ "command": "settings_set", "settings": settings })).unwrap();
    until("no shortcut", || shell.state()["quick_access"] == json!({ "shortcut": null, "error": null }));
}

#[test]
fn the_code_stream_subscribes_through_a_channel() {
    let shell = shell();
    shell.dispatch(json!({ "command": "vault_create", "password": PASSWORD })).unwrap();
    // A webview channel id, as `new Channel()` serialises it. Spelled with concat! because the
    // scaffold check reads any literal double-underscore NAME token as a template placeholder.
    let channel = concat!("__", "CHANNEL__:7");
    assert_eq!(shell.invoke("codes_subscribe", json!({ "onFrame": channel })).unwrap(), Value::Null);
    assert!(shell.invoke("codes_subscribe", json!({ "onFrame": "not a channel" })).is_err());
    assert_eq!(shell.invoke("codes_unsubscribe", json!({})).unwrap(), Value::Null);
}

#[test]
fn a_key_file_dialog_opens_only_for_a_keepass_database_waiting_in_the_import() {
    let shell = shell();
    // No vault, nothing waiting, a backup waiting: the core answers before any dialog opens.
    assert_eq!(shell.invoke("import_pick_key_file", json!({})).unwrap_err()["code"], "no_vault");
    shell.dispatch(json!({ "command": "vault_create", "password": PASSWORD })).unwrap();
    assert_eq!(shell.invoke("import_pick_key_file", json!({})).unwrap_err()["code"], "no_import");
    let backup = shell._dir.path().join("mine.lockrabackup");
    tauri::async_runtime::block_on(shell.core().backup_to(backup.clone(), None)).unwrap();
    tauri::async_runtime::block_on(shell.core().import_files(vec![backup])).unwrap();
    assert_eq!(shell.state()["import"]["awaiting"]["kind"], "backup");
    assert_eq!(shell.invoke("import_pick_key_file", json!({})).unwrap_err()["code"], "no_import");
}

#[test]
fn the_password_is_checked_before_a_plain_export_opens_its_dialog() {
    let shell = shell();
    shell.dispatch(json!({ "command": "vault_create", "password": PASSWORD })).unwrap();
    let error = shell.invoke("export_otpauth_file", json!({ "entryIds": [], "password": "wrong password" })).unwrap_err();
    assert_eq!(error["code"], "wrong_password");
}

#[test]
fn logins_export_to_a_file_only_once_the_user_and_a_plain_file_s_risk_are_checked() {
    let shell = shell();
    shell.dispatch(json!({ "command": "vault_create", "password": PASSWORD })).unwrap();
    let draft = json!({ "title": "GitHub", "username": "octocat", "password": { "type": "set", "value": "hunter2-do-not-leak" } });
    let id = shell.dispatch(json!({ "command": "item_add", "draft": draft })).unwrap()["id"].clone();
    let export = |format: &str, password: &str, acknowledged: bool, kdbx: Option<&str>| {
        let body = json!({ "ids": [id.clone()], "format": format, "password": password, "acknowledged": acknowledged, "kdbxPassword": kdbx });
        shell.invoke("export_items_file", body).unwrap_err()["code"].clone()
    };
    // Every answer comes before the save dialog would open.
    assert_eq!(export("csv", PASSWORD, false, None), "export_acknowledge_needed");
    assert_eq!(export("csv", "wrong password", true, None), "wrong_password");
    assert_eq!(export("kdbx", PASSWORD, false, Some("short")), "password_too_short");
    assert_eq!(export("kdbx", "wrong password", false, Some("a database password")), "wrong_password");
    let nothing = json!({ "ids": [], "format": "kdbx", "password": PASSWORD, "acknowledged": false, "kdbxPassword": "a database password" });
    assert_eq!(shell.invoke("export_items_file", nothing).unwrap_err()["code"], "export_nothing");
    // No command of the core's hands the webview the file instead.
    let rejected = shell.dispatch(json!({ "command": "export_items_file", "ids": [id.clone()], "format": "csv" })).unwrap_err();
    assert!(rejected.as_str().is_some_and(|e| e.contains("invalid args")), "{rejected}");
}

#[test]
fn a_qr_code_is_saved_only_after_the_secret_was_shown_and_the_risk_agreed_to() {
    let shell = shell();
    shell.dispatch(json!({ "command": "vault_create", "password": PASSWORD })).unwrap();
    let id = shell.dispatch(json!({ "command": "entry_add_uri", "uri": "otpauth://totp/Example:me?secret=JBSWY3DPEHPK3PXP" })).unwrap()["id"].clone();
    let save = |acknowledged: bool| shell.invoke("entry_qr_save", json!({ "id": id.clone(), "acknowledged": acknowledged })).unwrap_err()["code"].clone();
    // Every answer comes before the save dialog would open.
    assert_eq!(save(false), "export_acknowledge_needed");
    assert_eq!(save(true), "reveal_expired");
    // No command of the core's hands the webview the image instead.
    let rejected = shell.dispatch(json!({ "command": "entry_qr_save", "id": id.clone(), "acknowledged": true })).unwrap_err();
    assert!(rejected.as_str().is_some_and(|e| e.contains("invalid args")), "{rejected}");
}

#[test]
fn the_update_commands_run_through_lockra_dispatch() {
    // A build without an update source refuses, with the core's code.
    let shell = shell();
    let state = shell.dispatch(json!({ "command": "app_state" })).unwrap();
    assert_eq!(state["update"], json!({ "method": null, "status": { "state": "idle" } }));
    assert_eq!(shell.dispatch(json!({ "command": "update_check" })).unwrap_err(), json!({ "code": "update_unavailable" }));

    let updater = Arc::new(FakeUpdater::installed(InstallMethod::Msi));
    *updater.check.lock() = Ok(Some(FakeUpdater::release("0.2.0")));
    let shell = shell_with(Some(updater.clone()));
    assert_eq!(shell.dispatch(json!({ "command": "update_check" })).unwrap(), Value::Null);
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
    let update = loop {
        let update = shell.dispatch(json!({ "command": "app_state" })).unwrap()["update"].clone();
        if update["status"]["state"] == "available" || std::time::Instant::now() > deadline {
            break update;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    };
    assert_eq!(update["method"], "msi");
    assert_eq!(update["status"]["version"], "0.2.0");
    assert_eq!(updater.calls(), ["check"]);
}

#[test]
fn only_a_debug_build_may_keep_the_keychain_in_memory() {
    assert!(dev_memory_store_requested(Some("memory"), true));
    assert!(!dev_memory_store_requested(Some("memory"), false));
    assert!(!dev_memory_store_requested(Some("file"), true));
    assert!(!dev_memory_store_requested(None, true));
}

#[test]
fn only_a_debug_build_may_stand_in_for_touch_id_or_windows_hello() {
    assert_eq!(dev_biometric_requested(Some("touch_id"), true), Some(BiometricKind::TouchId));
    assert_eq!(dev_biometric_requested(Some("windows_hello"), true), Some(BiometricKind::WindowsHello));
    assert_eq!(dev_biometric_requested(Some("touch_id"), false), None);
    assert_eq!(dev_biometric_requested(Some("windows_hello"), false), None);
    assert_eq!(dev_biometric_requested(Some("face"), true), None);
    assert_eq!(dev_biometric_requested(None, true), None);
}

#[test]
fn starting_at_login_is_turned_on_and_off_in_the_system_s_own_entry() {
    let shell = shell();
    assert_eq!(shell.invoke("autostart_get", json!({})).unwrap(), json!(false));
    assert_eq!(shell.invoke("autostart_set", json!({ "on": true })).unwrap(), json!(true));
    let entry = std::fs::read_to_string(shell._dir.path().join("xdg/autostart/lockra-autostart.desktop")).unwrap();
    assert!(entry.contains("\nExec=/opt/lockra/lockra-desktop --autostart\n"), "{entry}");
    assert_eq!(shell.invoke("autostart_get", json!({})).unwrap(), json!(true));
    assert_eq!(shell.invoke("autostart_set", json!({ "on": false })).unwrap(), json!(false));
    assert!(!shell._dir.path().join("xdg/autostart/lockra-autostart.desktop").exists());
}
