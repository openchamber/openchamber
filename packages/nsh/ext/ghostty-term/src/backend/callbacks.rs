use std::{
    cell::UnsafeCell,
    ffi::c_void,
    panic::{AssertUnwindSafe, catch_unwind},
    ptr::{self, NonNull},
};

use nsh_base::{TerminalEmulatorEvent, TerminalSize};

use crate::ffi::*;

const MAX_REPLY_BYTES: usize = 64 * 1024;
const MAX_TITLE_BYTES: usize = 4096;

struct State {
    size: GhosttySizeReportSize,
    events: Vec<TerminalEmulatorEvent>,
}

/// Ghostty retains a raw pointer. Keep the allocation separate from the
/// emulator so moving the latter never moves or retags the userdata.
pub(super) struct Callbacks(NonNull<UnsafeCell<State>>);

impl Callbacks {
    pub(super) fn new(size: TerminalSize) -> Self {
        let state = State {
            size: GhosttySizeReportSize {
                rows: size.rows,
                columns: size.cols,
                cell_width: 1,
                cell_height: 1,
            },
            events: Vec::new(),
        };
        // SAFETY: Box::into_raw always returns non-null.
        Self(unsafe { NonNull::new_unchecked(Box::into_raw(Box::new(UnsafeCell::new(state)))) })
    }

    pub(super) fn userdata(&self) -> *mut c_void {
        self.0.as_ptr().cast()
    }

    pub(super) fn report_size(&self) -> GhosttySizeReportSize {
        // SAFETY: calls are synchronous and no C call is active while Rust reads.
        unsafe { (*UnsafeCell::raw_get(self.0.as_ptr())).size }
    }

    pub(super) fn set_size(&mut self, size: GhosttySizeReportSize) {
        // SAFETY: Rust only mutates the state between C calls.
        unsafe { (*UnsafeCell::raw_get(self.0.as_ptr())).size = size };
    }

    pub(super) fn take_events(&mut self) -> Vec<TerminalEmulatorEvent> {
        // SAFETY: Rust only mutates the state between C calls.
        unsafe { std::mem::take(&mut (*UnsafeCell::raw_get(self.0.as_ptr())).events) }
    }
}

impl Drop for Callbacks {
    fn drop(&mut self) {
        // SAFETY: this allocation was boxed once, and the terminal that could
        // access it has already been freed.
        unsafe { drop(Box::from_raw(self.0.as_ptr())) };
    }
}

// SAFETY: non-null userdata must come from a live Callbacks allocation. The
// C API runs callbacks synchronously, and none of our callbacks can reenter it
// to write to the terminal or call code outside this module.
unsafe fn queue(userdata: *mut c_void, event: impl FnOnce() -> Option<TerminalEmulatorEvent>) {
    let userdata = userdata.cast::<UnsafeCell<State>>();
    if userdata.is_null() || !userdata.is_aligned() {
        return;
    }
    if let Err(payload) = catch_unwind(AssertUnwindSafe(|| {
        let Some(event) = event() else { return };
        // SAFETY: the callback is the only access to the live state here.
        let events = unsafe { &mut (*UnsafeCell::raw_get(userdata)).events };
        if events.try_reserve(1).is_ok() {
            events.push(event);
        }
    })) {
        // No destructor belonging to a panic payload runs in the C frame.
        std::mem::forget(payload);
    }
}

pub(super) unsafe extern "C" fn write_pty(
    _terminal: GhosttyTerminal,
    userdata: *mut c_void,
    data: *const u8,
    len: usize,
) {
    if data.is_null() || len == 0 || len > MAX_REPLY_BYTES {
        return;
    }
    // SAFETY: Ghostty owns data[0..len] for the duration of this callback.
    unsafe {
        queue(userdata, || {
            let mut bytes = Vec::new();
            bytes.try_reserve_exact(len).ok()?;
            bytes.extend_from_slice(std::slice::from_raw_parts(data, len));
            Some(TerminalEmulatorEvent::Reply(bytes))
        })
    };
}

pub(super) unsafe extern "C" fn bell(_terminal: GhosttyTerminal, userdata: *mut c_void) {
    // SAFETY: this is the userdata installed on the terminal.
    unsafe { queue(userdata, || Some(TerminalEmulatorEvent::Bell)) };
}

pub(super) unsafe extern "C" fn title(terminal: GhosttyTerminal, userdata: *mut c_void) {
    if terminal.is_null() {
        return;
    }
    // SAFETY: the C API permits read-only queries in callbacks, and the
    // returned title is copied before control returns to the terminal.
    unsafe {
        queue(userdata, || {
            let mut title = GhosttyString {
                ptr: ptr::null(),
                len: 0,
            };
            if ghostty_terminal_get(
                terminal,
                GHOSTTY_TERMINAL_DATA_TITLE,
                ptr::from_mut(&mut title).cast(),
            ) != GHOSTTY_SUCCESS
                || title.len > MAX_TITLE_BYTES
            {
                return None;
            }
            let bytes = if title.len == 0 {
                &[]
            } else if title.ptr.is_null() {
                return None;
            } else {
                std::slice::from_raw_parts(title.ptr, title.len)
            };
            Some(TerminalEmulatorEvent::Title(
                String::from_utf8_lossy(bytes).into_owned(),
            ))
        })
    };
}

pub(super) unsafe extern "C" fn size(
    _terminal: GhosttyTerminal,
    userdata: *mut c_void,
    out: *mut GhosttySizeReportSize,
) -> bool {
    let userdata = userdata.cast::<UnsafeCell<State>>();
    if userdata.is_null() || !userdata.is_aligned() || out.is_null() || !out.is_aligned() {
        return false;
    }
    // SAFETY: Ghostty supplies an aligned writable size slot and our userdata.
    unsafe { out.write((*UnsafeCell::raw_get(userdata)).size) };
    true
}

pub(super) unsafe extern "C" fn device_attributes(
    _terminal: GhosttyTerminal,
    _userdata: *mut c_void,
    out: *mut GhosttyDeviceAttributes,
) -> bool {
    if out.is_null() || !out.is_aligned() {
        return false;
    }
    let mut features = [0; 64];
    features[0] = 22;
    // SAFETY: Ghostty supplies an aligned writable attributes slot.
    unsafe {
        out.write(GhosttyDeviceAttributes {
            primary: GhosttyDeviceAttributesPrimary {
                conformance_level: 62,
                features,
                num_features: 1,
            },
            secondary: GhosttyDeviceAttributesSecondary {
                device_type: 0,
                firmware_version: 0,
                rom_cartridge: 0,
            },
            tertiary_unit_id: 0,
        })
    };
    true
}
