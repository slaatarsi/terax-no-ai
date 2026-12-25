use crate::modules::workspace::WorkspaceEnv;
use serde::Serialize;
use tauri::AppHandle;

#[derive(Debug, Default, PartialEq, Serialize)]
pub struct ClipboardFiles {
    pub paths: Vec<String>,
    /// The files are to be moved. Only Windows tells.
    pub cut: bool,
}

/// Puts files on the clipboard, and returns their paths as the clipboard has
/// them; `None` where the platform has no support. Without paths it empties
/// the clipboard.
#[tauri::command]
pub async fn fs_clipboard_write(
    paths: Vec<String>,
    cut: bool,
    workspace: Option<WorkspaceEnv>,
) -> Result<Option<Vec<String>>, String> {
    #[cfg(windows)]
    {
        let workspace = WorkspaceEnv::from_option(workspace);
        let paths: Vec<_> = paths
            .iter()
            .map(|path| crate::modules::workspace::resolve_path(path, &workspace))
            .collect();
        tauri::async_runtime::spawn_blocking(move || platform::write_file_paths(&paths, cut))
            .await
            .map_err(|error| error.to_string())?
            .map(Some)
    }
    #[cfg(not(windows))]
    {
        let _ = (paths, cut, workspace);
        Ok(None)
    }
}

#[tauri::command]
pub async fn fs_clipboard_paths(app: AppHandle) -> Result<ClipboardFiles, String> {
    #[cfg(windows)]
    {
        let _ = app;
        tauri::async_runtime::spawn_blocking(platform::read_file_paths)
            .await
            .map_err(|error| error.to_string())?
    }
    #[cfg(not(windows))]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            #[cfg(target_os = "linux")]
            platform::request_file_paths(tx);
            #[cfg(not(target_os = "linux"))]
            let _ = tx.send(platform::read_file_paths());
        })
        .map_err(|e| e.to_string())?;
        tauri::async_runtime::spawn_blocking(move || {
            rx.recv_timeout(std::time::Duration::from_secs(5))
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|_| "clipboard read timed out or was cancelled".to_string())?
        .map(|paths| ClipboardFiles { paths, cut: false })
    }
}

/// The `file:` URIs in a `text/uri-list` or `x-special/gnome-copied-files`
/// payload; skips the latter's leading `copy`/`cut` verb and uri-list comments.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn file_uri_lines(text: &str) -> impl Iterator<Item = &str> {
    text.lines()
        .map(str::trim)
        .filter(|line| line.starts_with("file:"))
}

#[cfg(target_os = "macos")]
mod platform {
    use crate::modules::fs::to_canon;
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypeFileURL};
    use objc2_foundation::NSURL;

    pub fn read_file_paths() -> Result<Vec<String>, String> {
        let pasteboard = NSPasteboard::generalPasteboard();
        let Some(items) = pasteboard.pasteboardItems() else {
            return Ok(Vec::new());
        };
        let file_type = unsafe { NSPasteboardTypeFileURL };
        Ok(items
            .iter()
            .filter_map(|item| {
                let raw = item.stringForType(file_type)?;
                let url = NSURL::URLWithString(&raw)?;
                // Finder publishes file-reference URLs (file:///.file/id=…);
                // filePathURL resolves them to the real path.
                let path = url.filePathURL()?.path()?.to_string();
                (!path.is_empty()).then(|| to_canon(path))
            })
            .collect())
    }
}

