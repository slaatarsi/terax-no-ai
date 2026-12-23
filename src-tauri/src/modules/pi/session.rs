use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::{ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use shared_child::SharedChild;

use super::splitter::{RecordSplitter, MAX_RECORD};
#[cfg(windows)]
use crate::modules::proc::job::ProcessJob;

const READ_BUF: usize = 32 * 1024;
const STDERR_LINE_CAP: usize = 512;
const STDERR_TAIL_LINES: usize = 20;
const EXIT_GRACE: Duration = Duration::from_secs(2);
const DRAIN_GRACE: Duration = Duration::from_millis(500);
const THREAD_STACK: usize = 256 * 1024;

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PiExit {
    pub code: Option<i32>,
    pub stderr_tail: String,
}

#[derive(Default)]
struct StderrTail(Mutex<VecDeque<String>>);

impl StderrTail {
    fn push(&self, line: String) {
        let mut lines = self.0.lock().unwrap();
        if lines.len() >= STDERR_TAIL_LINES {
            lines.pop_front();
        }
        lines.push_back(line);
    }

    fn text(&self) -> String {
        Vec::from(self.0.lock().unwrap().clone()).join("\n")
    }
}

pub struct PiSession {
    #[cfg(windows)]
    job: Mutex<Option<ProcessJob>>,
    child: SharedChild,
    stdin: Mutex<Option<ChildStdin>>,
    tree_killed: AtomicBool,
    pub(super) exited: AtomicBool,
}

impl PiSession {
    pub fn write_message(&self, message: &str) -> Result<(), String> {
        if message.contains(['\n', '\r']) {
            return Err("Pi message must not contain line breaks".into());
        }
        let mut guard = self.stdin.lock().unwrap();
        let stdin = guard.as_mut().ok_or("Pi session is closed")?;
        stdin
            .write_all(format!("{message}\n").as_bytes())
            .and_then(|_| stdin.flush())
            .map_err(|e| format!("Could not write to Pi: {e}"))
    }

    /// Blocks for up to `EXIT_GRACE`.
    pub fn shutdown(&self) {
        let deadline = Instant::now() + EXIT_GRACE;
        // A write to a stalled Pi holds the lock until the tree is killed.
        while !self.try_close_stdin() && Instant::now() < deadline {
            thread::sleep(Duration::from_millis(10));
        }
        let _ = self.child.wait_deadline(deadline);
        self.kill_tree();
    }

    fn try_close_stdin(&self) -> bool {
        self.stdin.try_lock().map(|mut stdin| *stdin = None).is_ok()
    }

    /// `pi` runs behind a cmd.exe or PowerShell wrapper on Windows, so killing
    /// only the child would leave Pi itself running.
    pub fn kill_tree(&self) {
        if self.tree_killed.swap(true, Ordering::AcqRel) {
            return;
        }
        self.try_close_stdin();
        #[cfg(unix)]
        unsafe {
            libc::kill(-(self.child.id() as libc::pid_t), libc::SIGKILL);
        }
        let _ = self.child.kill();
        #[cfg(windows)]
        drop(self.job.lock().unwrap().take());
    }
}

fn spawn_thread(
    name: String,
    work: impl FnOnce() + Send + 'static,
) -> Result<thread::JoinHandle<()>, String> {
    thread::Builder::new()
        .name(name)
        .stack_size(THREAD_STACK)
        .spawn(work)
        .map_err(|e| e.to_string())
}

/// `on_record` returns false once nobody is listening, which ends the session.
pub fn spawn(
    id: u32,
    binary: &Path,
    args: &[String],
    envs: &[(&str, &str)],
    cwd: &Path,
    on_record: impl Fn(Vec<u8>) -> bool + Send + 'static,
    on_exit: impl FnOnce(PiExit) + Send + 'static,
) -> Result<Arc<PiSession>, String> {
    let mut cmd = Command::new(binary);
    cmd.args(args)
        .current_dir(cwd)
        .envs(crate::modules::lsp::env::server_env_overlay())
        .envs(envs.iter().copied())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    crate::modules::proc::hide_console(&mut cmd);
    #[cfg(unix)]
    unsafe {
        use std::os::unix::process::CommandExt;
        cmd.pre_exec(|| {
            libc::setpgid(0, 0);
            Ok(())
        });
    }

    let child = SharedChild::spawn(&mut cmd)
        .map_err(|e| format!("Could not start {}: {e}", binary.display()))?;
    #[cfg(windows)]
    let job = ProcessJob::create_for(child.id())
        .inspect_err(|e| log::warn!("pi job-object setup failed for pid={}: {e}", child.id()))
        .ok();
    let stdin = child.take_stdin();
    let stdout = child.take_stdout();
    let stderr = child.take_stderr();
    let session = Arc::new(PiSession {
        #[cfg(windows)]
        job: Mutex::new(job),
        child,
        stdin: Mutex::new(stdin),
        tree_killed: AtomicBool::new(false),
        exited: AtomicBool::new(false),
    });

    let started = stdout
        .zip(stderr)
        .ok_or_else(|| "Pi output pipes are missing".to_string())
        .and_then(|(stdout, stderr)| {
            start_threads(id, &session, stdout, stderr, on_record, on_exit)
        });
    if let Err(e) = started {
        session.kill_tree();
        return Err(e);
    }
    Ok(session)
}

fn start_threads(
    id: u32,
    session: &Arc<PiSession>,
    mut stdout: impl Read + Send + 'static,
    stderr: impl Read + Send + 'static,
    on_record: impl Fn(Vec<u8>) -> bool + Send + 'static,
    on_exit: impl FnOnce(PiExit) + Send + 'static,
) -> Result<(), String> {
    let tail = Arc::new(StderrTail::default());

    let stderr_tail = tail.clone();
    let stderr_thread = spawn_thread(format!("terax-pi-stderr-{id}"), move || {
        read_stderr(stderr, &stderr_tail)
    })?;

    let reader_session = session.clone();
    let reader_tail = tail.clone();
    let reader_thread = spawn_thread(format!("terax-pi-reader-{id}"), move || {
        let mut splitter = RecordSplitter::new(MAX_RECORD);
        let mut buf = [0u8; READ_BUF];
        loop {
            let n = match stdout.read(&mut buf) {
                Ok(0) => return,
                Ok(n) => n,
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(e) => {
                    log::debug!("pi id={id} stdout ended: {e}");
                    return;
                }
            };
            match splitter.push(&buf[..n]) {
                Ok(records) => {
                    for record in records {
                        if !on_record(record) {
                            log::info!("pi id={id}: channel closed; killing Pi");
                            reader_session.kill_tree();
                            return;
                        }
                    }
                }
                Err(e) => {
                    log::error!("pi id={id}: {e}; killing Pi");
                    reader_tail.push(e);
                    reader_session.kill_tree();
                    return;
                }
            }
        }
    })?;

    let session = session.clone();
    spawn_thread(format!("terax-pi-waiter-{id}"), move || {
        let code = match session.child.wait() {
            Ok(status) => status.code(),
            Err(e) => {
                log::warn!("pi id={id} wait failed: {e}");
                None
            }
        };
        session.exited.store(true, Ordering::Release);
        // Leftover children would keep the output pipes open.
        session.kill_tree();
        let deadline = Instant::now() + DRAIN_GRACE;
        while Instant::now() < deadline
            && !(reader_thread.is_finished() && stderr_thread.is_finished())
        {
            thread::sleep(Duration::from_millis(10));
        }
        log::info!("pi id={id} exited code={code:?}");
        on_exit(PiExit {
            code,
            stderr_tail: tail.text(),
        });
    })?;
    Ok(())
}

fn read_stderr(stderr: impl Read, tail: &StderrTail) {
    let mut stderr = BufReader::new(stderr);
    let mut line = Vec::new();
    loop {
        // Capped so output without line breaks cannot grow the buffer.
        match stderr
            .by_ref()
            .take(STDERR_LINE_CAP as u64)
            .read_until(b'\n', &mut line)
        {
            Ok(0) | Err(_) => return,
            Ok(_) => {}
        }
        let text = String::from_utf8_lossy(&line);
        let text = text.trim_end();
        if !text.is_empty() {
            tail.push(text.to_string());
        }
        line.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    fn shell(script: &str) -> (std::path::PathBuf, Vec<String>) {
        let (shell, flag) = if cfg!(windows) {
            ("cmd.exe", "/C")
        } else {
            ("sh", "-c")
        };
        let binary = crate::modules::lsp::env::resolve_binary(shell).unwrap();
        (binary, vec![flag.into(), script.into()])
    }

    #[test]
    fn stderr_tail_keeps_only_the_last_lines() {
        let tail = StderrTail::default();
        let input: String = (0..30).map(|i| format!("line {i}\r\n\n")).collect();
        read_stderr(input.as_bytes(), &tail);
        let text = tail.text();
        assert_eq!(text.lines().count(), STDERR_TAIL_LINES);
        assert!(text.starts_with("line 10\n") && text.ends_with("line 29"));
    }

    #[test]
    fn reports_records_exit_code_and_stderr() {
        let (binary, args) = shell("echo {}&& echo oops>&2&& exit 3");
        let (record_tx, records) = mpsc::channel();
        let (exit_tx, exit) = mpsc::channel();
        let cwd = tempfile::tempdir().unwrap();
        let session = spawn(
            1,
            &binary,
            &args,
            &[],
            cwd.path(),
            move |r| record_tx.send(r).is_ok(),
            move |e| exit_tx.send(e).unwrap(),
        )
        .unwrap();
        let exit = exit.recv_timeout(Duration::from_secs(10)).unwrap();
        assert_eq!(exit.code, Some(3));
        assert_eq!(exit.stderr_tail, "oops");
        assert_eq!(records.try_iter().collect::<Vec<_>>(), [b"{}"]);
        assert!(session.write_message("{}").is_err());
    }

    #[test]
    fn shutdown_kills_a_tree_that_ignores_stdin_closing() {
        let (binary, args) = shell(if cfg!(windows) {
            "ping -n 30 127.0.0.1"
        } else {
            "sleep 30; true"
        });
        let (exit_tx, exit) = mpsc::channel();
        let cwd = tempfile::tempdir().unwrap();
        let session = spawn(
            1,
            &binary,
            &args,
            &[],
            cwd.path(),
            |_| true,
            move |e| exit_tx.send(e).unwrap(),
        )
        .unwrap();
        assert!(session.write_message("a\nb").is_err());
        assert!(session.write_message("a\rb").is_err());
        let started = Instant::now();
        session.shutdown();
        assert!(started.elapsed() >= EXIT_GRACE - Duration::from_millis(50));
        exit.recv_timeout(Duration::from_secs(5)).unwrap();
        // The reader ends only once every process holding stdout is gone.
        let deadline = Instant::now() + Duration::from_secs(5);
        while Arc::strong_count(&session) > 1 {
            assert!(Instant::now() < deadline, "a child outlived the shutdown");
            thread::sleep(Duration::from_millis(10));
        }
    }

    #[test]
    #[ignore = "starts the installed Pi"]
    fn real_pi_answers_get_state_and_exits_on_stdin_close() {
        let launch = super::super::resolve_launch(None, None, None).unwrap();
        let mut args = launch.args;
        args.push("--no-session".into());
        let cwd = tempfile::tempdir().unwrap();
        let cwd_path = super::super::native_cwd(&cwd.path().canonicalize().unwrap());
        let (record_tx, records) = mpsc::channel();
        let (exit_tx, exit) = mpsc::channel();
        let session = spawn(
            1,
            &launch.binary,
            &args,
            &[],
            &cwd_path,
            move |r| record_tx.send(r).is_ok(),
            move |e| exit_tx.send(e).unwrap(),
        )
        .unwrap();
        session
            .write_message(r#"{"id":"1","type":"get_state"}"#)
            .unwrap();
        let deadline = Instant::now() + Duration::from_secs(60);
        let response = loop {
            let left = deadline.saturating_duration_since(Instant::now());
            let record = records
                .recv_timeout(left)
                .unwrap_or_else(|e| panic!("no get_state response: {e}"));
            let value: serde_json::Value = serde_json::from_slice(&record).unwrap();
            if value["id"] == "1" {
                break value;
            }
        };
        assert_eq!(response["type"], "response");
        assert_eq!(response["command"], "get_state");
        assert_eq!(response["success"], true);

        assert!(session.try_close_stdin());
        let exit = exit.recv_timeout(Duration::from_secs(15)).unwrap();
        assert_eq!(exit.code, Some(0), "{}", exit.stderr_tail);
    }

    struct RealPi {
        session: Arc<PiSession>,
        records: mpsc::Receiver<Vec<u8>>,
        screens: Vec<serde_json::Value>,
        sequences: Vec<serde_json::Value>,
        mcp: Vec<serde_json::Value>,
        request: String,
    }

    impl RealPi {
        fn send(&self, message: serde_json::Value) {
            self.session.write_message(&message.to_string()).unwrap();
        }

        fn answer(&self, messages: serde_json::Value) {
            self.send(serde_json::json!({
                "type": "extension_ui_response",
                "id": self.request,
                "value": messages.to_string(),
            }));
        }

        /// Reads records until one matches, and keeps the screen messages.
        fn wait(&mut self, what: &str, matches: impl Fn(&serde_json::Value) -> bool) {
            let deadline = Instant::now() + Duration::from_secs(60);
            loop {
                let left = deadline.saturating_duration_since(Instant::now());
                let record = self
                    .records
                    .recv_timeout(left)
                    .unwrap_or_else(|e| panic!("no {what}: {e}; screens: {:?}", self.screens));
                let mut value: serde_json::Value = serde_json::from_slice(&record).unwrap();
                assert_ne!(value["type"], "extension_error", "{value}");
                if value["widgetKey"] == "terax:screen" {
                    let line = value["widgetLines"][0].as_str().unwrap();
                    value = serde_json::from_str(line).unwrap();
                    self.screens.push(value.clone());
                }
                if value["widgetKey"] == "terax:sequence" {
                    let line = value["widgetLines"][0].as_str().unwrap();
                    self.sequences.push(serde_json::from_str(line).unwrap());
                }
                if value["widgetKey"] == "terax:mcp" {
                    let line = value["widgetLines"][0].as_str().unwrap();
                    self.mcp.push(serde_json::from_str(line).unwrap());
                }
                if matches(&value) {
                    return;
                }
            }
        }

        fn wait_request(&mut self, id: u64) {
            let request = std::cell::RefCell::new(String::new());
            self.wait("input request", |v| {
                let found = v["method"] == "input" && v["title"] == format!("terax:screen:{id}");
                if found {
                    *request.borrow_mut() = v["id"].as_str().unwrap().into();
                }
                found
            });
            self.request = request.into_inner();
        }

        fn wait_text(&mut self, text: &str) {
            self.wait(text, |v| {
                v["type"] == "data" && v["data"].as_str().unwrap().contains(text)
            });
        }

        fn open(&mut self, kind: &str, id: u64) {
            self.send(serde_json::json!({
                "type": "prompt", "message": format!("/screen {kind}")
            }));
            let open = serde_json::json!({
                "id": id, "type": "open", "overlay": kind == "overlay"
            });
            self.wait("open", |v| *v == open);
            self.wait_request(id);
        }

        fn set_sequence(&self, status: &str) {
            self.send(serde_json::json!({
                "type": "prompt", "message": format!("/fake-sequence {status}")
            }));
        }

        fn wait_sequence(&mut self) {
            self.wait("sequence", |v| v["widgetKey"] == "terax:sequence");
        }

        /// Runs a command and returns what it made the helper report on MCP.
        fn run_mcp(&mut self, command: &str) -> Vec<serde_json::Value> {
            self.send(serde_json::json!({
                "id": command, "type": "prompt", "message": command
            }));
            self.wait(command, |v| {
                v["id"] == command && v["data"]["disposition"] == "handled"
            });
            std::mem::take(&mut self.mcp)
        }

        fn wait_result(&mut self, id: u64, result: &str) {
            self.wait(result, |v| {
                v["method"] == "notify" && v["message"] == result
            });
            let types: Vec<_> = self
                .screens
                .iter()
                .filter(|v| v["id"] == id)
                .map(|v| v["type"].as_str().unwrap())
                .collect();
            assert_eq!(types.iter().filter(|t| **t == "close").count(), 1);
            assert_eq!(types.last(), Some(&"close"));
        }
    }

    #[test]
    #[ignore = "starts the installed Pi"]
    fn real_pi_shows_extension_screens() {
        use serde_json::json;

        let dir = tempfile::Builder::new()
            .prefix("terax pi host")
            .tempdir()
            .unwrap();
        let helper = super::super::write_host_extension(dir.path()).unwrap();
        let launch = super::super::resolve_launch(None, None, Some(&helper)).unwrap();
        let mut args = launch.args;
        args.extend(["-ne", "--no-session", "-e"].map(String::from));
        args.push(concat!(env!("CARGO_MANIFEST_DIR"), "/pi-host/test-fixture.ts").into());
        let cwd = super::super::native_cwd(&dir.path().canonicalize().unwrap());
        let (record_tx, records) = mpsc::channel();
        let (exit_tx, exit) = mpsc::channel();
        let session = spawn(
            1,
            &launch.binary,
            &args,
            launch.envs,
            &cwd,
            move |r| record_tx.send(r).is_ok(),
            move |e| exit_tx.send(e).unwrap(),
        )
        .unwrap();
        let mut pi = RealPi {
            session,
            records,
            screens: Vec::new(),
            sequences: Vec::new(),
            mcp: Vec::new(),
            request: String::new(),
        };

        for (id, kind) in [(1, "inline"), (2, "overlay")] {
            pi.open(kind, id);
            pi.wait_text("width=80 keys=");
            pi.answer(json!([{ "type": "resize", "cols": 60, "rows": 20 }]));
            pi.wait_request(id);
            pi.wait_text("width=60 keys=");
            pi.send(json!({
                "type": "extension_ui_response", "id": pi.request, "value": "not json"
            }));
            pi.wait_request(id);
            pi.answer(json!([
                null,
                { "type": "resize", "cols": 0, "rows": "x" },
                { "type": "input", "data": "a" },
                { "type": "input", "data": "q" },
                { "type": "input", "data": "z" },
            ]));
            pi.wait_result(id, "result=aq disposed=1");
        }

        pi.open("inline", 3);
        pi.answer(json!([{ "type": "close" }]));
        pi.wait_result(3, "result=undefined disposed=1");

        pi.open("inline", 4);
        pi.send(json!({
            "type": "extension_ui_response", "id": pi.request, "cancelled": true
        }));
        pi.wait_result(4, "result=undefined disposed=1");

        pi.open("error", 5);
        pi.wait_result(5, "error=boom disposed=0");

        // Longer than the interval at which the helper looks for changes.
        let several_looks = Duration::from_millis(2500);
        pi.set_sequence("running");
        pi.wait_sequence();
        pi.set_sequence("running");
        std::thread::sleep(several_looks);
        pi.set_sequence("completed");
        pi.wait_sequence();

        pi.send(json!({ "id": "new", "type": "new_session" }));
        pi.wait("new session", |v| v["id"] == "new" && v["success"] == true);
        std::thread::sleep(several_looks);
        pi.set_sequence("failed");
        pi.wait_sequence();
        let statuses: Vec<_> = pi.sequences.iter().map(|run| &run["status"]).collect();
        assert_eq!(statuses, ["running", "completed", "failed"]);
        assert_eq!(pi.sequences[0]["steps"][0]["path"], "specs/01-a.md");

        let servers = |status: &str| json!({ "servers": [{ "name": "a b", "status": status, "toolCount": 2 }] });
        let refresh = r#"/terax:mcp {"refresh":true}"#;
        assert!(pi.run_mcp(refresh).is_empty());
        assert_eq!(pi.run_mcp("/fake-mcp cached"), [servers("cached")]);
        assert!(pi.run_mcp("/fake-mcp cached").is_empty());
        assert!(pi.run_mcp("/fake-mcp").is_empty());
        assert_eq!(pi.run_mcp(refresh), [servers("cached")]);
        assert_eq!(
            pi.run_mcp(r#"/terax:mcp {"quiet":true}"#),
            [json!({ "quiet": true })]
        );
        assert!(pi.run_mcp(r#"/terax:mcp {"reload":true}"#).is_empty());
        assert_eq!(pi.run_mcp("/fake-mcp disabled"), [servers("disabled")]);

        pi.open("overlay", 6);
        pi.wait_text("width=80 keys=");

        assert!(pi.session.try_close_stdin());
        let exit = exit.recv_timeout(Duration::from_secs(15)).unwrap();
        assert_eq!(exit.code, Some(0), "{}", exit.stderr_tail);
        pi.wait("close on exit", |v| v["id"] == 6 && v["type"] == "close");
    }
}
