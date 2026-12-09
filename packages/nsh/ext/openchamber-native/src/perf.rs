//! Switches and a log for the perf series (`tools/perf-transcript`), read
//! from the environment the app starts with. Off, the app does none of it.

use std::{
    path::PathBuf,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use nsh_core::prelude::*;

/// What a perf run asks the app to do.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PerfFlags {
    /// Log the distance the transcript scrolls, at most every 250 ms
    /// (`OPENCHAMBER_NSH_SCROLL_LOG=1`).
    pub scroll_log: bool,
    /// Send the recorded prompt this many milliseconds after the window
    /// shows (`OPENCHAMBER_NSH_AUTO_SEND_MS`).
    pub auto_send_ms: Option<f64>,
    /// Log marks (the first frame, the stream's end) (`OPENCHAMBER_NSH_MARKS=1`).
    pub marks: bool,
}

fn env_flag(name: &str) -> bool {
    std::env::var(name).is_ok_and(|value| value == "1")
}

/// Perf-run switches and the line log.
#[module]
pub struct Perf;

#[module]
impl Perf {
    /// The switches this run was started with.
    pub fn flags() -> PerfFlags {
        PerfFlags {
            scroll_log: env_flag("OPENCHAMBER_NSH_SCROLL_LOG"),
            auto_send_ms: std::env::var("OPENCHAMBER_NSH_AUTO_SEND_MS").ok().and_then(|value| value.parse().ok()),
            marks: env_flag("OPENCHAMBER_NSH_MARKS"),
        }
    }

    /// Calls `listener` with each command the perf driver writes to the
    /// file `$OPENCHAMBER_NSH_COMMAND` (`send`, `park-tall`, `park-end`, ...),
    /// looking twice a second; the file is removed once read. Without the
    /// variable it does nothing.
    ///
    /// # Rust
    ///
    /// Taking `cx` runs it with the engine's graph entered, where the task
    /// can be spawned; the task lives as long as the app.
    pub fn watch_commands(#[args(command)] listener: Callback<String>, _cx: &mut ModuleCx) {
        let Some(path) = std::env::var_os("OPENCHAMBER_NSH_COMMAND").map(PathBuf::from) else {
            return;
        };
        let (_owner, ()) = nsh_core::element::create_root(|| {
            spawn(async move {
                loop {
                    timer(Duration::from_millis(500)).await;
                    if let Ok(command) = std::fs::read_to_string(&path) {
                        let _ = std::fs::remove_file(&path);
                        listener.post(command.trim().to_owned());
                    }
                }
            });
        });
    }

    /// Writes `line` to stderr after the wall-clock time in milliseconds,
    /// for the perf driver to read.
    pub fn log(line: String) {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs_f64() * 1000.0).unwrap_or(0.0);
        eprintln!("[oc-perf] {now:.0} {line}");
    }
}
