mod pasted;
mod saved;
mod session;
mod splitter;

use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, RwLock};

use tauri::ipc::{Channel, Response};
use tauri::Manager;

use crate::modules::fs::blocking;
use crate::modules::lsp::env::resolve_binary;
use crate::modules::workspace::{authorize_user_spawn_cwd, WorkspaceEnv, WorkspaceRegistry};
use saved::SavedSession;
use session::{PiExit, PiSession};

const HOST_EXTENSION: &str = include_str!("../../../pi-host/terax-host.ts");

pub struct PiState {
    sessions: RwLock<HashMap<u32, Arc<PiSession>>>,
    next_id: AtomicU32,
}

impl Default for PiState {
    fn default() -> Self {
        Self {
            sessions: RwLock::new(HashMap::new()),
            next_id: AtomicU32::new(1),
        }
    }
}

impl PiState {
    fn get(&self, id: u32) -> Option<Arc<PiSession>> {
        self.sessions.read().unwrap().get(&id).cloned()
    }

    fn remove(&self, id: u32) {
        self.sessions.write().unwrap().remove(&id);
    }

    pub fn kill_all(&self) {
        let drained: Vec<_> = self.sessions.write().unwrap().drain().collect();
        for (_, session) in drained {
            session.kill_tree();
        }
    }
}

struct Launch {
    binary: PathBuf,
    args: Vec<String>,
    envs: &'static [(&'static str, &'static str)],
}

fn write_host_extension(dir: &Path) -> Result<PathBuf, String> {
    let path = dir.join("terax-host.ts");
    let is_current = || std::fs::read(&path).is_ok_and(|c| c == HOST_EXTENSION.as_bytes());
    if is_current() {
        return Ok(path);
    }
    let write = || -> std::io::Result<()> {
        std::fs::create_dir_all(dir)?;
        let mut tmp = tempfile::NamedTempFile::new_in(dir)?;
        tmp.write_all(HOST_EXTENSION.as_bytes())?;
        tmp.persist(&path)?;
        Ok(())
    };
    match write() {
        // Windows can refuse the rename when another tab does the same.
        Err(e) if !is_current() => Err(format!("write {}: {e}", path.display())),
        _ => Ok(path),
    }
}

fn is_valid_profile(name: &str) -> bool {
    name.strip_prefix("pi-").is_some_and(|rest| {
        !rest.is_empty()
            && rest
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    })
}

fn is_valid_session_id(id: &str) -> bool {
    !id.is_empty()
        && !id.starts_with('-')
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn profile_script(home: &Path, name: &str) -> Result<PathBuf, String> {
    if !is_valid_profile(name) {
        return Err(format!("Invalid Pi profile name: {name:?}"));
    }
    let script = home.join(".pi-profiles").join(format!("{name}.ps1"));
    if !script.is_file() {
        return Err(format!("Pi profile not found: {name}"));
    }
    Ok(script)
}

fn add_host_extension(
    args: &mut Vec<String>,
    host_extension: Option<&Path>,
) -> &'static [(&'static str, &'static str)] {
    let Some(path) = host_extension else {
        return &[];
    };
    args.extend(["-e".into(), path.to_string_lossy().into_owned()]);
    // pi-subagents opens its screens in RPC mode only with this.
    &[("PI_SUBAGENTS_COMPONENT_UI", "1")]
}

fn resolve_launch(
    profile: Option<&str>,
    session_id: Option<&str>,
    host_extension: Option<&Path>,
) -> Result<Launch, String> {
    if let Some(id) = session_id.filter(|id| !is_valid_session_id(id)) {
        return Err(format!("Invalid Pi session ID: {id:?}"));
    }
    let (binary, mut args) = match profile {
        None => (
            resolve_binary("pi").ok_or("Pi was not found on PATH")?,
            Vec::new(),
        ),
        Some(name) => {
            let home = dirs::home_dir().ok_or("Home folder not found")?;
            let script = profile_script(&home, name)?;
            let args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]
                .map(String::from)
                .into_iter()
                .chain([script.to_string_lossy().into_owned()])
                .collect();
            (
                resolve_binary("powershell.exe").ok_or("PowerShell was not found on PATH")?,
                args,
            )
        }
    };
    args.extend(["--mode".into(), "rpc".into()]);
    if let Some(id) = session_id {
        args.extend(["--session".into(), id.into()]);
    }
    let envs = add_host_extension(&mut args, host_extension);
    Ok(Launch { binary, args, envs })
}

