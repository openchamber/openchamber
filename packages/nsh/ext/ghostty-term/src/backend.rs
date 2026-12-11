use std::{
    cell::Cell,
    ffi::{c_int, c_void},
    ptr,
    ptr::NonNull,
};

use nsh_base::{
    TerminalColors, TerminalCursor, TerminalCursorShape, TerminalEmulator, TerminalEmulatorEvent,
    TerminalKey, TerminalLine, TerminalModes, TerminalMouseFormat, TerminalMouseTracking,
    TerminalRange, TerminalSelect, TerminalSize,
};

use crate::ffi::*;

mod callbacks;
mod grid;
mod input;
#[cfg(test)]
mod tests;

const WRITE_CHUNK: usize = 16 * 1024;
const MAX_SCROLLBACK_BYTES: usize = 64 * 1024 * 1024;

/// The matching C destructor accompanies each successful allocation.
struct Handle {
    ptr: NonNull<c_void>,
    free: unsafe extern "C" fn(*mut c_void),
}

impl Handle {
    // Only use the constructor's own destructor, and only with its output slot.
    unsafe fn from_result(
        status: GhosttyResult,
        ptr: *mut c_void,
        free: unsafe extern "C" fn(*mut c_void),
    ) -> Option<Self> {
        if status != GHOSTTY_SUCCESS {
            return None;
        }
        Some(Self {
            ptr: NonNull::new(ptr)?,
            free,
        })
    }

    fn as_ptr(&self) -> *mut c_void {
        self.ptr.as_ptr()
    }
}

impl Drop for Handle {
    fn drop(&mut self) {
        // SAFETY: the successful constructor transferred this handle to us.
        unsafe { (self.free)(self.as_ptr()) }
    }
}

#[derive(Clone, Copy)]
struct Cursor {
    position: TerminalCursor,
    visible: bool,
}

pub(super) struct Ghostty {
    keys: input::Keys,
    render: Handle,
    // Fields drop in order. Free the terminal while its userdata is still live.
    terminal: Handle,
    callbacks: callbacks::Callbacks,
    cursor: Cell<Option<Cursor>>,
    cell_size: (u32, u32),
    dropped: u64,
}

impl Ghostty {
    pub(super) fn new(size: TerminalSize, scrollback: usize) -> Option<Self> {
        let size = TerminalSize::new(size.cols.min(4096), size.rows.min(4096));
        let mut raw_render = ptr::null_mut();
        let mut raw_terminal = ptr::null_mut();
        // SAFETY: slots are valid, allocator is the library default, and each
        // successful allocation is paired with its own destructor.
        let (render, terminal) = unsafe {
            let status = ghostty_render_state_new(ptr::null(), &mut raw_render);
            let render = Handle::from_result(status, raw_render, ghostty_render_state_free)?;
            let status = ghostty_terminal_new(ptr::null(), &mut raw_terminal, size.cols, size.rows);
            let terminal = Handle::from_result(status, raw_terminal, ghostty_terminal_free)?;
            (render, terminal)
        };
        let mut emu = Self {
            keys: input::Keys::new()?,
            render,
            terminal,
            callbacks: callbacks::Callbacks::new(size),
            cursor: Cell::new(None),
            cell_size: (1, 1),
            dropped: 0,
        };
        let max_bytes = if scrollback == 0 {
            0
        } else {
            MAX_SCROLLBACK_BYTES
        };
        let blink = GhosttyTerminalModeQuery {
            mode: 12,
            value: true,
        };
        let clusters = GhosttyTerminalModeQuery {
            mode: 2027,
            value: true,
        };
        // SAFETY: each option gets the type declared in terminal.h. Callback
        // pointers and userdata live until after terminal destruction.
        let configured = unsafe {
            emu.set_raw(GHOSTTY_TERMINAL_OPT_USERDATA, emu.callbacks.userdata())
                && emu.set_raw(
                    GHOSTTY_TERMINAL_OPT_WRITE_PTY,
                    callbacks::write_pty as *const c_void,
                )
                && emu.set_raw(GHOSTTY_TERMINAL_OPT_BELL, callbacks::bell as *const c_void)
                && emu.set_raw(
                    GHOSTTY_TERMINAL_OPT_TITLE_CHANGED,
                    callbacks::title as *const c_void,
                )
                && emu.set_raw(GHOSTTY_TERMINAL_OPT_SIZE, callbacks::size as *const c_void)
                && emu.set_raw(
                    GHOSTTY_TERMINAL_OPT_DEVICE_ATTRIBUTES,
                    callbacks::device_attributes as *const c_void,
                )
                && emu.set(GHOSTTY_TERMINAL_OPT_SCROLLBACK_MAX_LINES, &scrollback)
                && emu.set(GHOSTTY_TERMINAL_OPT_SCROLLBACK_MAX_BYTES, &max_bytes)
                && emu.set(GHOSTTY_TERMINAL_OPT_DEFAULT_CURSOR_BLINK, &true)
                && emu.set(GHOSTTY_TERMINAL_OPT_MODE, &blink)
                && emu.set(GHOSTTY_TERMINAL_OPT_MODE_DEFAULT, &clusters)
        };
        if !configured || !emu.resize_to(size) {
            return None;
        }
        Some(emu)
    }

