//! Keeping the machine awake while the app runs, as the Electron app's
//! `powerSaveBlocker.start('prevent-app-suspension')`: the system does not
//! sleep on idle, the display may still turn off. One hold per app; turning
//! it on twice keeps one, turning it off releases it.
//!
//! macOS: an IOKit power assertion (`PreventUserIdleSystemSleep`). Windows:
//! `SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED)` on a thread
//! that lives as long as the hold. Linux: a `systemd-inhibit` child holding
//! logind's idle and sleep inhibitor, ended with the hold, and on its own
//! within 15 s once the app's process is gone (a crash included).

use std::sync::Mutex;

use nsh_core::prelude::*;

static HOLD: Mutex<Option<platform::Hold>> = Mutex::new(None);

/// Whether the machine is kept awake, and whether this platform can.
#[derive(Clone, Debug, JsObject)]
pub struct KeepAwakeState {
    /// This platform can hold the machine awake.
    pub supported: bool,
    /// This platform can tell whether the machine runs on its battery.
    pub supports_power_source: bool,
    /// A hold is in place now.
    pub active: bool,
}

/// The power hold of the desktop bridge's `desktop_set_keep_awake`.
#[module]
pub struct KeepAwake;

#[module]
impl KeepAwake {
    /// The hold's state now.
    pub fn state() -> KeepAwakeState {
        let active = HOLD.lock().map(|hold| hold.is_some()).unwrap_or(false);
        KeepAwakeState { supported: platform::SUPPORTED, supports_power_source: platform::POWER_SOURCE, active }
    }

    /// Takes the hold (`true`) or releases it (`false`); resolves with the
    /// state after it.
    pub fn set(enabled: bool) -> Result<KeepAwakeState, String> {
        let mut hold = HOLD.lock().map_err(|_| "keep awake: lock poisoned".to_owned())?;
        if enabled && hold.is_none() {
            *hold = Some(platform::Hold::take()?);
        } else if !enabled {
            hold.take();
        }
        Ok(KeepAwakeState { supported: platform::SUPPORTED, supports_power_source: platform::POWER_SOURCE, active: hold.is_some() })
    }

    /// Whether the machine runs on its battery now; false where
    /// `supportsPowerSource` is.
    pub fn on_battery() -> bool {
        platform::on_battery()
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use std::ffi::c_void;

    use nsh_platform_macos::objc2_foundation::NSString;

    pub(super) const SUPPORTED: bool = true;
    pub(super) const POWER_SOURCE: bool = true;

    #[link(name = "IOKit", kind = "framework")]
    unsafe extern "C" {
        fn IOPSGetTimeRemainingEstimate() -> f64;
    }

    /// `kIOPSTimeRemainingUnlimited`: running from a power adapter.
    const ON_ADAPTER: f64 = -2.0;

    pub(super) fn on_battery() -> bool {
        // SAFETY: takes no argument and only reads the power sources.
        (unsafe { IOPSGetTimeRemainingEstimate() } - ON_ADAPTER).abs() > f64::EPSILON
    }

    #[link(name = "IOKit", kind = "framework")]
    unsafe extern "C" {
        fn IOPMAssertionCreateWithName(kind: *const c_void, level: u32, name: *const c_void, id: *mut u32) -> i32;
        fn IOPMAssertionRelease(id: u32) -> i32;
    }

    const LEVEL_ON: u32 = 255;

    pub(super) struct Hold(u32);

    impl Hold {
        pub(super) fn take() -> Result<Self, String> {
            let kind = NSString::from_str("PreventUserIdleSystemSleep");
            let name = NSString::from_str("OpenChamber keeps the machine awake while agents work");
            let mut id = 0u32;
            // SAFETY: NSString is toll-free bridged to CFString; both live
            // across the call, and `id` is a valid out pointer.
            let status = unsafe {
                IOPMAssertionCreateWithName(
                    std::ptr::from_ref(&*kind).cast(),
                    LEVEL_ON,
                    std::ptr::from_ref(&*name).cast(),
                    &mut id,
                )
            };
            if status == 0 {
                Ok(Hold(id))
            } else {
                Err(format!("keep awake: IOPMAssertionCreateWithName failed ({status})"))
            }
        }
    }

    impl Drop for Hold {
        fn drop(&mut self) {
            // SAFETY: releases the assertion this hold created, once.
            unsafe {
                IOPMAssertionRelease(self.0);
            }
        }
    }
}

#[cfg(target_os = "windows")]
mod platform {
    use std::sync::mpsc;

