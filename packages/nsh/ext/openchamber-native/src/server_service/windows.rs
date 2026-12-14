use std::{
    ffi::c_void,
    fs::{File, OpenOptions},
    io::{self, Read, Write},
    os::windows::{
        fs::OpenOptionsExt,
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
    },
    path::Path,
    ptr::{null, null_mut},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

type Handle = *mut c_void;
const OVERLAPPED_IO: u32 = 0x4000_0000;
/// The pipe's server may identify this process, never act as it: a squatter
/// on the pipe name gets no token to impersonate before the HMAC check.
const SECURITY_IDENTIFICATION: u32 = 0x0001_0000;
const ERROR_IO_PENDING: i32 = 997;
const ERROR_BROKEN_PIPE: i32 = 109;
const WAIT_OBJECT_0: u32 = 0;
const WAIT_TIMEOUT: u32 = 258;
const SYNCHRONIZE: u32 = 0x0010_0000;
const PROCESS_TERMINATE: u32 = 1;

#[repr(C)]
struct Overlapped {
    internal: usize,
    internal_high: usize,
    offset: [u32; 2],
    event: Handle,
}

#[link(name = "kernel32")]
unsafe extern "system" {
    fn CreateEventW(attributes: *const c_void, manual_reset: i32, initial: i32, name: *const u16) -> Handle;
    fn ReadFile(file: Handle, buffer: *mut c_void, size: u32, read: *mut u32, operation: *mut Overlapped) -> i32;
    fn WriteFile(file: Handle, buffer: *const c_void, size: u32, written: *mut u32, operation: *mut Overlapped) -> i32;
    fn GetOverlappedResult(file: Handle, operation: *mut Overlapped, bytes: *mut u32, wait: i32) -> i32;
    fn CancelIoEx(file: Handle, operation: *mut Overlapped) -> i32;
    fn WaitForSingleObject(handle: Handle, millis: u32) -> u32;
    fn GetNamedPipeServerProcessId(pipe: Handle, process_id: *mut u32) -> i32;
    fn OpenProcess(access: u32, inherit: i32, pid: u32) -> Handle;
    fn TerminateProcess(process: Handle, exit_code: u32) -> i32;
}

#[derive(Default)]
struct Control {
    closed: AtomicBool,
    read_timeout: Mutex<Option<Duration>>,
}

pub(super) struct NamedPipe {
    file: File,
    control: Arc<Control>,
    pid: u32,
}

impl NamedPipe {
    pub(super) fn connect(path: &Path) -> io::Result<Self> {
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .custom_flags(OVERLAPPED_IO)
            .security_qos_flags(SECURITY_IDENTIFICATION)
            .open(path)?;
        let mut pid = 0;
        if unsafe { GetNamedPipeServerProcessId(file.as_raw_handle(), &mut pid) } == 0 || pid == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(Self { file, control: Arc::default(), pid })
    }

    pub(super) fn peer_pid(&self) -> u32 {
        self.pid
    }

    pub(super) fn try_clone(&self) -> io::Result<Self> {
        Ok(Self { file: self.file.try_clone()?, control: self.control.clone(), pid: self.pid })
    }

    pub(super) fn set_read_timeout(&self, timeout: Option<Duration>) -> io::Result<()> {
        *self.control.read_timeout.lock().map_err(|_| io::Error::other("pipe timeout lock poisoned"))? = timeout;
        Ok(())
    }

    pub(super) fn shutdown(&self, _: std::net::Shutdown) -> io::Result<()> {
        self.control.closed.store(true, Ordering::Release);
        Ok(())
    }

    fn transfer(
        &self,
        timeout: Option<Duration>,
        begin: impl FnOnce(Handle, *mut u32, *mut Overlapped) -> i32,
    ) -> io::Result<usize> {
        let event = unsafe { CreateEventW(null(), 1, 0, null()) };
        if event.is_null() {
            return Err(io::Error::last_os_error());
        }
        let event = unsafe { OwnedHandle::from_raw_handle(event) };
        let mut operation = Overlapped { internal: 0, internal_high: 0, offset: [0; 2], event: event.as_raw_handle() };
        let handle = self.file.as_raw_handle();
        let mut bytes = 0;
        if self.control.closed.load(Ordering::Acquire) {
            return Err(io::ErrorKind::BrokenPipe.into());
        }
        if begin(handle, &mut bytes, &mut operation) != 0 {
            return Ok(bytes as usize);
        }
        let error = io::Error::last_os_error();
        if error.raw_os_error() != Some(ERROR_IO_PENDING) {
            return Err(error);
        }
        let started = Instant::now();
        let interrupted = loop {
            match unsafe { WaitForSingleObject(event.as_raw_handle(), 50) } {
                WAIT_OBJECT_0 => {
                    if unsafe { GetOverlappedResult(handle, &mut operation, &mut bytes, 0) } != 0 {
                        return Ok(bytes as usize);
                    }
                    return Err(io::Error::last_os_error());
                }
                WAIT_TIMEOUT => {
                    if self.control.closed.load(Ordering::Acquire) {
                        break io::ErrorKind::BrokenPipe.into();
                    }
                    if timeout.is_some_and(|timeout| started.elapsed() >= timeout) {
                        break io::ErrorKind::TimedOut.into();
                    }
                }
                _ => break io::Error::last_os_error(),
            }
        };
        unsafe {
            CancelIoEx(handle, &mut operation);
            GetOverlappedResult(handle, &mut operation, &mut bytes, 1);
        }
        Err(interrupted)
    }
}

impl Read for NamedPipe {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        let timeout = *self.control.read_timeout.lock().map_err(|_| io::Error::other("pipe timeout lock poisoned"))?;
        let size = buffer.len().min(u32::MAX as usize) as u32;
        let result = self.transfer(timeout, |handle, read, operation| unsafe {
            ReadFile(handle, buffer.as_mut_ptr().cast(), size, read, operation)
        });
        match result {
            Err(error) if error.raw_os_error() == Some(ERROR_BROKEN_PIPE) => Ok(0),
            result => result,
        }
    }
}

impl Write for NamedPipe {
    fn write(&mut self, buffer: &[u8]) -> io::Result<usize> {
        let size = buffer.len().min(u32::MAX as usize) as u32;
        self.transfer(Some(Duration::from_secs(5)), |handle, written, operation| unsafe {
            WriteFile(handle, buffer.as_ptr().cast(), size, written, operation)
        })
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

pub(super) struct ServiceProcess(OwnedHandle);

impl ServiceProcess {
    pub(super) fn open(pid: u32) -> io::Result<Self> {
        let handle = unsafe { OpenProcess(SYNCHRONIZE | PROCESS_TERMINATE, 0, pid) };
        if handle == null_mut() {
            Err(io::Error::last_os_error())
        } else {
            Ok(Self(unsafe { OwnedHandle::from_raw_handle(handle) }))
        }
    }

    pub(super) fn stopped(&self) -> bool {
        unsafe { WaitForSingleObject(self.0.as_raw_handle(), 0) == WAIT_OBJECT_0 }
    }

    pub(super) fn terminate(&self) -> io::Result<()> {
        if unsafe { TerminateProcess(self.0.as_raw_handle(), 1) } == 0 {
            Err(io::Error::last_os_error())
        } else {
            Ok(())
        }
    }
}
