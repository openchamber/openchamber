use opencode_kit::{client::Server, wire_error::WireError};
use serde::de::DeserializeOwned;
use serde_json::Value;
use std::fmt;

fn present<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: serde::Deserialize<'de>,
{
    T::deserialize(deserializer).map(Some)
}

mod bridge;
mod control_events;
mod generated;
mod model_list;
mod pairing;
#[cfg(not(target_arch = "wasm32"))]
mod stream;
#[cfg(not(target_arch = "wasm32"))]
pub(crate) use stream::close_all as close_all_streams;
#[cfg(target_arch = "wasm32")]
mod web_file_stream;
mod upload;

/// Stops what the code of a window that closed still had open to the server.
pub(crate) fn close_window(window: u32) {
    #[cfg(not(target_arch = "wasm32"))]
    stream::close_window(window);
    #[cfg(target_arch = "wasm32")]
    let _ = window;
}

pub use bridge::{RouteAnswer, RouteHeader, RouteStreamEvent, Routes};
pub(crate) use bridge::send_route;
pub use control_events::{ControlEvent, ControlEvents};
pub use generated::*;
pub use model_list::{ModelList, SharedModels};
pub use pairing::{PairedHub, Pairing};
pub use upload::UploadReceipt;

#[derive(Debug)]
pub enum Error {
    Wire(WireError),
    Json(serde_json::Error),
    Text(std::string::FromUtf8Error),
    InvalidPath,
    InvalidMachine,
    ControlStream(std::io::Error),
    ControlStatus(u16),
    UploadRefused { status: u16, reason: Option<String>, max_bytes: Option<u64> },
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Wire(error) => error.fmt(f),
            Self::Json(error) => error.fmt(f),
            Self::Text(error) => error.fmt(f),
            Self::InvalidPath => f.write_str("Invalid route path parameter"),
            Self::InvalidMachine => f.write_str("Invalid hub machine scope"),
            Self::ControlStream(error) => error.fmt(f),
            Self::ControlStatus(status) => write!(f, "OpenChamber control stream refused (HTTP {status})"),
            Self::UploadRefused { status, .. } => write!(f, "OpenChamber refused the upload (HTTP {status})"),
        }
    }
}

impl std::error::Error for Error {}

impl From<serde_json::Error> for Error {
    fn from(error: serde_json::Error) -> Self {
        Self::Json(error)
    }
}

/// A client constructed with the hub connection, including that connection's auth.
pub struct Client(Server);

impl Client {
    pub fn from_hub(server: Server) -> Self {
        Self(server)
    }

    /// Runs one native control-stream connection on the caller's blocking worker.
    /// An ended or refused connection is an error so the store can reconnect
    /// and refresh its authoritative snapshots. Reads through the kit's
    /// cancellable `forward_stream`, with no overall deadline and
    /// `stream::STREAM_IDLE` as the longest silence.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn read_control_events(
        &self,
        query: &Query,
        abort: &opencode_kit::client::PreviewAbort,
        mut on_event: impl FnMut(ControlEvent) -> bool,
    ) -> Result<(), Error> {
        let path = route_path("/api/openchamber/events", &[], query)?;
        let mut decoder = ControlEvents::default();
        let mut body_result = Ok(true);
        let mut status = None;
        self.0.forward_stream(
            &path,
            &[("accept", "text/event-stream")],
            stream::STREAM_IDLE,
            abort,
            |head| {
                status = Some(head.status);
                head.status == 200
                    && head.content_type.split(';').next().is_some_and(|value| value.trim().eq_ignore_ascii_case("text/event-stream"))
            },
            |bytes| {
                body_result = decoder.feed(bytes, &mut on_event);
                matches!(body_result, Ok(true))
            },
        );
        if abort.is_aborted() {
            return Ok(());
        }
        if let Some(status) = status.filter(|status| *status != 200) {
            return Err(Error::ControlStatus(status));
        }
        match body_result.map_err(Error::ControlStream)? {
            false => Ok(()),
            true => Err(Error::ControlStream(std::io::Error::other(match status {
                Some(status) => format!("OpenChamber control stream ended or was refused (HTTP {status})"),
                None => "Could not connect to the OpenChamber control stream".into(),
            }))),
        }
    }

    pub(crate) fn json<T: DeserializeOwned>(
        &self,
        method: &'static str,
        path: &str,
        body: Option<Value>,
    ) -> Result<T, Error> {
        let response = if method == "GET" {
            self.0.get(path)
        } else {
            self.0.write(method, path, body)
        }
        .map_err(Error::Wire)?;
        Ok(serde_json::from_value(response)?)
    }

    fn bytes(&self, path: &str) -> Result<Vec<u8>, Error> {
        self.0.get_bytes(path).map_err(Error::Wire)
    }

    fn text(&self, path: &str) -> Result<String, Error> {
        String::from_utf8(self.bytes(path)?).map_err(Error::Text)
    }
}

#[derive(Default)]
pub struct Query(Vec<(String, String)>);

impl Query {
    pub fn push(&mut self, name: impl Into<String>, value: impl Into<String>) {
        self.0.push((name.into(), value.into()));
    }

    /// A machine scope is a directory key the hub translates, not another server.
    pub fn machine(node: &str, directory: Option<&str>) -> Result<Self, Error> {
        Ok(Self(vec![("directory".into(), machine_directory(node, directory.unwrap_or("/"))?)]))
    }
}