    fn terminal(&self) -> GhosttyTerminal {
        self.terminal.as_ptr()
    }

    // SAFETY: the value must match the option, including its required lifetime.
    unsafe fn set_raw(&self, option: c_int, value: *const c_void) -> bool {
        unsafe { ghostty_terminal_set(self.terminal(), option, value) == GHOSTTY_SUCCESS }
    }

    // SAFETY: the option must copy a value of type T.
    unsafe fn set<T>(&self, option: c_int, value: &T) -> bool {
        unsafe { self.set_raw(option, ptr::from_ref(value).cast()) }
    }

    // SAFETY: T must be the output type of this data key.
    unsafe fn get<T>(&self, data: c_int, out: &mut T) -> bool {
        unsafe {
            ghostty_terminal_get(self.terminal(), data, ptr::from_mut(out).cast())
                == GHOSTTY_SUCCESS
        }
    }

    fn mode(&self, mode: u16) -> bool {
        let mut query = GhosttyTerminalModeQuery { mode, value: false };
        // SAFETY: mode keys here are known DEC modes and the output type is a mode query.
        unsafe { self.get(GHOSTTY_TERMINAL_DATA_MODE, &mut query) && query.value }
    }

    fn alternate(&self) -> bool {
        let mut screen: c_int = 0;
        // SAFETY: ACTIVE_SCREEN returns a C enum.
        let read = unsafe { self.get(GHOSTTY_TERMINAL_DATA_ACTIVE_SCREEN, &mut screen) };
        read && screen == GHOSTTY_TERMINAL_SCREEN_ALTERNATE
    }

    fn screen_size(&self) -> TerminalSize {
        let mut cols = 1u16;
        let mut rows = 1u16;
        // SAFETY: both size keys write uint16_t. Read the actual grid: VT
        // commands such as DECCOLM can change it between host resizes.
        unsafe {
            self.get(GHOSTTY_TERMINAL_DATA_COLS, &mut cols);
            self.get(GHOSTTY_TERMINAL_DATA_ROWS, &mut rows);
        }
        TerminalSize::new(cols.min(4096), rows.min(4096))
    }

    fn resize_to(&mut self, size: TerminalSize) -> bool {
        let (width, height) = self.cell_size;
        let previous = self.callbacks.report_size();
        self.callbacks.set_size(GhosttySizeReportSize {
            rows: size.rows,
            columns: size.cols,
            cell_width: width,
            cell_height: height,
        });
        // SAFETY: size and pixel dimensions are nonzero and bounded.
        let status = unsafe {
            ghostty_terminal_resize(self.terminal(), size.cols, size.rows, width, height)
        };
        self.cursor.set(None);
        if status != GHOSTTY_SUCCESS {
            self.callbacks.set_size(previous);
            return false;
        }
        true
    }

