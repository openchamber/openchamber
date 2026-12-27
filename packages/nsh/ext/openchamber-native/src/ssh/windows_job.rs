//! On Windows ssh ends with the app, however the app ends: a tunnel left behind would keep its port
//! and the way into the other machine. Electron gets this from Node, which puts what it starts into
//! such a job (libuv, `uv__job_create`). On macOS and Linux neither app does it.

use std::{io, os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle}, process::Child, ptr, sync::LazyLock};

use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation, SetInformationJobObject,
};

/// Never closed by the app: Windows does it when the app is gone, and ends what is in the job.
static JOB: LazyLock<Option<OwnedHandle>> = LazyLock::new(|| {
    // SAFETY: no attributes and no name are allowed, and the handle is not inherited then. It is
    // owned from here on, and `limits` is what this class of information takes.
    unsafe {
        let job = CreateJobObjectW(ptr::null(), ptr::null());
        if job.is_null() {
            return None;
        }
        let job = OwnedHandle::from_raw_handle(job);
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK;
        let size = size_of_val(&limits) as u32;
        (SetInformationJobObject(job.as_raw_handle(), JobObjectExtendedLimitInformation, (&raw const limits).cast(), size) != 0).then_some(job)
    }
});

/// Ties `child` to the app's life. An error leaves it running as before.
pub(super) fn ends_with_app(child: &Child) -> io::Result<()> {
    let job = JOB.as_ref().ok_or_else(|| io::Error::other("no job object"))?;
    // SAFETY: both handles are open: the job is never closed and `child` is borrowed.
    match unsafe { AssignProcessToJobObject(job.as_raw_handle(), child.as_raw_handle()) } {
        0 => Err(io::Error::last_os_error()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use std::{io::{BufRead, BufReader}, process::{Command, Stdio}, time::Duration};

    const APP: &str = "OC_TEST_JOB_APP";

    fn runs(pid: &str) -> bool {
        let list = Command::new("tasklist").args(["/NH", "/FI", &format!("PID eq {pid}")]).output().unwrap();
        String::from_utf8_lossy(&list.stdout).contains(pid)
    }

    /// The test starts itself again as "the app", which starts a long command and is then killed.
    #[test]
    fn a_killed_app_takes_its_ssh_along() {
        if std::env::var_os(APP).is_some() {
            let mut child = Command::new("ping").args(["-n", "120", "127.0.0.1"]).stdout(Stdio::null()).spawn().unwrap();
            if let Err(error) = super::ends_with_app(&child) {
                child.kill().unwrap();
                panic!("not in the job: {error}");
            }
            println!("\nstarted {}", child.id());
            child.wait().unwrap();
            return;
        }
        let mut app = Command::new(std::env::current_exe().unwrap())
            .args(["a_killed_app_takes_its_ssh_along", "--nocapture"]).env(APP, "1").stdout(Stdio::piped()).spawn().unwrap();
        let pid = BufReader::new(app.stdout.take().unwrap()).lines().map_while(Result::ok)
            .find_map(|line| line.strip_prefix("started ").map(str::to_owned)).unwrap();
        assert!(runs(&pid));
        app.kill().unwrap();
        app.wait().unwrap();
        let gone = (0..50).any(|_| {
            std::thread::sleep(Duration::from_millis(100));
            !runs(&pid)
        });
        assert!(gone, "process {pid} outlived the app");
    }
}
