use std::{
    path::{Path, PathBuf},
    sync::OnceLock,
};

use nsh_platform_macos::{
    objc2::{
        msg_send,
        rc::{Retained, autoreleasepool},
        runtime::{AnyClass, AnyObject},
    },
    objc2_foundation::{NSError, NSString},
};

const PLIST: &str = "dev.openchamber.nsh.server.plist";

fn bundle_contents() -> Option<PathBuf> {
    let executable = std::env::current_exe().ok()?;
    Some(executable.parent()?.parent()?.to_owned())
}

pub(super) fn available() -> bool {
    bundle_contents().is_some_and(|path| path.join("Library/LaunchAgents").join(PLIST).is_file())
}

fn service() -> Option<Retained<AnyObject>> {
    if !available() {
        return None;
    }
    static LOADED: OnceLock<bool> = OnceLock::new();
    if !LOADED.get_or_init(|| unsafe {
        !libc::dlopen(
            c"/System/Library/Frameworks/ServiceManagement.framework/ServiceManagement".as_ptr(),
            libc::RTLD_LAZY,
        )
        .is_null()
    }) {
        return None;
    }
    let class = AnyClass::get(c"SMAppService")?;
    unsafe { msg_send![class, agentServiceWithPlistName: &*NSString::from_str(PLIST)] }
}

fn registered(service: &AnyObject) -> bool {
    let status: isize = unsafe { msg_send![service, status] };
    matches!(status, 1 | 2)
}

pub(super) fn enabled() -> bool {
    autoreleasepool(|_| {
        service().is_some_and(|service| {
            let status: isize = unsafe { msg_send![&*service, status] };
            status == 1
        })
    })
}

pub(super) fn set_enabled(enabled: bool) -> Result<(), String> {
    autoreleasepool(|_| {
        let service = service().ok_or("The app does not carry a login agent")?;
        if registered(&service) == enabled {
            return Ok(());
        }
        let result: Result<(), Retained<NSError>> = unsafe {
            if enabled {
                msg_send![&*service, registerAndReturnError: _]
            } else {
                msg_send![&*service, unregisterAndReturnError: _]
            }
        };
        if registered(&service) == enabled {
            Ok(())
        } else {
            Err(result
                .err()
                .map(|error| error.localizedDescription().to_string())
                .unwrap_or_else(|| "The login agent did not change state".into()))
        }
    })
}

pub(super) fn save_launch(profile: &Path, settings: &Path, registry: &str, cwd: &str) -> Result<(), String> {
    let home = super::home_dir().ok_or("The login agent has no home directory")?;
    let directory = home.join("Library/Application Support/dev.openchamber.nsh");
    std::fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
    let env: serde_json::Map<String, serde_json::Value> = [
        "OPENCHAMBER_DATA_DIR",
        "OPENCHAMBER_RELAY_HOST",
        "XDG_DATA_HOME",
        "XDG_CONFIG_HOME",
        "XDG_STATE_HOME",
        "XDG_CACHE_HOME",
    ]
    .into_iter()
    .filter_map(|key| std::env::var(key).ok().map(|value| (key.into(), value.into())))
    .collect();
    let record =
        serde_json::json!({ "userData": profile, "settings": settings, "registry": registry, "cwd": cwd, "env": env });
    crate::hosts::write_private(&directory.join("server-agent.json"), record.to_string().as_bytes())
}