    fn cursor_state(&self) -> Cursor {
        if let Some(cursor) = self.cursor.get() {
            return cursor;
        }
        let mut raw = GhosttyRenderStateCursor::default();
        let mut position = TerminalCursor::default();
        let mut visible = false;
        // SAFETY: both handles are live and confined to this terminal's
        // thread. Render-state updates don't run terminal callbacks.
        unsafe {
            if ghostty_render_state_update(self.render.as_ptr(), self.terminal()) == GHOSTTY_SUCCESS
                && ghostty_render_state_get(
                    self.render.as_ptr(),
                    GHOSTTY_RENDER_STATE_DATA_CURSOR,
                    ptr::from_mut(&mut raw).cast(),
                ) == GHOSTTY_SUCCESS
            {
                visible = raw.visible;
                position.shape = Some(match raw.visual_style {
                    GHOSTTY_RENDER_STATE_CURSOR_VISUAL_STYLE_BAR => TerminalCursorShape::Bar,
                    GHOSTTY_RENDER_STATE_CURSOR_VISUAL_STYLE_UNDERLINE => {
                        TerminalCursorShape::Underline
                    }
                    _ => TerminalCursorShape::Block,
                });
                position.blink = Some(raw.blinking);
            } else {
                self.get(GHOSTTY_TERMINAL_DATA_CURSOR_VISIBLE, &mut visible);
            }
            if raw.viewport_has_value {
                position.col = raw.viewport_x;
                position.row = raw.viewport_y;
            } else {
                self.get(GHOSTTY_TERMINAL_DATA_CURSOR_X, &mut position.col);
                self.get(GHOSTTY_TERMINAL_DATA_CURSOR_Y, &mut position.row);
            }
        }
        let cursor = Cursor { position, visible };
        self.cursor.set(Some(cursor));
        cursor
    }

    fn feed_chunk(&mut self, bytes: &[u8]) {
        let alternate = self.alternate();
        let history = self
            .line_count()
            .saturating_sub(usize::from(self.screen_size().rows));
        // Scrolling a region can move or overwrite active rows without
        // dropping any history. Only track a row that is already in history.
        let tracked = history.checked_sub(1).and_then(|index| {
            let row = u32::try_from(index).ok()?;
            let mut raw = ptr::null_mut();
            // SAFETY: point uses the active screen's history, and the output
            // slot is valid. The guard drops before its terminal can.
            unsafe {
                let status = ghostty_terminal_grid_ref_track(
                    self.terminal(),
                    GhosttyPoint::new(GHOSTTY_POINT_TAG_SCREEN, 0, row),
                    &mut raw,
                );
                Handle::from_result(status, raw, ghostty_tracked_grid_ref_free)
                    .map(|handle| (row, handle))
            }
        });
        // SAFETY: Ghostty reads only this live slice and invokes synchronous
        // callbacks using the registered userdata.
        unsafe { ghostty_terminal_vt_write(self.terminal(), bytes.as_ptr(), bytes.len()) };
        if let Some((before, tracked)) = tracked
            && alternate == self.alternate()
        {
            let mut after = GhosttyPointCoordinate::default();
            // SAFETY: the tracked handle is live and point writes a coordinate.
            let status = unsafe {
                ghostty_tracked_grid_ref_point(
                    tracked.as_ptr(),
                    GHOSTTY_POINT_TAG_SCREEN,
                    &mut after,
                )
            };
            let lost = if status == GHOSTTY_SUCCESS {
                before.saturating_sub(after.y)
            } else {
                before + 1
            };
            self.dropped = self.dropped.saturating_add(u64::from(lost));
        }
    }
}

impl TerminalEmulator for Ghostty {
    fn feed(&mut self, bytes: &[u8]) {
        for chunk in bytes.chunks(WRITE_CHUNK) {
            self.feed_chunk(chunk);
        }
        self.cursor.set(None);
    }

    fn resize(&mut self, size: TerminalSize) {
        self.resize_to(TerminalSize::new(size.cols.min(4096), size.rows.min(4096)));
    }

    fn set_cell_size(&mut self, width: f32, height: f32) {
        let pixels = |points: f32| (points.round() as u32).clamp(1, 4096);
        self.cell_size = (pixels(width), pixels(height));
    }

    fn line_count(&self) -> usize {
        let mut total = usize::from(self.screen_size().rows);
        // SAFETY: TOTAL_ROWS writes size_t.
        unsafe { self.get(GHOSTTY_TERMINAL_DATA_TOTAL_ROWS, &mut total) };
        total
    }

    fn line(&self, index: usize) -> TerminalLine {
        self.read_line(index)
    }

