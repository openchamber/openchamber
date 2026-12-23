//! Asks a Wayland compositor to blur the desktop behind OpenChamber's
//! transparent windows. Electron has no API for this on Linux, so the app
//! connects through this proxy, which adds the ext-background-effect-v1
//! requests. See DOCUMENTATION.md.

mod blur;
mod probe;

use std::{io::Read, path::PathBuf, process::exit, sync::OnceLock, thread};

use wl_proxy::{baseline::Baseline, simple::SimpleProxy};

const BASELINE: Baseline = Baseline::V6;

/// `wl-proxy` drops a connection it cannot forward and says why only here.
/// The app points stderr at its own log file.
struct Stderr;

impl log::Log for Stderr {
    fn enabled(&self, metadata: &log::Metadata) -> bool {
        metadata.level() <= log::Level::Warn
    }

    fn log(&self, record: &log::Record) {
        if self.enabled(record.metadata()) {
            eprintln!("[window-blur] {}: {}", record.level(), record.args());
        }
    }

    fn flush(&self) {}
}

fn main() {
    let serve = match std::env::args().nth(1).as_deref() {
        Some("probe") => false,
        Some("serve") => true,
        _ => {
            eprintln!("usage: openchamber-window-blur probe|serve");
            exit(2);
        }
    };
    if log::set_logger(&Stderr).is_ok() {
        log::set_max_level(log::LevelFilter::Warn);
    }
    if serve {
        outlive_the_app();
    }
    if !probe::compositor_can_blur() {
        exit(1);
    }
    if !serve {
        println!("supported");
        return;
    }
    let proxy = match SimpleProxy::new(BASELINE) {
        Ok(proxy) => proxy,
        Err(error) => {
            eprintln!("[window-blur] could not open a display socket: {error}");
            exit(3);
        }
    };
    exit_with_the_app(proxy.display().to_owned());
    println!("{}", proxy.display());
    let error = proxy.run(blur::Display::default);
    eprintln!("[window-blur] stopped: {error}");
    exit(1);
}

/// Continues in a child process while this one waits to log how it ended.
/// The app cannot log it: Chromium exits as soon as the display is gone.
fn outlive_the_app() {
    // The app loses its windows when the proxy ends, so only the app's own
    // exit ends it: a Ctrl+C or a session stop also signals the app, which
    // still has to save its state.
    for signal in [libc::SIGINT, libc::SIGTERM, libc::SIGHUP] {
        // SAFETY: SIG_IGN installs no handler, so no code runs in signal context.
        unsafe { libc::signal(signal, libc::SIG_IGN) };
    }
    let watcher = std::process::id();
    // SAFETY: no other thread exists yet, so the child may run any code.
    let proxy = unsafe { libc::fork() };
    if proxy < 0 {
        eprintln!("[window-blur] could not start: {}", std::io::Error::last_os_error());
        exit(3);
    }
    if proxy == 0 {
        // SAFETY: plain system call. The app can stop only the watcher, and a
        // frozen proxy has to go with it.
        unsafe { libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL) };
        if std::os::unix::process::parent_id() != watcher {
            exit(3);
        }
        return;
    }
    let mut status = 0;
    // SAFETY: `status` is a valid pointer for the whole call.
    while unsafe { libc::waitpid(proxy, &mut status, 0) } < 0 {}
    if libc::WIFSIGNALED(status) {
        let signal = libc::WTERMSIG(status);
        eprintln!("[window-blur] the helper was stopped by signal {signal}, and the app closes with it");
        exit(3);
    }
    exit(libc::WEXITSTATUS(status));
}

/// Stdin closes when the app exits or crashes.
fn exit_with_the_app(display: String) {
    static SOCKET: OnceLock<Option<PathBuf>> = OnceLock::new();
    let socket = SOCKET.get_or_init(|| {
        std::env::var_os("XDG_RUNTIME_DIR").map(|directory| PathBuf::from(directory).join(display))
    });
    thread::spawn(move || {
        let mut stdin = std::io::stdin().lock();
        while matches!(stdin.read(&mut [0; 64]), Ok(1..)) {}
        if let Some(socket) = socket {
            let _ = std::fs::remove_file(socket);
            let _ = std::fs::remove_file(socket.with_extension("lock"));
        }
        exit(0);
    });
}
