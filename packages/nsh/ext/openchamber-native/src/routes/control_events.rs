use std::io;

const MAX_FRAME: usize = 8 * 1024 * 1024;

/// The envelope sent on `/api/openchamber/events`. Individual event owners
/// decode `properties` before applying it to their stores.
#[derive(Debug, serde::Deserialize)]
pub struct ControlEvent {
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub properties: serde_json::Value,
}

/// Incrementally reads the control stream, retaining at most one event.
pub struct ControlEvents {
    strip_bom: bool,
    after_cr: bool,
    line: Vec<u8>,
    data: Vec<u8>,
}

impl Default for ControlEvents {
    fn default() -> Self {
        Self { strip_bom: true, after_cr: false, line: Vec::new(), data: Vec::new() }
    }
}

impl ControlEvents {
    /// Returns false if the subscriber asked to stop, or an error for an oversized frame.
    pub fn feed(&mut self, bytes: &[u8], mut on_event: impl FnMut(ControlEvent) -> bool) -> io::Result<bool> {
        for &byte in bytes {
            if std::mem::take(&mut self.after_cr) && byte == b'\n' {
                continue;
            }
            if matches!(byte, b'\n' | b'\r') {
                self.after_cr = byte == b'\r';
                let event = self.finish_line()?;
                self.line.clear();
                if let Some(event) = event && !on_event(event) {
                    return Ok(false);
                }
            } else if self.line.len() == MAX_FRAME {
                return Err(frame_too_large());
            } else {
                self.line.push(byte);
            }
        }
        Ok(true)
    }

    fn finish_line(&mut self) -> io::Result<Option<ControlEvent>> {
        let line = if std::mem::take(&mut self.strip_bom) {
            self.line.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&self.line)
        } else {
            &self.line
        };
        if line.is_empty() {
            let event = serde_json::from_slice::<ControlEvent>(&self.data).ok();
            self.data.clear();
            return Ok(event.filter(|event| !event.kind.is_empty()));
        }
        if let Some(value) = line.strip_prefix(b"data:").or_else(|| (line == b"data").then_some(&[])) {
            let value = value.strip_prefix(b" ").unwrap_or(value);
            if self.data.len() + value.len() + 1 > MAX_FRAME {
                return Err(frame_too_large());
            }
            if !self.data.is_empty() {
                self.data.push(b'\n');
            }
            self.data.extend_from_slice(value);
        }
        Ok(None)
    }
}

fn frame_too_large() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "OpenChamber event frame exceeds 8 MiB")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_multiline_frames_and_ignores_a_truncated_final_event() {
        let wire = b"\xef\xbb\xbf: connected\r\n\r\n\
                     data: malformed\n\n\
                     data: {\"type\":\"openchamber:event-stream-ready\",\r\n\
                     data: \"properties\":{\"connectionId\":\"one\"}}\r\n\r\n\
                     data: {\"type\":\"openchamber:heartbeat\"}\n";
        let mut stream = ControlEvents::default();
        let mut events = Vec::new();
        for chunk in wire.chunks(3) {
            stream.feed(chunk, |event| { events.push(event); true }).unwrap();
        }
        assert_eq!(events.len(), 1);
        let event = &events[0];
        assert_eq!(event.kind, "openchamber:event-stream-ready");
        assert_eq!(event.properties["connectionId"], "one");
    }
}
