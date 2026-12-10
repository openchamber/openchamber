//! The update path of streamed tokens, measured where it runs.

use nsh_core::prelude::*;

/// How many wakes the samples keep.
const KEEP: usize = 4096;

/// Engine wakes that carried streamed text, each split into where its time
/// went, in microseconds (the latest 4096).
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct Timing {
    /// From opencode-kit's event thread handing the event over to the engine
    /// task starting on it.
    pub wait: Vec<f64>,
    /// Applying the events to the transcript and writing the signals.
    pub apply: Vec<f64>,
    /// From the signals written to the views' update rendered (the commit,
    /// before its batch goes to the main thread).
    pub render: Vec<f64>,
    /// The text deltas each wake carried.
    pub deltas: Vec<f64>,
}

impl Timing {
    pub(super) fn record(&mut self, wait_ns: u64, apply_ns: u64, render_ns: u64, deltas: u32) {
        if self.wait.len() >= KEEP {
            for list in [&mut self.wait, &mut self.apply, &mut self.render, &mut self.deltas] {
                list.remove(0);
            }
        }
        self.wait.push(wait_ns as f64 / 1000.0);
        self.apply.push(apply_ns as f64 / 1000.0);
        self.render.push(render_ns as f64 / 1000.0);
        self.deltas.push(f64::from(deltas));
    }
}
