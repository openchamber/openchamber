//! SIGINT, SIGTERM and SIGHUP as a request to quit, as Electron's `main.mjs` takes them.

use nsh_core::prelude::*;

/// The system's request to end this process.
#[module]
pub struct QuitSignal;

#[module]
impl QuitSignal {
    /// Resolves with the name of the first such signal. From this call on none of them ends the process.
    /// Never resolves on Windows, which has no such signals.
    pub async fn first() -> Result<String, String> {
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        {
            let (send, receive) = tokio::sync::oneshot::channel();
            let told = platform::listen().map_err(|error| format!("Quit signals: {error}"))?;
            std::thread::spawn(move || send.send(told()));
            if let Ok(Some(name)) = receive.await {
                return Ok(name.to_owned());
            }
        }
        std::future::pending().await
    }

    /// The coming quit leaves a downloaded update uninstalled: the system may not wait for it.
    pub fn keep_version() {
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        nsh_core::restart::discard_at_exit();
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
mod platform {
    use std::{io::{self, Read}, os::fd::IntoRawFd, sync::atomic::{AtomicI32, Ordering}};

    const SIGNALS: [(libc::c_int, &str); 3] = [(libc::SIGINT, "SIGINT"), (libc::SIGTERM, "SIGTERM"), (libc::SIGHUP, "SIGHUP")];

    /// Where the first signal is written.
    static TO: AtomicI32 = AtomicI32::new(-1);

    extern "C" fn told(signal: libc::c_int) {
        let to = TO.swap(-1, Ordering::SeqCst);
        if to < 0 {
            return;
        }
        let byte = signal as u8;
        // SAFETY: `write` may be called in a signal handler; the code it interrupted keeps its `errno`.
        unsafe {
            #[cfg(target_os = "macos")]
            let errno = libc::__error();
            #[cfg(target_os = "linux")]
            let errno = libc::__errno_location();
            let before = *errno;
            libc::write(to, (&raw const byte).cast(), 1);
            *errno = before;
        }
    }

    /// Takes the signals over; what it gives waits for the first one.
    pub(super) fn listen() -> io::Result<impl FnOnce() -> Option<&'static str> + Send> {
        let (mut from, to) = io::pipe()?;
        TO.store(to.into_raw_fd(), Ordering::SeqCst);
        for (signal, _) in SIGNALS {
            // SAFETY: a zeroed `sigaction` is an empty mask without flags, and `told` is safe in a handler.
            let set = unsafe {
                let mut action: libc::sigaction = std::mem::zeroed();
                action.sa_sigaction = told as extern "C" fn(libc::c_int) as usize;
                action.sa_flags = libc::SA_RESTART;
                libc::sigaction(signal, &action, std::ptr::null_mut())
            };
            if set != 0 {
                return Err(io::Error::last_os_error());
            }
        }
        Ok(move || {
            let mut byte = [0];
            from.read_exact(&mut byte).ok()?;
            SIGNALS.into_iter().find(|(signal, _)| *signal == libc::c_int::from(byte[0])).map(|(_, name)| name)
        })
    }

    #[cfg(test)]
    mod tests {
        use std::process::Command;

        /// Signals are the whole process's, so each case has one of its own.
        #[test]
        fn a_signal_is_told_instead_of_ending_the_process() {
            const ALONE: &str = "OC_TEST_QUIT_SIGNAL";
            let Ok(name) = std::env::var(ALONE) else {
                for (_, name) in super::SIGNALS {
                    let test = "quit_signal::platform::tests::a_signal_is_told_instead_of_ending_the_process";
                    let ran = Command::new(std::env::current_exe().unwrap()).args(["--exact", test]).env(ALONE, name).output().unwrap();
                    let said = String::from_utf8_lossy(&ran.stdout);
                    assert!(ran.status.success() && said.contains("1 passed"), "{name}: {:?} {said}", ran.status);
                }
                return;
            };
            let told = super::listen().unwrap();
            let kill = |pid: u32| assert!(Command::new("kill").args(["-s", &name[3..], &pid.to_string()]).status().unwrap().success());
            kill(std::process::id());
            assert_eq!(told(), Some(name.as_str()));
            kill(std::process::id());
            // A program the app starts still ends by it.
            let mut child = Command::new("sleep").arg("30").spawn().unwrap();
            kill(child.id());
            assert!(!child.wait().unwrap().success());
        }
    }
}
