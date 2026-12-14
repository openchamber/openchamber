//! NSH's terminal emulator backed by the pinned libghostty-vt static archive.

use nsh_base::{TerminalEmulator, TerminalSize, VtEmulator};

#[cfg(ghostty)]
mod backend;
#[cfg(ghostty)]
mod ffi;

/// The backend the registered factory tries first on this build.
pub fn preferred_emulator() -> &'static str {
    if cfg!(ghostty) { "Ghostty" } else { "VtEmulator" }
}

/// The process-wide terminal factory registered by OpenChamber's native module.
pub fn emulator(size: TerminalSize, scrollback: usize) -> Box<dyn TerminalEmulator> {
    let size = TerminalSize::new(size.cols.min(4096), size.rows.min(4096));
    #[cfg(ghostty)]
    if let Some(emulator) = backend::Ghostty::new(size, scrollback) {
        return Box::new(emulator);
    }
    Box::new(VtEmulator::new(size, scrollback))
}