    pub(super) const SUPPORTED: bool = true;
    pub(super) const POWER_SOURCE: bool = true;

    #[repr(C)]
    #[derive(Default)]
    struct PowerStatus {
        ac_line: u8,
        battery_flag: u8,
        battery_percent: u8,
        system_flag: u8,
        battery_seconds: u32,
        battery_full_seconds: u32,
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetSystemPowerStatus(status: *mut PowerStatus) -> i32;
    }

    pub(super) fn on_battery() -> bool {
        let mut status = PowerStatus::default();
        // SAFETY: `status` is a valid SYSTEM_POWER_STATUS to write to.
        let read = unsafe { GetSystemPowerStatus(&mut status) } != 0;
        read && status.ac_line == 0
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn SetThreadExecutionState(flags: u32) -> u32;
    }

    const ES_CONTINUOUS: u32 = 0x8000_0000;
    const ES_SYSTEM_REQUIRED: u32 = 0x0000_0001;

    pub(super) struct Hold(Option<mpsc::Sender<()>>);

    impl Hold {
        pub(super) fn take() -> Result<Self, String> {
            let (release, wait) = mpsc::channel::<()>();
            let (taken, started) = mpsc::channel::<bool>();
            std::thread::Builder::new()
                .name("openchamber-keep-awake".into())
                .spawn(move || {
                    // SAFETY: the documented call; the state belongs to this
                    // thread until it resets it below.
                    let ok = unsafe { SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED) } != 0;
                    let _ = taken.send(ok);
                    let _ = wait.recv();
                    // SAFETY: as above, back to the default state.
                    unsafe {
                        SetThreadExecutionState(ES_CONTINUOUS);
                    }
                })
                .map_err(|error| format!("keep awake: {error}"))?;
            match started.recv() {
                Ok(true) => Ok(Hold(Some(release))),
                _ => Err("keep awake: SetThreadExecutionState failed".into()),
            }
        }
    }

    impl Drop for Hold {
        fn drop(&mut self) {
            if let Some(release) = self.0.take() {
                let _ = release.send(());
            }
        }
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use std::process::{Child, Command, Stdio};

    pub(super) const SUPPORTED: bool = true;
    pub(super) const POWER_SOURCE: bool = false;

    pub(super) fn on_battery() -> bool {
        false
    }

    pub(super) struct Hold(Child);

    impl Hold {
        pub(super) fn take() -> Result<Self, String> {
            let child = Command::new("systemd-inhibit")
                .args([
                    "--what=idle:sleep",
                    "--who=OpenChamber",
                    "--why=Agents are working",
                    "--mode=block",
                    "sh",
                    "-c",
                    "while kill -0 \"$1\" 2>/dev/null; do sleep 15; done",
                    "sh",
                ])
                .arg(std::process::id().to_string())
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .map_err(|error| format!("keep awake: systemd-inhibit: {error}"))?;
            Ok(Hold(child))
        }
    }

    impl Drop for Hold {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
mod platform {
    pub(super) const SUPPORTED: bool = false;
    pub(super) const POWER_SOURCE: bool = false;

    pub(super) fn on_battery() -> bool {
        false
    }

    pub(super) struct Hold;

    impl Hold {
        pub(super) fn take() -> Result<Self, String> {
            Err("keep awake is not available on this platform".into())
        }
    }
}
