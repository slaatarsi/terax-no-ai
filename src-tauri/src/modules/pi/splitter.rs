pub const MAX_RECORD: usize = 64 * 1024 * 1024;

/// Splits Pi's stdout into JSONL records. Works on bytes and only on LF, since
/// U+2028 and U+2029 are valid inside a record.
pub struct RecordSplitter {
    pending: Vec<u8>,
    max: usize,
}

impl RecordSplitter {
    pub fn new(max: usize) -> Self {
        Self {
            pending: Vec::new(),
            max,
        }
    }

    pub fn push(&mut self, mut chunk: &[u8]) -> Result<Vec<Vec<u8>>, String> {
        let mut records = Vec::new();
        while let Some(end) = memchr::memchr(b'\n', chunk) {
            self.append(&chunk[..end])?;
            chunk = &chunk[end + 1..];
            let mut record = std::mem::take(&mut self.pending);
            if record.last() == Some(&b'\r') {
                record.pop();
            }
            if !record.is_empty() {
                records.push(record);
            }
        }
        self.append(chunk)?;
        Ok(records)
    }

    fn append(&mut self, bytes: &[u8]) -> Result<(), String> {
        if self.pending.len() + bytes.len() > self.max {
            return Err(format!(
                "Pi sent a record larger than the {} byte limit",
                self.max
            ));
        }
        self.pending.extend_from_slice(bytes);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn push(splitter: &mut RecordSplitter, chunk: &str) -> Vec<String> {
        splitter
            .push(chunk.as_bytes())
            .unwrap()
            .into_iter()
            .map(|r| String::from_utf8(r).unwrap())
            .collect()
    }

    #[test]
    fn joins_a_record_split_across_reads() {
        let mut s = RecordSplitter::new(MAX_RECORD);
        assert!(push(&mut s, "{\"a\"").is_empty());
        assert!(push(&mut s, ":1").is_empty());
        assert_eq!(push(&mut s, "}\n"), ["{\"a\":1}"]);
    }

    #[test]
    fn joins_a_character_split_across_reads() {
        let mut s = RecordSplitter::new(MAX_RECORD);
        let bytes = "\"é\"\n".as_bytes();
        assert!(s.push(&bytes[..2]).unwrap().is_empty());
        assert_eq!(s.push(&bytes[2..]).unwrap(), ["\"é\"".as_bytes()]);
    }

    #[test]
    fn strips_crlf_even_when_split_between_reads() {
        let mut s = RecordSplitter::new(MAX_RECORD);
        assert_eq!(push(&mut s, "{}\r\n[]\r"), ["{}"]);
        assert_eq!(push(&mut s, "\n"), ["[]"]);
    }

    #[test]
    fn returns_several_records_per_read_and_skips_blank_lines() {
        let mut s = RecordSplitter::new(MAX_RECORD);
        assert_eq!(push(&mut s, "1\n2\n\n\r\n3\n"), ["1", "2", "3"]);
    }

    #[test]
    fn keeps_unicode_line_separators_inside_a_record() {
        let mut s = RecordSplitter::new(MAX_RECORD);
        assert_eq!(
            push(&mut s, "\"a\u{2028}b\u{2029}c\"\n"),
            ["\"a\u{2028}b\u{2029}c\""]
        );
    }

    #[test]
    fn holds_back_a_trailing_partial_record() {
        let mut s = RecordSplitter::new(MAX_RECORD);
        assert_eq!(push(&mut s, "1\n{\"par"), ["1"]);
        assert_eq!(push(&mut s, "tial\":2}\n"), ["{\"partial\":2}"]);
    }

    #[test]
    fn enforces_the_size_cap_per_record() {
        let mut s = RecordSplitter::new(4);
        assert_eq!(push(&mut s, "1234\n1234\n12"), ["1234", "1234"]);
        assert_eq!(push(&mut s, "34"), Vec::<String>::new());
        assert!(s.push(b"5").is_err());
        assert!(RecordSplitter::new(4).push(b"12345\n").is_err());
    }
}
