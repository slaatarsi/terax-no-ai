use std::io::Write;
use std::path::{Path, PathBuf};

fn image_extension(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0x89, b'P', b'N', b'G', ..] => Some("png"),
        [0xff, 0xd8, 0xff, ..] => Some("jpg"),
        [b'G', b'I', b'F', b'8', ..] => Some("gif"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("webp"),
        [b'B', b'M', ..] => Some("bmp"),
        _ => None,
    }
}

/// Keeps the image under the name Pi's terminal screen gives a pasted one.
pub fn save_image(dir: &Path, bytes: &[u8]) -> Result<PathBuf, String> {
    let extension = image_extension(bytes).ok_or("This image format is not supported")?;
    let mut file = tempfile::Builder::new()
        .prefix("pi-clipboard-")
        .suffix(&format!(".{extension}"))
        .rand_bytes(16)
        .tempfile_in(dir)
        .map_err(|e| e.to_string())?;
    file.write_all(bytes).map_err(|e| e.to_string())?;
    let (_, path) = file.keep().map_err(|e| e.to_string())?;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_images_and_rejects_other_data() {
        let dir = tempfile::tempdir().unwrap();
        let png = b"\x89PNG\r\n\x1a\nrest";
        let first = save_image(dir.path(), png).unwrap();
        let second = save_image(dir.path(), png).unwrap();
        assert_ne!(first, second);
        assert_eq!(std::fs::read(&first).unwrap(), png);
        let name = first.file_name().unwrap().to_str().unwrap();
        assert!(name.starts_with("pi-clipboard-") && name.ends_with(".png"));

        assert!(save_image(dir.path(), b"MZ program").is_err());
        assert!(save_image(dir.path(), b"").is_err());
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 2);
    }
}
