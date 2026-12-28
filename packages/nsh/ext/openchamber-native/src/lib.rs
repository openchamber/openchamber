//! OpenChamber's own Rust, an nshm of the app (`nsh.json` `"dependencies"`):
//! what the TSX imports from `openchamber-native`. Data, sync, parsing and
//! anything that runs per streamed character land here as the port grows;
//! the UI stays in TSX.

use nsh_core::prelude::*;

mod app_window;
mod code_fence;
 mod collation;
mod composer_language;
mod compression;
mod browser_native;
mod catalogs;
mod desktop;
mod download;
mod web_context_window;
mod dev_tunnel;
mod documents;
#[cfg(target_os = "macos")]
mod drive;
mod emoji;
mod file_icons;
mod files;
pub mod highlight;
pub mod idb_files;
mod hosts;
mod interface_theme;
mod keep_awake;
mod microphone;
mod system_idle;
#[cfg(all(test, not(target_arch = "wasm32")))]
mod idle_reuse_tests;
#[cfg(all(test, not(target_arch = "wasm32")))]
mod server_identity_tests;
mod server_service;
mod open_in;
mod quit_signal;
mod packed;
#[cfg(test)]
mod page_classes;
mod page_chat;
mod page_markdown;
mod ssh;
pub mod perf;
pub mod routes;
pub mod secure_store;
mod sync;
mod text_probe;
mod typed_text;
pub mod transcript;
mod web_file_download;

pub use app_window::{AppWindows, WindowMessage};
pub use catalogs::Catalogs;
pub use collation::Collation;
pub use composer_language::{Chip, ComposerLanguage, LanguageContext, Reading, Segment, SessionLink};
pub use compression::{Compression, CompressionCodec};
pub use desktop::{DesktopCapabilities, DesktopNative, PathFilter, PickPaths};
pub use emoji::{Emoji, EmojiMatch};
pub use file_icons::FileIcons;
pub use idb_files::{IdbFiles, IdbPosition};
pub use files::{DroppedFile, DroppedFiles, DroppedReads, FileDropEvent, FileDropZone, PastedFiles};
pub use hosts::DesktopHosts;
pub use interface_theme::InterfaceTheme;
pub use ssh::DesktopSsh;
pub use server_service::DesktopServer;
pub use browser_native::BrowserNative;
pub use dev_tunnel::{DevTunnel, RelayEvent};
pub use open_in::DesktopOpenIn;
pub use keep_awake::{KeepAwake, KeepAwakeState};
pub use microphone::{Microphone, MicrophoneStart};
pub use page_chat::{ChatPages, PageOutput};
pub use page_markdown::{MarkdownPages, PageMarkdown};
pub use perf::Perf;
pub use secure_store::SecureStore;
pub use quit_signal::QuitSignal;
pub use system_idle::SystemIdle;
pub use sync::{Data, Machines, MessageText, Workspace};
pub use sync::switch::{ServerConnection, ServerSwitch, SwitchOutcome};
pub use text_probe::{ImeStep, KeyTiming, TextProbe};
pub use typed_text::{TypedText, TypedTextEvent};
pub use transcript::{LinkIcons, PartImage, PartText, PatchDiff, ToolDiff, ToolOutput, Transcript};

/// What the crate exports to TSX, imported from `openchamber-native`.
#[native_module("openchamber-native")]
fn native(registry: &mut Registry) {
    collation::register();
    highlight::install();
    #[cfg(target_os = "macos")]
    drive::start();
    nsh_base::set_default_terminal_emulator(ghostty_term::emulator);
    if Native::terminal_trace_enabled() {
        static REGISTERED: std::sync::Once = std::sync::Once::new();
        REGISTERED.call_once(|| {
            let info = serde_json::json!({ "registered": ghostty_term::preferred_emulator(), "at": "startup" });
            eprintln!("[trace terminal] emulator +0ms {info}");
        });
    }
    registry
        .module::<Native>()
        .module::<Collation>()
        .module::<DesktopNative>()
        .module::<AppWindows>()
        .module::<KeepAwake>()
        .module::<Microphone>()
        .module::<QuitSignal>()
        .module::<SystemIdle>()
        .module::<DesktopHosts>()
        .module::<DesktopSsh>()
        .module::<DesktopServer>()
        .module::<BrowserNative>()
        .module::<DevTunnel>()
        .module::<DesktopOpenIn>()
        .module::<Data>()
        .module::<ServerSwitch>()
        .module::<Workspace>()
        .module::<Machines>()
        .module::<TextProbe>()
        .module::<ComposerLanguage>()
        .module::<Emoji>()
        .module::<FileIcons>()
        .module::<web_file_download::WebFileDownload>()
        .register::<FileDropZone>()
        .register::<TypedText>()
        .module::<PastedFiles>()
        .module::<DroppedReads>()
        .module::<Perf>()
        .module::<InterfaceTheme>()
        .module::<Transcript>()
        .register::<MessageText>()
        .register::<PartImage>()
        .register::<PartText>()
        .register::<LinkIcons>()
        .register::<PatchDiff>()
        .register::<ToolDiff>()
        .register::<ToolOutput>();
    registry.module::<catalogs::Catalogs>();
    registry.module::<routes::SharedModels>().class::<routes::ModelList>();
    registry.module::<routes::Pairing>().class::<routes::PairedHub>();
    registry.class::<download::DesktopDownload>();
    registry.module::<routes::Routes>();
    registry.module::<ChatPages>();
    registry.module::<MarkdownPages>().class::<PageMarkdown>();
    registry.module::<SecureStore>();
    registry.module::<Compression>().class::<CompressionCodec>();
    registry.module::<IdbFiles>();
    registry.module::<web_context_window::WebContextWindow>();
    registry.module::<documents::Documents>();
}

/// Facts about the native half of the app.
#[module]
pub struct Native;

#[module]
impl Native {
    /// A release compiled without the test flag cannot enable terminal tracing at runtime.
    pub fn terminal_trace_enabled() -> bool {
        option_env!("OPENCHAMBER_NSH_TEST_BUILD") == Some("1")
            && std::env::var("OPENCHAMBER_NSH_TEST_BUILD").is_ok_and(|value| value == "1")
    }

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
