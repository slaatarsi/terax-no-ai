//! Reads the session files Pi saves. Never writes to them, and never logs their
//! content: they are private conversations.

use std::cmp::Reverse;
use std::fs::File;
use std::io::{self, BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use memchr::memmem;
use serde::Serialize;
use serde_json::Value;

const MAX_SESSIONS: usize = 50;
const MAX_PROMPT_CHARS: usize = 200;

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedSession {
    id: String,
    name: Option<String>,
    first_prompt: Option<String>,
    modified_ms: u64,
}

/// Pi's own folder encoding. Ambiguous: `a-b` and `a/b` share a folder.
fn encode_cwd(cwd: &str) -> String {
    let path = cwd.strip_prefix(['/', '\\']).unwrap_or(cwd);
    format!("--{}--", path.replace(['/', '\\', ':'], "-"))
}

/// The folder holding the sessions of `cwd`. Pi uses `session_dir` as is, with
/// the sessions of every project side by side; only its default root is split
/// into one folder per project.
pub fn sessions_dir(
    session_dir: Option<PathBuf>,
    agent_dir: Option<PathBuf>,
    home: Option<PathBuf>,
    cwd: &Path,
) -> Option<PathBuf> {
    let set = |dir: &PathBuf| !dir.as_os_str().is_empty();
    session_dir.filter(set).or_else(|| {
        let agent_dir = agent_dir
            .filter(set)
            .or_else(|| Some(home?.join(".pi").join("agent")))?;
        Some(
            agent_dir
                .join("sessions")
                .join(encode_cwd(&cwd.to_string_lossy())),
        )
    })
}

pub fn list(dir: &Path, cwd: &Path) -> Result<Vec<SavedSession>, String> {
    let entries = match std::fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("Cannot read the Pi sessions folder: {e}")),
    };
    let mut files: Vec<(u64, PathBuf)> = entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            if path.extension()? != "jsonl" {
                return None;
            }
            let meta = entry.metadata().ok().filter(|meta| meta.is_file())?;
            let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
            Some((modified.as_millis() as u64, path))
        })
        .collect();
    files.sort_unstable_by_key(|(modified_ms, _)| Reverse(*modified_ms));

    // Lazy, so files past the limit are never opened. A skipped file costs one
    // line and does not use up a place.
    let cwd = cwd.to_string_lossy();
    Ok(files
        .into_iter()
        .filter_map(|(modified_ms, path)| {
            read_session(File::open(path).ok()?, &cwd, modified_ms)
                .ok()
                .flatten()
        })
        .take(MAX_SESSIONS)
        .collect())
}