pub(crate) fn machine_directory(node: &str, directory: &str) -> Result<String, Error> {
    if node.len() != 12
        || !node.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        return Err(Error::InvalidMachine);
    }
    let directory = directory.replace('\\', "/");
    let drive = directory.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
        && directory.as_bytes().get(1..3) == Some(b":/");
    if drive {
        Ok(format!("/nodes/{node}/{directory}"))
    } else if directory == "/" {
        Ok(format!("/nodes/{node}"))
    } else if directory.starts_with('/') {
        Ok(format!("/nodes/{node}{directory}"))
    } else {
        Err(Error::InvalidMachine)
    }
}

fn percent_encode(out: &mut String, value: &str) {
    use std::fmt::Write;
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            out.push(char::from(byte));
        } else {
            let _ = write!(out, "%{byte:02X}");
        }
    }
}

pub(crate) fn route_path(template: &str, params: &[(&str, &str)], query: &Query) -> Result<String, Error> {
    let mut path = String::with_capacity(template.len());
    for segment in template.strip_prefix('/').ok_or(Error::InvalidPath)?.split('/') {
        path.push('/');
        if let Some(name) = segment.strip_prefix([':', '*']) {
            let (_, value) = params.iter().find(|(key, _)| *key == name).ok_or(Error::InvalidPath)?;
            if value.is_empty() || matches!(*value, "." | "..") {
                return Err(Error::InvalidPath);
            }
            percent_encode(&mut path, value);
        } else {
            path.push_str(segment);
        }
    }
    for (index, (name, value)) in query.0.iter().enumerate() {
        path.push(if index == 0 { '?' } else { '&' });
        percent_encode(&mut path, name);
        path.push('=');
        percent_encode(&mut path, value);
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "requires a recording from the React client's response parser"]
    fn replay_react_decoders() {
        #[derive(serde::Deserialize)]
        struct Recording {
            route: String,
            wire: Value,
            react: Value,
        }

        let path = std::env::var_os("OPENCHAMBER_NSH_ROUTE_RECORDING").expect("missing route recording path");
        let recording = std::fs::read_to_string(path).expect("read route recording");
        let mut seen = std::collections::BTreeSet::new();
        let mut mismatches = Vec::new();
        for line in recording.lines().filter(|line| !line.trim().is_empty()) {
            let record: Recording = serde_json::from_str(line).expect("parse route recording line");
            match generated::replay_response(&record.route, record.wire) {
                Some(Ok(native)) if equal_as_json(&native, &record.react) => {}
                Some(Ok(_)) => mismatches.push(format!("{}: decoded values differ", record.route)),
                Some(Err(_)) => mismatches.push(format!("{}: Rust rejected the response", record.route)),
                None => mismatches.push(format!("{}: no generated JSON decoder", record.route)),
            }
            seen.insert(record.route);
        }
        if std::env::var_os("OPENCHAMBER_NSH_ROUTE_PARTIAL").is_none() {
            for route in generated::REPLAY_ROUTES {
                if !seen.contains(*route) {
                    mismatches.push(format!("{route}: no recording"));
                }
            }
        }
        assert!(!seen.is_empty(), "route recording is empty");
        assert!(mismatches.is_empty(), "{} routes replayed:\n{}", seen.len(), mismatches.join("\n"));
        println!("{} routes matched the recorded React output", seen.len());
    }

    fn equal_as_json(a: &Value, b: &Value) -> bool {
        match (a, b) {
            (Value::Number(a), Value::Number(b)) => a.as_f64() == b.as_f64(),
            (Value::Array(a), Value::Array(b)) => a.len() == b.len()
                && a.iter().zip(b).all(|(a, b)| equal_as_json(a, b)),
            (Value::Object(a), Value::Object(b)) => a.len() == b.len()
                && a.iter().all(|(key, a)| b.get(key).is_some_and(|b| equal_as_json(a, b))),
            _ => a == b,
        }
    }

    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn reads_control_events_through_the_hub_connection() {
        use std::io::{BufRead, BufReader, Write};
        use std::net::TcpListener;
        use std::time::Duration;

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let hub = format!("http://{}", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
            let mut reader = BufReader::new(&mut stream);
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            assert_eq!(line, "GET /api/openchamber/events HTTP/1.1\r\n");
            while line != "\r\n" {
                line.clear();
                assert_ne!(reader.read_line(&mut line).unwrap(), 0);
            }
            stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\ndata: {\"type\":\"openchamber:event-stream-ready\"}\n\n").unwrap();
        });
        let client = Client::from_hub(Server::anonymous(&hub));
        let mut events = Vec::new();
        client.read_control_events(
            &Query::default(),
            &opencode_kit::client::PreviewAbort::new(),
            |event| { events.push(event.kind); false },
        ).unwrap();
        server.join().unwrap();
        assert_eq!(events, ["openchamber:event-stream-ready"]);
    }

    #[test]
    fn machine_directory_and_parameters_go_to_the_hub() {
        let query = Query::machine("0123456789ab", Some("C:\\repo\\one & two")).unwrap();
        assert_eq!(
            route_path("/api/projects/:id/config", &[("id", "one/two?")], &query).unwrap(),
            "/api/projects/one%2Ftwo%3F/config?directory=%2Fnodes%2F0123456789ab%2FC%3A%2Frepo%2Fone%20%26%20two",
        );
        assert!(Query::machine("../elsewhere", None).is_err());
        assert!(route_path("/api/projects/:id/config", &[("id", "..")], &query).is_err());
    }
}
