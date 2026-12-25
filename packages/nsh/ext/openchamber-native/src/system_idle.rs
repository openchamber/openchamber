//! Whether a person uses this computer, as Electron's
//! `powerMonitor.getSystemIdleState(60)`: `active`, `idle` after a minute
//! without input, `locked`, or `unknown` where the system does not say.
//!
//! macOS: the event source's time since the last input and the session's lock
//! flag. Windows: `GetLastInputInfo` and the session's lock flag of the
//! terminal services. Linux: the screen saver and idle services of the desktop
//! over D-Bus, asked through `busctl` with a limit of a second each; KDE on
//! Wayland answers no idle time, which is `unknown`.

use nsh_core::prelude::*;

const IDLE_AFTER_SECONDS: f64 = 60.0;

/// The person at the computer, for the desktop bridge's `desktop_get_system_idle_state`.
#[module]
pub struct SystemIdle;

#[module]
impl SystemIdle {
    /// `active`, `idle`, `locked` or `unknown`. Asked on a thread of its own:
    /// Linux waits for other processes.
    pub async fn state() -> Result<String, String> {
        let (send, receive) = tokio::sync::oneshot::channel();
        std::thread::spawn(move || {
            let _ = send.send(name(platform::locked(), platform::idle_seconds()));
        });
        receive.await.map(str::to_owned).map_err(|_| "The idle check stopped".to_owned())
    }
}

fn name(locked: bool, idle_seconds: Option<f64>) -> &'static str {
    match idle_seconds {
        _ if locked => "locked",
        Some(seconds) if seconds >= IDLE_AFTER_SECONDS => "idle",
        Some(_) => "active",
        None => "unknown",
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use core_foundation::base::{CFType, TCFType};
    use core_foundation::boolean::CFBoolean;
    use core_foundation::dictionary::{CFDictionary, CFDictionaryRef};
    use core_foundation::string::CFString;

    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGEventSourceSecondsSinceLastEventType(state: i32, event: u32) -> f64;
        fn CGSessionCopyCurrentDictionary() -> CFDictionaryRef;
    }

    /// `kCGEventSourceStateCombinedSessionState` and `kCGAnyInputEventType`.
    const COMBINED_SESSION: i32 = 0;
    const ANY_INPUT: u32 = u32::MAX;

    pub(super) fn idle_seconds() -> Option<f64> {
        // SAFETY: takes two plain numbers and only reads the event source.
        Some(unsafe { CGEventSourceSecondsSinceLastEventType(COMBINED_SESSION, ANY_INPUT) })
    }

    pub(super) fn locked() -> bool {
        // SAFETY: takes no argument; the dictionary, when there is one, is ours to release.
        let session = unsafe { CGSessionCopyCurrentDictionary() };
        if session.is_null() {
            return false;
        }
        // SAFETY: a non-null result of a Copy function, whose keys are strings.
        let session: CFDictionary<CFString, CFType> = unsafe { TCFType::wrap_under_create_rule(session) };
        session
            .find(CFString::from_static_string("CGSSessionScreenIsLocked"))
            .and_then(|flag| flag.downcast::<CFBoolean>())
            .is_some_and(bool::from)
    }
}

#[cfg(target_os = "windows")]
mod platform {
    use std::ffi::c_void;

    #[repr(C)]
    struct LastInput {
        size: u32,
        tick: u32,
    }

    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetLastInputInfo(info: *mut LastInput) -> i32;
    }

    #[link(name = "wtsapi32")]
    unsafe extern "system" {
        fn WTSQuerySessionInformationW(server: *mut c_void, session: u32, class: i32, buffer: *mut *mut c_void, bytes: *mut u32) -> i32;
        fn WTSFreeMemory(memory: *mut c_void);
    }

    /// The start of `WTSINFOEXW`; its union is aligned to 8 bytes.
    #[repr(C)]
    struct SessionInfo {
        level: u32,
        padding: u32,
        session: u32,
        state: i32,
        flags: i32,
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetTickCount() -> u32;
    }

    const CURRENT_SESSION: u32 = u32::MAX;
    const SESSION_INFO_EX: i32 = 25;
    const SESSION_LOCKED: i32 = 0;

    pub(super) fn idle_seconds() -> Option<f64> {
        let mut last = LastInput { size: 8, tick: 0 };
        // SAFETY: `last` is a valid LASTINPUTINFO of the size it names.
        let read = unsafe { GetLastInputInfo(&mut last) } != 0;
        // SAFETY: takes no argument.
        read.then(|| f64::from(unsafe { GetTickCount() }.wrapping_sub(last.tick)) / 1000.0)
    }

    pub(super) fn locked() -> bool {
        let mut buffer = std::ptr::null_mut();
        let mut bytes = 0u32;
        // SAFETY: both out pointers are valid; a buffer that came back is read
        // only when it holds the struct, and freed once.
        unsafe {
            if WTSQuerySessionInformationW(std::ptr::null_mut(), CURRENT_SESSION, SESSION_INFO_EX, &mut buffer, &mut bytes) == 0 || buffer.is_null() {
                return false;
            }
            let locked = bytes as usize >= size_of::<SessionInfo>() && {
                let info = buffer.cast::<SessionInfo>().read_unaligned();
                info.level == 1 && info.flags == SESSION_LOCKED
            };
            WTSFreeMemory(buffer);
            locked
        }
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use std::process::{Command, Stdio};

    fn call(service: &str, path: &str, method: &str) -> Option<String> {
        let output = Command::new("busctl")
            .args(["--user", "--timeout=1", "call", service, path, service, method])
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .output()
            .ok()?;
        output.status.success().then(|| String::from_utf8_lossy(&output.stdout).trim().to_owned())
    }

    /// Milliseconds from a `busctl` answer such as `t 1234`.
    pub(super) fn milliseconds(answer: &str) -> Option<f64> {
        answer.split_whitespace().nth(1)?.parse().ok()
    }

    pub(super) fn idle_seconds() -> Option<f64> {
        call("org.gnome.Mutter.IdleMonitor", "/org/gnome/Mutter/IdleMonitor/Core", "GetIdletime")
            .and_then(|answer| milliseconds(&answer))
            .or_else(|| milliseconds(&call("org.freedesktop.ScreenSaver", "/org/freedesktop/ScreenSaver", "GetSessionIdleTime")?))
            .map(|idle| idle / 1000.0)
    }

    pub(super) fn locked() -> bool {
        [("org.gnome.ScreenSaver", "/org/gnome/ScreenSaver"), ("org.freedesktop.ScreenSaver", "/org/freedesktop/ScreenSaver")]
            .iter()
            .find_map(|(service, path)| call(service, path, "GetActive"))
            .is_some_and(|answer| answer == "b true")
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
mod platform {
    pub(super) fn idle_seconds() -> Option<f64> {
        None
    }

    pub(super) fn locked() -> bool {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::name;

    #[test]
    fn a_minute_without_input_is_idle_and_a_lock_wins() {
        assert_eq!(name(false, Some(59.0)), "active");
        assert_eq!(name(false, Some(60.0)), "idle");
        assert_eq!(name(true, Some(1.0)), "locked");
        assert_eq!(name(false, None), "unknown");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_bus_answer_gives_milliseconds() {
        assert_eq!(super::platform::milliseconds("t 61000"), Some(61000.0));
        assert_eq!(super::platform::milliseconds(""), None);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn this_computer_answers() {
        assert!(super::platform::idle_seconds().is_some_and(|seconds| seconds >= 0.0));
        super::platform::locked();
    }
}
