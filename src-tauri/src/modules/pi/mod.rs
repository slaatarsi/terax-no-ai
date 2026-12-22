mod saved;
mod session;
mod splitter;

use std::collections::HashMap;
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

fn resolve_launch(profile: Option<&str>, session_id: Option<&str>) -> Result<Launch, String> {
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
    Ok(Launch { binary, args })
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
    workspace: Option<WorkspaceEnv>,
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
        let launch = resolve_launch(profile.as_deref(), session_id.as_deref())?;
        session::spawn(
            id,
            &launch.binary,
            &launch.args,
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
            assert!(resolve_launch(None, Some(id)).is_err(), "{id:?}");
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
