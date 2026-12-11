//! OpenChamber's own Rust, an nshm of the app (`nsh.json` `"dependencies"`):
//! what the TSX imports from `openchamber-native`. Data, sync, parsing and
//! anything that runs per streamed character land here as the port grows;
//! the UI stays in TSX.

use nsh_core::prelude::*;

mod code_fence;
mod collation;
mod composer_language;
mod compression;
mod emoji;
mod file_icons;
mod files;
pub mod idb_files;
pub mod perf;
pub mod routes;
mod sync;
mod text_probe;
pub mod transcript;

pub use collation::Collation;
pub use composer_language::{Chip, ComposerLanguage, LanguageContext, Reading, Segment, SessionLink};
pub use compression::{Compression, CompressionCodec};
pub use emoji::{Emoji, EmojiMatch};
pub use file_icons::FileIcons;
pub use idb_files::{IdbFiles, IdbPosition};
pub use files::{DroppedFile, DroppedFiles, FileDropEvent, FileDropZone};
pub use perf::Perf;
pub use sync::{Data, MessageText, Workspace};
pub use text_probe::{ImeStep, KeyTiming, TextProbe};
pub use transcript::{PartImage, PartText, ToolDiff, ToolOutput, Transcript};

/// What the crate exports to TSX, imported from `openchamber-native`.
#[native_module("openchamber-native")]
fn native(registry: &mut Registry) {
    collation::register();
    nsh_base::set_default_terminal_emulator(ghostty_term::emulator);
    registry
        .module::<Native>()
        .module::<Collation>()
        .module::<Data>()
        .module::<Workspace>()
        .module::<TextProbe>()
        .module::<ComposerLanguage>()
        .module::<Emoji>()
        .module::<FileIcons>()
        .register::<FileDropZone>()
        .module::<Perf>()
        .module::<Transcript>()
        .register::<MessageText>()
        .register::<PartImage>()
        .register::<PartText>()
        .register::<ToolDiff>()
        .register::<ToolOutput>();
    registry.module::<routes::Pairing>().class::<routes::PairedHub>();
    registry.module::<routes::Routes>();
    registry.module::<Compression>().class::<CompressionCodec>();
    registry.module::<IdbFiles>();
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