fn read_session(file: File, cwd: &str, modified_ms: u64) -> io::Result<Option<SavedSession>> {
    let mut reader = BufReader::with_capacity(64 * 1024, file);
    let mut line = Vec::new();
    reader.read_until(b'\n', &mut line)?;
    let header: Value = serde_json::from_slice(&line).unwrap_or_default();
    let (Some("session"), Some(id), Some(header_cwd)) = (
        header["type"].as_str(),
        header["id"].as_str(),
        header["cwd"].as_str(),
    ) else {
        return Ok(None);
    };
    if !same_path(header_cwd, cwd) {
        return Ok(None);
    }

    let mut name = None;
    let mut first_prompt = None;
    // Quotes inside JSON text are escaped, so these only match real strings.
    let info_marker = memmem::Finder::new(br#""session_info""#);
    let user_marker = memmem::Finder::new(br#""user""#);
    loop {
        line.clear();
        if reader.read_until(b'\n', &mut line)? == 0 {
            break;
        }
        let relevant = info_marker.find(&line).is_some()
            || (first_prompt.is_none() && user_marker.find(&line).is_some());
        if !relevant {
            continue;
        }
        let Ok(entry) = serde_json::from_slice::<Value>(&line) else {
            continue;
        };
        match entry["type"].as_str() {
            // An empty name clears the earlier one.
            Some("session_info") => {
                name = entry["name"]
                    .as_str()
                    .map(str::trim)
                    .filter(|name| !name.is_empty())
                    .map(String::from);
            }
            Some("message") if first_prompt.is_none() && entry["message"]["role"] == "user" => {
                first_prompt = prompt_preview(&entry["message"]["content"]);
            }
            _ => {}
        }
    }
    Ok(Some(SavedSession {
        id: id.to_owned(),
        name,
        first_prompt,
        modified_ms,
    }))
}

fn same_path(a: &str, b: &str) -> bool {
    if cfg!(windows) {
        a.to_lowercase() == b.to_lowercase()
    } else {
        a == b
    }
}

fn prompt_preview(content: &Value) -> Option<String> {
    let text = match content {
        Value::String(text) => text.clone(),
        Value::Array(parts) => parts
            .iter()
            .filter(|part| part["type"] == "text")
            .filter_map(|part| part["text"].as_str())
            .collect::<Vec<_>>()
            .join(" "),
        _ => return None,
    };
    let preview: String = text
        .trim()
        .replace("\r\n", " ")
        .chars()
        .take(MAX_PROMPT_CHARS)
        .map(|c| if matches!(c, '\r' | '\n') { ' ' } else { c })
        .collect();
    (!preview.is_empty()).then_some(preview)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::time::Duration;

    const CWD: &str = if cfg!(windows) {
        r"C:\Users\me\app"
    } else {
        "/home/me/app"
    };

    struct Root(tempfile::TempDir);

    impl Root {
        fn new() -> Self {
            let root = Self(tempfile::tempdir().unwrap());
            std::fs::create_dir_all(root.dir()).unwrap();
            root
        }

        fn dir(&self) -> PathBuf {
            sessions_dir(None, Some(self.0.path().into()), None, Path::new(CWD)).unwrap()
        }

        fn write(&self, id: &str, modified_ms: u64, lines: &[String]) {
            let path = self.dir().join(format!("2026-01-01_{id}.jsonl"));
            std::fs::write(&path, lines.join("\n")).unwrap();
            File::options()
                .write(true)
                .open(path)
                .unwrap()
                .set_modified(UNIX_EPOCH + Duration::from_millis(modified_ms))
                .unwrap();
        }

        fn list(&self) -> Vec<SavedSession> {
            list(&self.dir(), Path::new(CWD)).unwrap()
        }

        fn ids(&self) -> Vec<String> {
            self.list().into_iter().map(|s| s.id).collect()
        }
    }

    fn header(id: &str, cwd: &str) -> String {
        json!({"type": "session", "version": 3, "id": id, "cwd": cwd}).to_string()
    }

    fn user(content: Value) -> String {
        json!({"type": "message", "message": {"role": "user", "content": content}}).to_string()
    }

    fn name(name: &str) -> String {
        json!({"type": "session_info", "name": name}).to_string()
    }

    #[test]
    fn encodes_windows_and_unix_folders_like_pi() {
        for (cwd, expected) in [
            (r"C:\Users\me\app", "--C--Users-me-app--"),
            (r"C:\", "--C----"),
            ("/home/me/my-app", "--home-me-my-app--"),
            (r"\\server\share", "---server-share--"),
        ] {
            assert_eq!(encode_cwd(cwd), expected, "{cwd}");
        }
    }

    #[test]
    fn resolves_the_sessions_folder_in_pi_order() {
        let dir = |session: Option<&str>, agent: Option<&str>| {
            sessions_dir(
                session.map(Into::into),
                agent.map(Into::into),
                Some("home".into()),
                Path::new("/x"),
            )
            .unwrap()
        };
        assert_eq!(dir(Some("custom"), Some("agent")), Path::new("custom"));
        assert_eq!(dir(None, Some("agent")), Path::new("agent/sessions/--x--"));
        let default = Path::new("home/.pi/agent/sessions/--x--");
        assert_eq!(dir(None, None), default);
        assert_eq!(dir(Some(""), Some("")), default);
    }

    #[test]
    fn lists_the_newest_fifty_first() {
        let root = Root::new();
        for i in 0..55 {
            root.write(
                &format!("s{i}"),
                1_000 + i,
                &[header(&format!("s{i}"), CWD)],
            );
        }
        let expected: Vec<_> = (5..55).rev().map(|i| format!("s{i}")).collect();
        assert_eq!(root.ids(), expected);
        assert_eq!(root.list()[0].modified_ms, 1_054);
    }

    #[test]
    fn skipped_files_do_not_use_up_places() {
        let root = Root::new();
        root.write("mine", 1_000, &[header("mine", CWD)]);
        for i in 0..MAX_SESSIONS as u64 {
            root.write(&format!("o{i}"), 2_000 + i, &[header("other", "/other")]);
        }
        assert_eq!(root.ids(), ["mine"]);
    }

    #[test]
    fn the_latest_name_wins_and_an_empty_one_clears_it() {
        let root = Root::new();
        root.write("a", 3, &[header("a", CWD), name("old"), name(" new ")]);
        root.write("b", 2, &[header("b", CWD), name("old"), name("")]);
        root.write("c", 1, &[header("c", CWD)]);
        let names: Vec<_> = root.list().into_iter().map(|s| s.name).collect();
        assert_eq!(names, [Some("new".to_string()), None, None]);
    }

    #[test]
    fn reads_the_first_prompt_from_string_and_array_content() {
        let root = Root::new();
        let assistant =
            json!({"type": "message", "message": {"role": "assistant", "content": "\"user\""}});
        root.write(
            "string",
            2,
            &[
                header("string", CWD),
                assistant.to_string(),
                user(json!("one\r\ntwo\nthree")),
                user(json!("later")),
            ],
        );
        root.write(
            "array",
            1,
            &[
                header("array", CWD),
                user(json!([{"type": "image", "data": "x"}])),
                user(json!([{"type": "text", "text": "hi"}, {"type": "text", "text": "there"}])),
            ],
        );
        let prompts: Vec<_> = root.list().into_iter().map(|s| s.first_prompt).collect();
        assert_eq!(
            prompts,
            [Some("one two three".into()), Some("hi there".into())]
        );
    }

    #[test]
    fn cuts_non_ascii_prompts_on_a_character_boundary() {
        let root = Root::new();
        root.write("a", 1, &[header("a", CWD), user(json!("é🦀".repeat(150)))]);
        assert_eq!(root.list()[0].first_prompt, Some("é🦀".repeat(100)));
    }

    #[test]
    fn skips_malformed_lines_but_keeps_the_session() {
        let root = Root::new();
        root.write(
            "a",
            1,
            &[
                header("a", CWD),
                r#"{"type":"message","message":{"role":"user","content":"cut"#.into(),
                r#"{"type":"session_info","name":"#.into(),
                user(json!("ok")),
                name("named"),
            ],
        );
        assert_eq!(
            root.list(),
            [SavedSession {
                id: "a".into(),
                name: Some("named".into()),
                first_prompt: Some("ok".into()),
                modified_ms: 1,
            }]
        );
    }

    #[test]
    fn skips_broken_headers_and_other_folders() {
        let root = Root::new();
        root.write("empty", 1, &[]);
        root.write("broken", 2, &["{".into(), user(json!("x"))]);
        root.write("no-header", 3, &[user(json!("x"))]);
        // Same encoded folder name as CWD.
        let other = CWD.replace("me/app", "me-app").replace(r"me\app", "me-app");
        assert_eq!(encode_cwd(&other), encode_cwd(CWD));
        root.write("wrong", 4, &[header("wrong", &other)]);
        root.write("good", 5, &[header("good", CWD)]);
        assert_eq!(root.ids(), ["good"]);
    }

    #[test]
    fn path_case_only_matters_off_windows() {
        let root = Root::new();
        root.write("a", 1, &[header("a", &CWD.to_uppercase())]);
        assert_eq!(root.ids().len(), usize::from(cfg!(windows)));
    }

    #[test]
    fn a_missing_folder_is_empty() {
        let root = tempfile::tempdir().unwrap();
        assert_eq!(list(&root.path().join("none"), Path::new(CWD)).unwrap(), []);
    }
}