/// cmd.exe cannot start in a `\\?\` folder, and Pi names its session folder
/// after the exact path it is given.
fn native_cwd(canonical: &Path) -> PathBuf {
    #[cfg(windows)]
    {
        crate::modules::fs::to_canon(canonical)
            .replace('/', "\\")
            .into()
    }
    #[cfg(not(windows))]
    {
        canonical.to_path_buf()
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn pi_rpc_spawn(
    app: tauri::AppHandle,
    state: tauri::State<'_, PiState>,
    registry: tauri::State<'_, WorkspaceRegistry>,
    profile: Option<String>,
    session_id: Option<String>,
    cwd: String,
    space_id: Option<String>,
    workspace: Option<WorkspaceEnv>,
    extension_screens: Option<bool>,
    on_message: Channel<Response>,
    on_exit: Channel<PiExit>,
) -> Result<u32, String> {
    let workspace = WorkspaceEnv::from_option(workspace);
    if workspace.is_wsl() {
        return Err("Pi tabs do not support WSL workspaces yet".into());
    }
    let cwd = authorize_user_spawn_cwd(&registry, Some(&cwd), &workspace)?
        .ok_or("Pi needs a working folder")?;
    let cwd = native_cwd(&cwd);
    // cmd.exe silently falls back to C:\Windows for these.
    if cfg!(windows) && cwd.to_string_lossy().starts_with(r"\\") {
        return Err(format!(
            "Pi tabs do not support network folders: {}",
            cwd.display()
        ));
    }

    let id = state.next_id.fetch_add(1, Ordering::Relaxed);
    let session = tauri::async_runtime::spawn_blocking(move || {
        let host_extension = extension_screens
            .unwrap_or(false)
            .then(|| {
                let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
                write_host_extension(&dir.join("pi-host"))
            })
            .and_then(|written| {
                written
                    .inspect_err(|e| log::warn!("pi id={id}: no extension screens: {e}"))
                    .ok()
            });
        let launch = resolve_launch(
            profile.as_deref(),
            session_id.as_deref(),
            host_extension.as_deref(),
        )?;
        let mut envs: Vec<(&str, &str)> = launch.envs.to_vec();
        if let Some(space_id) = space_id.as_deref() {
            envs.push(("TERAX_SPACE_ID", space_id));
        }
        session::spawn(
            id,
            &launch.binary,
            &launch.args,
            &envs,
            &cwd,
            move |record| on_message.send(Response::new(record)).is_ok(),
            move |exit| {
                app.state::<PiState>().remove(id);
                if on_exit.send(exit).is_err() {
                    log::debug!("pi id={id} exit send failed (channel closed)");
                }
            },
        )
    })
    .await
    .map_err(|e| e.to_string())??;

    state.sessions.write().unwrap().insert(id, session.clone());
    // Pi can exit before the insert, when its own removal finds nothing.
    if session.exited.load(Ordering::Acquire) {
        state.remove(id);
    }
    log::info!("pi spawned id={id}");
    Ok(id)
}

// Async so a stalled Pi with a full stdin pipe blocks a worker thread, never
// the main thread.
#[tauri::command]
pub async fn pi_rpc_send(
    state: tauri::State<'_, PiState>,
    id: u32,
    message: String,
) -> Result<(), String> {
    let session = state
        .get(id)
        .ok_or_else(|| format!("Pi session {id} is not running"))?;
    tauri::async_runtime::spawn_blocking(move || session.write_message(&message))
        .await
        .map_err(|e| e.to_string())?
}

// The session stays registered until it exits, so an app exit during the grace
// period still kills it.
#[tauri::command]
pub fn pi_rpc_kill(state: tauri::State<'_, PiState>, id: u32) {
    if let Some(session) = state.get(id) {
        tauri::async_runtime::spawn_blocking(move || session.shutdown());
    }
}

/// Saves the image in the request body to a temporary file and returns its path.
#[tauri::command]
pub async fn pi_save_pasted_image(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes.clone(),
        // Tauri's fallback when its custom protocol is not available.
        tauri::ipc::InvokeBody::Json(value) => {
            serde_json::from_value(value.clone()).map_err(|e| e.to_string())?
        }
    };
    blocking(move || {
        let path = pasted::save_image(&std::env::temp_dir(), &bytes)?;
        Ok(path.to_string_lossy().into_owned())
    })
    .await
}

#[tauri::command]
pub async fn pi_list_sessions(
    cwd: String,
    workspace: Option<WorkspaceEnv>,
) -> Result<Vec<SavedSession>, String> {
    if WorkspaceEnv::from_option(workspace).is_wsl() {
        return Ok(Vec::new());
    }
    blocking(move || {
        // Same path form as `pi_rpc_spawn`, which is what Pi records.
        let Ok(cwd) = std::fs::canonicalize(&cwd) else {
            return Ok(Vec::new());
        };
        let cwd = native_cwd(&cwd);
        let env_dir = |name| std::env::var_os(name).map(PathBuf::from);
        let dir = saved::sessions_dir(
            env_dir("PI_CODING_AGENT_SESSION_DIR"),
            env_dir("PI_CODING_AGENT_DIR"),
            dirs::home_dir(),
            &cwd,
        )
        .ok_or("Home folder not found")?;
        saved::list(&dir, &cwd)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOSTILE: [&str; 8] = [
        "",
        "pi-a;calc",
        "../x",
        "--approve",
        "-",
        "a b",
        "pi-a\n",
        "pi-é",
    ];

    #[test]
    fn validates_profile_names() {
        for name in ["pi-coder", "pi-coder-pro", "pi-a_1"] {
            assert!(is_valid_profile(name), "{name:?}");
        }
        for name in HOSTILE.into_iter().chain(["pi", "pi-", "pi-../x", "xpi-a"]) {
            assert!(!is_valid_profile(name), "{name:?}");
        }
    }

    #[test]
    fn validates_session_ids() {
        for id in ["01a29faf-f8ec-7197-b1ea-fc0fbabd98ea", "abc123"] {
            assert!(is_valid_session_id(id), "{id:?}");
        }
        for id in HOSTILE.into_iter().chain(["a_b", "a.jsonl"]) {
            assert!(!is_valid_session_id(id), "{id:?}");
            assert!(resolve_launch(None, Some(id), None).is_err(), "{id:?}");
        }
    }

    #[test]
    fn a_profile_must_exist_and_errors_name_it() {
        let home = tempfile::tempdir().unwrap();
        let dir = home.path().join(".pi-profiles");
        std::fs::create_dir(&dir).unwrap();
        std::fs::write(dir.join("pi-coder.ps1"), "").unwrap();
        assert_eq!(
            profile_script(home.path(), "pi-coder").unwrap(),
            dir.join("pi-coder.ps1")
        );
        for name in ["pi-missing", "../x"] {
            assert!(profile_script(home.path(), name)
                .unwrap_err()
                .contains(name));
        }
    }

    #[test]
    fn only_extension_screens_change_the_launch() {
        let base = ["--mode".to_string(), "rpc".into()];
        let mut args = base.to_vec();
        assert!(add_host_extension(&mut args, None).is_empty());
        assert_eq!(args, base);

        let envs = add_host_extension(&mut args, Some(Path::new("a b.ts")));
        assert_eq!(args, ["--mode", "rpc", "-e", "a b.ts"]);
        assert_eq!(envs, [("PI_SUBAGENTS_COMPONENT_UI", "1")]);
    }

    #[test]
    fn writes_the_host_extension_only_when_it_differs() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("new folder");
        let path = write_host_extension(&dir).unwrap();
        let read = || std::fs::read_to_string(&path).unwrap();
        assert_eq!(read(), HOST_EXTENSION);

        let old = std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_000_000);
        let file = std::fs::File::options().write(true).open(&path).unwrap();
        file.set_modified(old).unwrap();
        drop(file);
        write_host_extension(&dir).unwrap();
        assert_eq!(path.metadata().unwrap().modified().unwrap(), old);

        std::fs::write(&path, "outdated").unwrap();
        write_host_extension(&dir).unwrap();
        assert_eq!(read(), HOST_EXTENSION);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
    }

    #[test]
    fn reports_a_folder_that_cannot_be_written() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("file");
        std::fs::write(&file, "").unwrap();
        assert!(write_host_extension(&file.join("pi-host")).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn native_cwd_drops_the_verbatim_prefix_and_keeps_backslashes() {
        for (input, expected) in [
            (r"\\?\C:\Users\A B\proj", r"C:\Users\A B\proj"),
            (r"\\?\C:\", r"C:\"),
            (r"C:\plain", r"C:\plain"),
            (r"\\?\UNC\server\share\x", r"\\server\share\x"),
        ] {
            assert_eq!(native_cwd(Path::new(input)), PathBuf::from(expected));
        }
    }
}
