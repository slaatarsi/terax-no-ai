//! Updates from the user's own builds. `pnpm release:local` bakes a build ID
//! into the app and records the installer; every other build has no ID and so
//! never offers an update. Nothing here uses the network.

use serde::Deserialize;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

const BUILD_ID: Option<&str> = option_env!("TERAX_LOCAL_BUILD_ID");
const MANIFEST: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/target/local-update.json");

#[derive(Debug, Deserialize, PartialEq)]
struct Update {
    /// When the build started, in Unix milliseconds.
    id: String,
    installer: PathBuf,
}

/// The installer to run once the app has exited.
#[derive(Default)]
pub struct LocalUpdateState(Mutex<Option<PathBuf>>);

fn newer_build(manifest: &str, own_id: &str) -> Option<Update> {
    let update: Update = serde_json::from_str(manifest).ok()?;
    let newer = update.id.parse::<u64>().ok()? > own_id.parse::<u64>().ok()?;
    newer.then_some(update)
}

fn available() -> Option<Update> {
    let own_id = BUILD_ID?;
    let manifest = std::fs::read_to_string(MANIFEST).ok()?;
    newer_build(&manifest, own_id).filter(|update| update.installer.is_file())
}

/// The ID of a newer local build, if there is one.
#[tauri::command]
pub fn local_update_check() -> Option<String> {
    available().map(|update| update.id)
}

/// Closes the app, which still asks about unsaved files, and then installs.
#[tauri::command]
pub fn local_update_install(
    app: AppHandle,
    state: State<'_, LocalUpdateState>,
) -> Result<(), String> {
    let update = available().ok_or("The update is no longer there. Build it again.")?;
    let main = app
        .get_webview_window("main")
        .ok_or("The main window is not open.")?;
    *state.0.lock().expect("LocalUpdateState mutex poisoned") = Some(update.installer);
    // It would cover the question about unsaved files.
    if let Some(settings) = app.get_webview_window("settings") {
        let _ = settings.close();
    }
    let _ = main.set_focus();
    main.close().map_err(|error| error.to_string())
}

pub fn is_pending(app: &AppHandle) -> bool {
    app.try_state::<LocalUpdateState>()
        .is_some_and(|state| state.0.lock().is_ok_and(|pending| pending.is_some()))
}

pub fn run_pending(app: &AppHandle) {
    let Some(state) = app.try_state::<LocalUpdateState>() else {
        return;
    };
    let pending = state.0.lock().ok().and_then(|mut pending| pending.take());
    let Some(installer) = pending else { return };
    // Progress window only, start Terax afterwards, keep the user's settings.
    if let Err(error) = std::process::Command::new(&installer)
        .args(["/P", "/R", "/UPDATE"])
        .spawn()
    {
        log::error!("could not start {}: {error}", installer.display());
    }
}

#[cfg(test)]
mod tests {
    use super::newer_build;

    #[test]
    fn offers_only_newer_builds() {
        let manifest = r#"{"id":"200","installer":"C:\\t\\setup.exe"}"#;
        assert_eq!(newer_build(manifest, "100").expect("newer").id, "200");
        assert_eq!(newer_build(manifest, "200"), None);
        assert_eq!(newer_build(manifest, "300"), None);
        assert_eq!(newer_build("{", "100"), None);
        assert_eq!(newer_build(r#"{"id":"x","installer":"a"}"#, "100"), None);
    }
}