#[cfg(windows)]
mod platform {
    use super::ClipboardFiles;
    use crate::modules::fs::to_canon;
    use std::ffi::OsString;
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use std::path::PathBuf;
    use windows_sys::Win32::Foundation::{GlobalFree, HGLOBAL};
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, GetClipboardData, OpenClipboard, RegisterClipboardFormatW,
        SetClipboardData,
    };
    use windows_sys::Win32::System::Memory::{
        GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE,
    };
    use windows_sys::Win32::System::Ole::{
        CF_HDROP, DROPEFFECT_COPY, DROPEFFECT_LINK, DROPEFFECT_MOVE,
    };
    use windows_sys::Win32::UI::Shell::DragQueryFileW;

    // Another app may hold the clipboard open for a moment; retry briefly.
    fn open_clipboard() -> bool {
        for _ in 0..5 {
            if unsafe { OpenClipboard(std::ptr::null_mut()) } != 0 {
                return true;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        false
    }

    struct ClipboardGuard;

    impl Drop for ClipboardGuard {
        fn drop(&mut self) {
            unsafe { CloseClipboard() };
        }
    }

    /// Where Explorer says whether the files were copied or cut.
    fn drop_effect_format() -> u32 {
        let name: Vec<u16> = "Preferred DropEffect\0".encode_utf16().collect();
        unsafe { RegisterClipboardFormatW(name.as_ptr()) }
    }

    fn was_cut() -> bool {
        // The clipboard owns the handle, so it must not be freed here.
        let handle: HGLOBAL = unsafe { GetClipboardData(drop_effect_format()) };
        if handle.is_null() || unsafe { GlobalSize(handle) } < size_of::<u32>() {
            return false;
        }
        let data = unsafe { GlobalLock(handle) }.cast::<u32>();
        if data.is_null() {
            return false;
        }
        let effect = unsafe { data.read_unaligned() };
        unsafe { GlobalUnlock(handle) };
        effect & DROPEFFECT_MOVE != 0 && effect & DROPEFFECT_COPY == 0
    }

    /// The clipboard must be open.
    fn set_data(format: u32, bytes: &[u8]) -> Result<(), String> {
        let error = |what: &str| format!("{what}: {}", std::io::Error::last_os_error());
        let handle = unsafe { GlobalAlloc(GMEM_MOVEABLE, bytes.len()) };
        if handle.is_null() {
            return Err(error("no memory for the clipboard"));
        }
        let data = unsafe { GlobalLock(handle) }.cast::<u8>();
        if data.is_null() {
            let message = error("no access to the clipboard memory");
            unsafe { GlobalFree(handle) };
            return Err(message);
        }
        unsafe {
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), data, bytes.len());
            GlobalUnlock(handle);
        }
        // From here on the clipboard owns the memory, unless it refuses it.
        if unsafe { SetClipboardData(format, handle) }.is_null() {
            let message = error("the clipboard did not take the files");
            unsafe { GlobalFree(handle) };
            return Err(message);
        }
        Ok(())
    }

    /// A `DROPFILES` header, then each path in UTF-16 with a NUL, then a NUL.
    pub(super) fn drop_files(paths: &[Vec<u16>]) -> Vec<u8> {
        const HEADER: u32 = 20;
        // The offset of the paths, a point (x, y), "not in the client area",
        // and "the paths are wide".
        let header = [HEADER, 0, 0, 0, 1];
        let mut bytes: Vec<u8> = header.iter().flat_map(|n| n.to_le_bytes()).collect();
        for path in paths {
            bytes.extend(path.iter().chain(&[0]).flat_map(|unit| unit.to_le_bytes()));
        }
        bytes.extend([0, 0]);
        bytes
    }

    pub fn write_file_paths(paths: &[PathBuf], cut: bool) -> Result<Vec<String>, String> {
        // Explorer does not paste paths with forward slashes.
        let wide: Vec<Vec<u16>> = paths
            .iter()
            .map(|path| {
                path.as_os_str()
                    .encode_wide()
                    .map(|unit| {
                        if unit == u16::from(b'/') {
                            u16::from(b'\\')
                        } else {
                            unit
                        }
                    })
                    .collect()
            })
            .collect();
        if paths.iter().any(|path| !path.is_absolute()) || wide.iter().any(|path| path.contains(&0))
        {
            return Err("only absolute paths can be copied".into());
        }
        if !open_clipboard() {
            return Err("the clipboard is busy; try again".into());
        }
        let _guard = ClipboardGuard;
        if unsafe { EmptyClipboard() } == 0 {
            return Err(std::io::Error::last_os_error().to_string());
        }
        if !paths.is_empty() {
            let effect = if cut {
                DROPEFFECT_MOVE
            } else {
                DROPEFFECT_COPY | DROPEFFECT_LINK
            };
            // First: without it a cut would paste as a copy, never the reverse.
            set_data(drop_effect_format(), &effect.to_le_bytes())?;
            set_data(u32::from(CF_HDROP), &drop_files(&wide))?;
        }
        Ok(wide
            .iter()
            .map(|path| to_canon(OsString::from_wide(path)))
            .collect())
    }

    pub fn read_file_paths() -> Result<ClipboardFiles, String> {
        if !open_clipboard() {
            return Err("clipboard is busy; try pasting again".into());
        }
        let _guard = ClipboardGuard;
        let mut paths = Vec::new();
        // The handle is owned by the clipboard; it must not be freed here.
        let hdrop = unsafe { GetClipboardData(u32::from(CF_HDROP)) };
        if !hdrop.is_null() {
            let count = unsafe { DragQueryFileW(hdrop, u32::MAX, std::ptr::null_mut(), 0) };
            for index in 0..count {
                let len = unsafe { DragQueryFileW(hdrop, index, std::ptr::null_mut(), 0) };
                if len == 0 {
                    continue;
                }
                let mut buf = vec![0u16; len as usize + 1];
                let written =
                    unsafe { DragQueryFileW(hdrop, index, buf.as_mut_ptr(), buf.len() as u32) };
                buf.truncate(written as usize);
                if !buf.is_empty() {
                    paths.push(to_canon(OsString::from_wide(&buf)));
                }
            }
        }
        let cut = !paths.is_empty() && was_cut();
        Ok(ClipboardFiles { paths, cut })
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use crate::modules::fs::to_canon;
    use gtk::{gdk, glib};

    fn local_paths(uris: &[glib::GString]) -> Vec<String> {
        uris.iter()
            .filter_map(|uri| glib::filename_from_uri(uri).ok())
            .filter(|(_, host)| {
                host.as_deref()
                    .is_none_or(|host| host.is_empty() || host.eq_ignore_ascii_case("localhost"))
            })
            .map(|(path, _)| to_canon(path))
            .collect()
    }

    pub fn request_file_paths(tx: std::sync::mpsc::Sender<Result<Vec<String>, String>>) {
        let clipboard = gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD);
        clipboard.request_uris(move |clipboard, uris| {
            if !uris.is_empty() {
                let _ = tx.send(Ok(local_paths(uris)));
                return;
            }
            clipboard.request_contents(
                &gdk::Atom::intern("x-special/gnome-copied-files"),
                move |_, selection| {
                    if selection.length() <= 0 {
                        let _ = tx.send(Ok(Vec::new()));
                        return;
                    }
                    let text = String::from_utf8_lossy(&selection.data()).into_owned();
                    let uris: Vec<glib::GString> =
                        super::file_uri_lines(&text).map(Into::into).collect();
                    let _ = tx.send(Ok(local_paths(&uris)));
                },
            );
        });
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn decodes_local_uris_without_treating_remote_hosts_as_local_paths() {
            let uris: Vec<glib::GString> = [
                "file:///tmp/My%20File",
                "file://localhost/tmp/local",
                "file://remote-server/tmp/remote",
                "https://example.com/file",
            ]
            .into_iter()
            .map(Into::into)
            .collect();
            assert_eq!(local_paths(&uris), ["/tmp/My File", "/tmp/local"]);
        }
    }
}

