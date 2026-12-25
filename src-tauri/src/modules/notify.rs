//! Desktop notifications of Pi tabs. A click brings Terax to the front and
//! tells the main window which tab sent the notification. Windows only: the
//! Tauri plugin does not report clicks on desktop systems.

use tauri::AppHandle;

/// The main window switches to the tab whose ID this event carries.
#[cfg(windows)]
const CLICKED_EVENT: &str = "terax:pi-notification-clicked";

#[tauri::command]
pub async fn pi_notify(
    app: AppHandle,
    tab_id: u32,
    title: String,
    body: String,
    sound: String,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || {
            platform::show(&app, tab_id, &title, &body)?;
            platform::play_sound(&sound)
        })
        .await
        .map_err(|error| error.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = (app, tab_id, title, body, sound);
        Err("notifications are only supported on Windows".into())
    }
}

/// Lets the user hear a sound in the settings.
#[tauri::command]
pub async fn pi_play_sound(sound: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || platform::play_sound(&sound))
            .await
            .map_err(|error| error.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = sound;
        Err("notifications are only supported on Windows".into())
    }
}

/// Text for an XML element. A session name can hold control characters, which
/// XML does not allow even when escaped.
#[cfg_attr(not(windows), allow(dead_code))]
fn xml_text(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '\u{fffe}' | '\u{ffff}' => {}
            c if c.is_control() => out.push(' '),
            c => out.push(c),
        }
    }
    out
}

#[cfg(windows)]
mod platform {
    use super::{xml_text, CLICKED_EVENT};
    use crate::modules::chime;
    use std::collections::HashMap;
    use std::sync::{Mutex, OnceLock, PoisonError};
    use tauri::{AppHandle, Emitter, Manager};
    use windows::core::{IInspectable, HSTRING};
    use windows::Data::Xml::Dom::XmlDocument;
    use windows::Foundation::TypedEventHandler;
    use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};
    use windows_sys::Win32::Media::Audio::{PlaySoundW, SND_ASYNC, SND_MEMORY, SND_NODEFAULT};
    use windows_sys::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};

    /// The latest one of each tab: Windows reports a click only while the
    /// object lives.
    static SHOWN: Mutex<Option<HashMap<u32, ToastNotification>>> = Mutex::new(None);

    /// A toast can only play the sounds of Windows itself unless the app is a
    /// Store package. So the toast is silent and Terax plays its own sound.
    pub fn play_sound(id: &str) -> Result<(), String> {
        /// The latest one: Windows reads it for as long as it plays.
        static PLAYED: Mutex<Option<(String, Vec<u8>)>> = Mutex::new(None);
        let mut played = PLAYED.lock().unwrap_or_else(PoisonError::into_inner);
        if played.as_ref().is_none_or(|(last, _)| last != id) {
            let wav = chime::wav(id).ok_or_else(|| format!("unknown sound: {id}"))?;
            // Stops the previous sound before its memory goes away.
            unsafe { PlaySoundW(std::ptr::null(), std::ptr::null_mut(), 0) };
            *played = Some((id.to_owned(), wav));
        }
        let Some((_, wav)) = played.as_ref() else {
            return Ok(());
        };
        let started = unsafe {
            PlaySoundW(
                wav.as_ptr().cast(),
                std::ptr::null_mut(),
                SND_MEMORY | SND_ASYNC | SND_NODEFAULT,
            )
        };
        if started == 0 {
            return Err("the notification sound did not play".into());
        }
        Ok(())
    }

    fn set_registry_text(key: &str, name: &str, value: &str) -> Result<(), String> {
        let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
        let (key, name, value) = (wide(key), wide(name), wide(value));
        let status = unsafe {
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                key.as_ptr(),
                name.as_ptr(),
                REG_SZ,
                value.as_ptr().cast(),
                (value.len() * size_of::<u16>()) as u32,
            )
        };
        if status == 0 {
            Ok(())
        } else {
            Err(std::io::Error::from_raw_os_error(status as i32).to_string())
        }
    }

    /// Windows drops notifications of an app it does not know. The installer
    /// makes it known, a development build has only this.
    fn register(app: &AppHandle) -> Result<(), String> {
        let key = format!(
            r"Software\Classes\AppUserModelId\{}",
            app.config().identifier
        );
        set_registry_text(&key, "DisplayName", "Terax")?;
        let dir = app
            .path()
            .app_local_data_dir()
            .map_err(|error| error.to_string())?;
        let icon = dir.join("notification-icon.png");
        let written = std::fs::create_dir_all(&dir)
            .and_then(|()| std::fs::write(&icon, include_bytes!("../../icons/128x128.png")));
        match written {
            Ok(()) => set_registry_text(&key, "IconUri", &icon.to_string_lossy()),
            Err(error) => {
                log::warn!("no notification icon: {error}");
                Ok(())
            }
        }
    }

    pub fn show(app: &AppHandle, tab_id: u32, title: &str, body: &str) -> Result<(), String> {
        static REGISTERED: OnceLock<Result<(), String>> = OnceLock::new();
        REGISTERED.get_or_init(|| register(app)).clone()?;
        show_toast(app, tab_id, title, body).map_err(|error| error.message())
    }

    fn show_toast(
        app: &AppHandle,
        tab_id: u32,
        title: &str,
        body: &str,
    ) -> windows::core::Result<()> {
        let xml = XmlDocument::new()?;
        xml.LoadXml(&HSTRING::from(format!(
            r#"<toast><visual><binding template="ToastGeneric"><text>{}</text><text>{}</text></binding></visual><audio silent="true"/></toast>"#,
            xml_text(title),
            xml_text(body),
        )))?;
        let toast = ToastNotification::CreateToastNotification(&xml)?;
        // A new one replaces the previous one of the same tab.
        toast.SetTag(&HSTRING::from(format!("pi-{tab_id}")))?;
        toast.SetExpiresOnReboot(true)?;
        let handle = app.clone();
        toast.Activated(&TypedEventHandler::<ToastNotification, IInspectable>::new(
            move |_, _| {
                let app = handle.clone();
                let result = handle.run_on_main_thread(move || {
                    if let Some(main) = app.get_webview_window("main") {
                        let _ = main.unminimize();
                        let _ = main.show();
                        let _ = main.set_focus();
                    }
                    if let Err(error) = app.emit_to("main", CLICKED_EVENT, tab_id) {
                        log::warn!("notification click was not delivered: {error}");
                    }
                });
                if let Err(error) = result {
                    log::warn!("notification click was not handled: {error}");
                }
                Ok(())
            },
        ))?;
        let id = HSTRING::from(&app.config().identifier);
        ToastNotificationManager::CreateToastNotifierWithId(&id)?.Show(&toast)?;
        SHOWN
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get_or_insert_default()
            .insert(tab_id, toast);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::xml_text;

    #[test]
    fn xml_text_is_always_valid() {
        assert_eq!(xml_text("a <b> & c"), "a &lt;b&gt; &amp; c");
        assert_eq!(xml_text("one\u{1b}[1m\ntwo\u{ffff}"), "one [1m two");
    }
}