    fn cursor(&self) -> Option<TerminalCursor> {
        let cursor = self.cursor_state();
        cursor.visible.then_some(cursor.position)
    }

    fn cursor_position(&self) -> TerminalCursor {
        self.cursor_state().position
    }

    fn take_events(&mut self) -> Vec<TerminalEmulatorEvent> {
        self.callbacks.take_events()
    }

    fn modes(&self) -> TerminalModes {
        let mut modes = TerminalModes::default();
        modes.application_cursor = self.mode(1);
        modes.bracketed_paste = self.mode(2004);
        modes.alternate_screen = self.alternate();
        modes.mouse = if self.mode(1003) {
            TerminalMouseTracking::Any
        } else if self.mode(1002) {
            TerminalMouseTracking::Button
        } else if self.mode(1000) {
            TerminalMouseTracking::Normal
        } else if self.mode(9) {
            TerminalMouseTracking::X10
        } else {
            TerminalMouseTracking::Off
        };
        modes.mouse_format = if self.mode(1016) {
            TerminalMouseFormat::SgrPixels
        } else if self.mode(1006) {
            TerminalMouseFormat::Sgr
        } else if self.mode(1015) {
            TerminalMouseFormat::Urxvt
        } else if self.mode(1005) {
            TerminalMouseFormat::Utf8
        } else {
            TerminalMouseFormat::X10
        };
        modes
    }

    fn reset(&mut self) {
        self.dropped = self.dropped.saturating_add(
            self.line_count()
                .saturating_sub(usize::from(self.screen_size().rows)) as u64,
        );
        // CAN ends any partial escape sequence before RIS resets the screen.
        // The C reset function alone leaves the stream parser in its old state.
        let reset = b"\x18\x1bc";
        // SAFETY: the terminal is live and reads only the given byte array.
        unsafe { ghostty_terminal_vt_write(self.terminal(), reset.as_ptr(), reset.len()) };
        self.callbacks.take_events();
        self.cursor.set(None);
    }

    fn dropped_lines(&self) -> u64 {
        self.dropped
    }

    fn set_colors(&mut self, colors: &TerminalColors) {
        let rgb = |(r, g, b)| GhosttyColorRgb { r, g, b };
        let mut palette = [GhosttyColorRgb::default(); 256];
        // SAFETY: these options copy an RGB value or the full 256-entry palette.
        unsafe {
            ghostty_color_palette_default(palette.as_mut_ptr());
            for (color, ansi) in palette.iter_mut().zip(colors.ansi) {
                *color = rgb(ansi);
            }
            self.set(
                GHOSTTY_TERMINAL_OPT_COLOR_FOREGROUND,
                &rgb(colors.foreground),
            );
            self.set(
                GHOSTTY_TERMINAL_OPT_COLOR_BACKGROUND,
                &rgb(colors.background),
            );
            self.set(GHOSTTY_TERMINAL_OPT_COLOR_CURSOR, &rgb(colors.cursor));
            self.set(GHOSTTY_TERMINAL_OPT_COLOR_PALETTE, &palette);
        }
    }

    fn select(&mut self, what: TerminalSelect) -> Option<TerminalRange> {
        self.set_selection(what);
        self.selection()
    }

    fn selection(&self) -> Option<TerminalRange> {
        self.selection_range()
    }

    fn selection_text(&self) -> String {
        self.copy_selection()
    }

    fn encode_key(&mut self, key: &TerminalKey) -> Option<Vec<u8>> {
        let mut flags = 0u8;
        // SAFETY: KITTY_KEYBOARD_FLAGS writes one byte.
        unsafe { self.get(GHOSTTY_TERMINAL_DATA_KITTY_KEYBOARD_FLAGS, &mut flags) };
        let legacy_prompt = flags == 0 && !self.alternate();
        if key.cmd {
            return if legacy_prompt {
                None
            } else {
                Some(Vec::new())
            };
        }
        if legacy_prompt && key.alt && matches!(key.key.as_str(), "left" | "right" | "backspace") {
            return None;
        }
        self.keys.encode(self.terminal.as_ptr(), key)
    }

    fn encode_paste(&self, text: &str) -> String {
        input::paste(text, self.mode(2004))
    }
}