#[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
mod platform {
    pub fn read_file_paths() -> Result<Vec<String>, String> {
        Ok(Vec::new())
    }
}

#[cfg(test)]
mod tests {
    use super::file_uri_lines;

    #[test]
    fn file_uri_lines_reads_gnome_and_uri_list_payloads() {
        let gnome = "copy\nfile:///home/a/x.txt\nfile:///home/a/My%20Dir";
        assert_eq!(
            file_uri_lines(gnome).collect::<Vec<_>>(),
            ["file:///home/a/x.txt", "file:///home/a/My%20Dir"]
        );
        let uri_list = "# comment\r\nfile:///tmp/a\r\nhttps://example.com\r\n\r\n";
        assert_eq!(
            file_uri_lines(uri_list).collect::<Vec<_>>(),
            ["file:///tmp/a"]
        );
    }

    #[cfg(windows)]
    #[test]
    fn drop_files_matches_the_layout_windows_reads() {
        let bytes = super::platform::drop_files(&[vec![65], vec![66, 67]]);
        assert_eq!(bytes[..4], 20u32.to_le_bytes());
        assert_eq!(bytes[16..20], 1u32.to_le_bytes());
        assert_eq!(bytes[20..], [65, 0, 0, 0, 66, 0, 67, 0, 0, 0, 0, 0]);
    }
}
