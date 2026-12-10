//! OpenChamber's own Rust, an nshm of the app (`nsh.json` `"dependencies"`):
//! what the TSX imports from `openchamber-native`. Data, sync, parsing and
//! anything that runs per streamed character land here as the port grows;
//! the UI stays in TSX.

use nsh_core::prelude::*;

pub mod perf;
pub mod routes;
mod sync;
mod text_probe;
pub mod transcript;

pub use perf::Perf;
pub use sync::{Data, MessageText, Workspace};
pub use text_probe::{ImeStep, KeyTiming, TextProbe};
pub use transcript::{PartText, ToolDiff, ToolOutput, Transcript};

/// What the crate exports to TSX, imported from `openchamber-native`.
#[native_module("openchamber-native")]
fn native(registry: &mut Registry) {
    registry
        .module::<Native>()
        .module::<Data>()
        .module::<Workspace>()
        .module::<TextProbe>()
        .module::<Perf>()
        .module::<Transcript>()
        .register::<MessageText>()
        .register::<PartText>()
        .register::<ToolDiff>()
        .register::<ToolOutput>();
}

/// Facts about the native half of the app.
#[module]
pub struct Native;

#[module]
impl Native {
    /// The version of this crate, so the TSX side can show which native build it runs on.
    pub fn version() -> String {
        env!("CARGO_PKG_VERSION").to_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::Native;

    #[test]
    fn reports_the_crate_version() {
        assert_eq!(Native::version(), env!("CARGO_PKG_VERSION"));
    }
}
