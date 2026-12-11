//! C ABI subset of libghostty-vt 1.4.0 (83fb95624b04).
//! Adapted from opencode-rune (MIT); see ../licenses/opencode-rune.txt.

use std::ffi::{c_char, c_int, c_void};

pub type GhosttyResult = c_int;

pub const GHOSTTY_SUCCESS: GhosttyResult = 0;

pub const GHOSTTY_OUT_OF_SPACE: GhosttyResult = -3;

pub const GHOSTTY_NO_VALUE: GhosttyResult = -4;

pub type GhosttyTerminal = *mut c_void;

pub type GhosttyRenderState = *mut c_void;

pub type GhosttyKeyEncoder = *mut c_void;

pub type GhosttyKeyEvent = *mut c_void;

pub type GhosttyAllocator = c_void;

pub type GhosttyCell = u64;

pub type GhosttyRow = u64;

pub type GhosttyMode = u16;

pub type GhosttyMods = u16;

pub const GHOSTTY_MODS_SHIFT: GhosttyMods = 1 << 0;

pub const GHOSTTY_MODS_CTRL: GhosttyMods = 1 << 1;

pub const GHOSTTY_MODS_ALT: GhosttyMods = 1 << 2;

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct GhosttyString {
    pub ptr: *const u8,
    pub len: usize,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct GhosttyColorRgb {
    pub r: u8,
    pub g: u8,
    pub b: u8,
}

pub const GHOSTTY_STYLE_COLOR_NONE: c_int = 0;

pub const GHOSTTY_STYLE_COLOR_PALETTE: c_int = 1;

pub const GHOSTTY_STYLE_COLOR_RGB: c_int = 2;

#[repr(C)]
#[derive(Clone, Copy)]
pub union GhosttyStyleColorValue {
    pub palette: u8,
    pub rgb: GhosttyColorRgb,
    pub _padding: u64,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct GhosttyStyleColor {
    pub tag: c_int,
    pub value: GhosttyStyleColorValue,
}

impl Default for GhosttyStyleColor {
    fn default() -> Self {
        Self {
            tag: GHOSTTY_STYLE_COLOR_NONE,
            value: GhosttyStyleColorValue { _padding: 0 },
        }
    }
}

pub const GHOSTTY_SGR_UNDERLINE_NONE: c_int = 0;

#[repr(C)]
#[derive(Clone, Copy)]
pub struct GhosttyStyle {
    pub size: usize,
    pub fg_color: GhosttyStyleColor,
    pub bg_color: GhosttyStyleColor,
    pub underline_color: GhosttyStyleColor,
    pub bold: bool,
    pub italic: bool,
    pub faint: bool,
    pub blink: bool,
    pub inverse: bool,
    pub invisible: bool,
    pub strikethrough: bool,
    pub overline: bool,
    pub underline: c_int,
}

impl Default for GhosttyStyle {
    fn default() -> Self {
        Self {
            size: std::mem::size_of::<Self>(),
            fg_color: GhosttyStyleColor::default(),
            bg_color: GhosttyStyleColor::default(),
            underline_color: GhosttyStyleColor::default(),
            bold: false,
            italic: false,
            faint: false,
            blink: false,
            inverse: false,
            invisible: false,
            strikethrough: false,
            overline: false,
            underline: GHOSTTY_SGR_UNDERLINE_NONE,
        }
    }
}

pub const GHOSTTY_POINT_TAG_ACTIVE: c_int = 0;

pub const GHOSTTY_POINT_TAG_SCREEN: c_int = 2;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct GhosttyPointCoordinate {
    pub x: u16,
    pub y: u32,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub union GhosttyPointValue {
    pub coordinate: GhosttyPointCoordinate,
    pub _padding: [u64; 2],
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct GhosttyPoint {
    pub tag: c_int,
    pub value: GhosttyPointValue,
}

impl GhosttyPoint {
    pub fn new(tag: c_int, x: u16, y: u32) -> Self {
        let mut value = GhosttyPointValue { _padding: [0; 2] };
        value.coordinate = GhosttyPointCoordinate { x, y };
        Self { tag, value }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct GhosttyGridRef {
    pub size: usize,
    pub node: *mut c_void,
    pub x: u16,
    pub y: u16,
}

impl Default for GhosttyGridRef {
    fn default() -> Self {
        Self {
            size: std::mem::size_of::<Self>(),
            node: std::ptr::null_mut(),
            x: 0,
            y: 0,
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct GhosttySelection {
    pub size: usize,
    pub start: GhosttyGridRef,
    pub end: GhosttyGridRef,
    pub rectangle: bool,
}

impl Default for GhosttySelection {
    fn default() -> Self {
        Self {
            size: std::mem::size_of::<Self>(),
            start: GhosttyGridRef::default(),
            end: GhosttyGridRef::default(),
            rectangle: false,
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct GhosttyTerminalSelectWordOptions {
    pub size: usize,
    pub grid_ref: GhosttyGridRef,
    pub boundary_codepoints: *const u32,
    pub boundary_codepoints_len: usize,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct GhosttyTerminalSelectLineOptions {
    pub size: usize,
    pub grid_ref: GhosttyGridRef,
    pub whitespace: *const u32,
    pub whitespace_len: usize,
    pub semantic_prompt_boundary: bool,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct GhosttyTerminalSelectionFormatOptions {
    pub size: usize,
    pub emit: c_int,
    pub unwrap: bool,
    pub trim: bool,
    pub selection: *const GhosttySelection,
}

pub const GHOSTTY_FORMATTER_FORMAT_PLAIN: c_int = 0;

pub const GHOSTTY_TERMINAL_SCREEN_ALTERNATE: c_int = 1;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct GhosttySizeReportSize {
    pub rows: u16,
    pub columns: u16,
    pub cell_width: u32,
    pub cell_height: u32,
}

pub const GHOSTTY_TERMINAL_OPT_USERDATA: c_int = 0;

pub const GHOSTTY_TERMINAL_OPT_WRITE_PTY: c_int = 1;

pub const GHOSTTY_TERMINAL_OPT_BELL: c_int = 2;

pub const GHOSTTY_TERMINAL_OPT_TITLE_CHANGED: c_int = 5;

pub const GHOSTTY_TERMINAL_OPT_SIZE: c_int = 6;

pub const GHOSTTY_TERMINAL_OPT_COLOR_FOREGROUND: c_int = 11;

pub const GHOSTTY_TERMINAL_OPT_COLOR_BACKGROUND: c_int = 12;

pub const GHOSTTY_TERMINAL_OPT_COLOR_CURSOR: c_int = 13;

pub const GHOSTTY_TERMINAL_OPT_COLOR_PALETTE: c_int = 14;

pub const GHOSTTY_TERMINAL_OPT_SELECTION: c_int = 21;

pub const GHOSTTY_TERMINAL_OPT_DEFAULT_CURSOR_BLINK: c_int = 23;

pub const GHOSTTY_TERMINAL_OPT_SCROLLBACK_MAX_BYTES: c_int = 27;

pub const GHOSTTY_TERMINAL_OPT_SCROLLBACK_MAX_LINES: c_int = 28;

pub const GHOSTTY_TERMINAL_OPT_MODE_DEFAULT: c_int = 33;

pub const GHOSTTY_TERMINAL_OPT_MODE: c_int = 34;

pub const GHOSTTY_TERMINAL_DATA_CURSOR_X: c_int = 3;

pub const GHOSTTY_TERMINAL_DATA_CURSOR_Y: c_int = 4;

pub const GHOSTTY_TERMINAL_DATA_ACTIVE_SCREEN: c_int = 6;

pub const GHOSTTY_TERMINAL_DATA_CURSOR_VISIBLE: c_int = 7;

pub const GHOSTTY_TERMINAL_DATA_KITTY_KEYBOARD_FLAGS: c_int = 8;

pub const GHOSTTY_TERMINAL_DATA_TITLE: c_int = 12;

pub const GHOSTTY_TERMINAL_DATA_TOTAL_ROWS: c_int = 14;

pub const GHOSTTY_TERMINAL_DATA_SELECTION: c_int = 31;

pub const GHOSTTY_TERMINAL_DATA_MODE: c_int = 37;

#[repr(C)]
#[derive(Clone, Copy)]
pub struct GhosttyTerminalModeQuery {
    pub mode: GhosttyMode,
    pub value: bool,
}

pub const GHOSTTY_RENDER_STATE_CURSOR_VISUAL_STYLE_BAR: c_int = 0;

pub const GHOSTTY_RENDER_STATE_CURSOR_VISUAL_STYLE_UNDERLINE: c_int = 2;

pub const GHOSTTY_RENDER_STATE_DATA_CURSOR: c_int = 18;

pub const GHOSTTY_CELL_WIDE_NARROW: c_int = 0;

pub const GHOSTTY_CELL_WIDE_WIDE: c_int = 1;

pub const GHOSTTY_CELL_WIDE_SPACER_TAIL: c_int = 2;

pub const GHOSTTY_CELL_WIDE_SPACER_HEAD: c_int = 3;

pub const GHOSTTY_CELL_DATA_WIDE: c_int = 3;

pub const GHOSTTY_CELL_DATA_HAS_HYPERLINK: c_int = 7;

pub const GHOSTTY_ROW_DATA_WRAP: c_int = 1;

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct GhosttyRenderStateCursor {
    pub size: usize,
    pub viewport_has_value: bool,
    pub viewport_x: u16,
    pub viewport_y: u16,
    pub wide_tail: bool,
    pub visible: bool,
    pub blinking: bool,
    pub password_input: bool,
    pub visual_style: c_int,
}

impl Default for GhosttyRenderStateCursor {
    fn default() -> Self {
        Self {
            size: std::mem::size_of::<Self>(),
            viewport_has_value: false,
            viewport_x: 0,
            viewport_y: 0,
            wide_tail: false,
            visible: false,
            blinking: false,
            password_input: false,
            visual_style: GHOSTTY_RENDER_STATE_CURSOR_VISUAL_STYLE_BAR,
        }
    }
}

pub const GHOSTTY_KEY_ACTION_PRESS: c_int = 1;

pub const GHOSTTY_OPTION_AS_ALT_TRUE: c_int = 1;

pub const GHOSTTY_KEY_ENCODER_OPT_MACOS_OPTION_AS_ALT: c_int = 6;

#[repr(i32)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GhosttyKey {
    Backslash = 2,
    BracketLeft = 3,
    BracketRight = 4,
    A = 20,
    B = 21,
    C = 22,
    D = 23,
    E = 24,
    F = 25,
    G = 26,
    H = 27,
    I = 28,
    J = 29,
    K = 30,
    L = 31,
    M = 32,
    N = 33,
    O = 34,
    P = 35,
    Q = 36,
    R = 37,
    S = 38,
    T = 39,
    U = 40,
    V = 41,
    W = 42,
    X = 43,
    Y = 44,
    Z = 45,
    Backspace = 53,
    Enter = 58,
    Space = 63,
    Tab = 64,
    Delete = 68,
    End = 69,
    Home = 71,
    Insert = 72,
    PageDown = 73,
    PageUp = 74,
    ArrowDown = 75,
    ArrowLeft = 76,
    ArrowRight = 77,
    ArrowUp = 78,
    Escape = 120,
    F1 = 121,
    F2 = 122,
    F3 = 123,
    F4 = 124,
    F5 = 125,
    F6 = 126,
    F7 = 127,
    F8 = 128,
    F9 = 129,
    F10 = 130,
    F11 = 131,
    F12 = 132,
}

pub const GHOSTTY_TERMINAL_OPT_DEVICE_ATTRIBUTES: c_int = 8;
pub const GHOSTTY_TERMINAL_DATA_COLS: c_int = 1;
pub const GHOSTTY_TERMINAL_DATA_ROWS: c_int = 2;
pub const GHOSTTY_TERMINAL_DATA_COLOR_FOREGROUND: c_int = 18;
pub const GHOSTTY_TERMINAL_DATA_COLOR_FOREGROUND_DEFAULT: c_int = 22;
pub const GHOSTTY_TERMINAL_DATA_COLOR_PALETTE: c_int = 21;
pub const GHOSTTY_TERMINAL_DATA_COLOR_PALETTE_DEFAULT: c_int = 25;
pub const GHOSTTY_CELL_DATA_CONTENT_TAG: c_int = 2;
pub const GHOSTTY_CELL_DATA_COLOR_PALETTE: c_int = 10;
pub const GHOSTTY_CELL_DATA_COLOR_RGB: c_int = 11;
pub const GHOSTTY_CELL_CONTENT_BG_COLOR_PALETTE: c_int = 2;
pub const GHOSTTY_CELL_CONTENT_BG_COLOR_RGB: c_int = 3;

#[repr(C)]
pub struct GhosttyDeviceAttributes {
    pub primary: GhosttyDeviceAttributesPrimary,
    pub secondary: GhosttyDeviceAttributesSecondary,
    pub tertiary_unit_id: u32,
}

#[repr(C)]
pub struct GhosttyDeviceAttributesPrimary {
    pub conformance_level: u16,
    pub features: [u16; 64],
    pub num_features: usize,
}

#[repr(C)]
pub struct GhosttyDeviceAttributesSecondary {
    pub device_type: u16,
    pub firmware_version: u16,
    pub rom_cartridge: u16,
}

pub const GHOSTTY_TERMINAL_DATA_VT_GROUND: c_int = 38;
pub const GHOSTTY_TERMINAL_BOUNDARY_GROUND: u32 = 1;

#[repr(C)]
pub struct GhosttyTerminalWriteStop {
    pub size: usize,
    pub consumed: usize,
    reached: u32,
    kind: c_int,
    introducer: c_int,
    end: c_int,
    byte: u8,
}

impl Default for GhosttyTerminalWriteStop {
    fn default() -> Self {
        Self {
            size: std::mem::size_of::<Self>(),
            consumed: 0,
            reached: 0,
            kind: 0,
            introducer: 0,
            end: 0,
            byte: 0,
        }
    }
}

unsafe extern "C" {
    pub fn ghostty_terminal_point_from_grid_ref(
        terminal: GhosttyTerminal,
        grid_ref: *const GhosttyGridRef,
        tag: c_int,
        out: *mut GhosttyPointCoordinate,
    ) -> GhosttyResult;
    pub fn ghostty_free(allocator: *const GhosttyAllocator, ptr: *mut u8, len: usize);
    pub fn ghostty_color_palette_default(out: *mut GhosttyColorRgb);
    pub fn ghostty_terminal_new(
        allocator: *const GhosttyAllocator,
        terminal: *mut GhosttyTerminal,
        cols: u16,
        rows: u16,
    ) -> GhosttyResult;
    pub fn ghostty_terminal_free(terminal: GhosttyTerminal);
    pub fn ghostty_terminal_resize(
        terminal: GhosttyTerminal,
        cols: u16,
        rows: u16,
        cell_width_px: u32,
        cell_height_px: u32,
    ) -> GhosttyResult;
    pub fn ghostty_terminal_set(
        terminal: GhosttyTerminal,
        option: c_int,
        value: *const c_void,
    ) -> GhosttyResult;
    pub fn ghostty_terminal_get(
        terminal: GhosttyTerminal,
        data: c_int,
        out: *mut c_void,
    ) -> GhosttyResult;
    pub fn ghostty_terminal_vt_write(terminal: GhosttyTerminal, data: *const u8, len: usize);
    pub fn ghostty_terminal_vt_write_until(
        terminal: GhosttyTerminal,
        data: *const u8,
        len: usize,
        boundaries: u32,
        out: *mut GhosttyTerminalWriteStop,
    ) -> GhosttyResult;
    pub fn ghostty_terminal_grid_ref(
        terminal: GhosttyTerminal,
        point: GhosttyPoint,
        out_ref: *mut GhosttyGridRef,
    ) -> GhosttyResult;
    pub fn ghostty_terminal_select_word(
        terminal: GhosttyTerminal,
        options: *const GhosttyTerminalSelectWordOptions,
        out_selection: *mut GhosttySelection,
    ) -> GhosttyResult;
    pub fn ghostty_terminal_select_line(
        terminal: GhosttyTerminal,
        options: *const GhosttyTerminalSelectLineOptions,
        out_selection: *mut GhosttySelection,
    ) -> GhosttyResult;
    pub fn ghostty_terminal_select_all(
        terminal: GhosttyTerminal,
        out_selection: *mut GhosttySelection,
    ) -> GhosttyResult;
    pub fn ghostty_terminal_selection_format_alloc(
        terminal: GhosttyTerminal,
        allocator: *const GhosttyAllocator,
        options: GhosttyTerminalSelectionFormatOptions,
        out_ptr: *mut *mut u8,
        out_len: *mut usize,
    ) -> GhosttyResult;
    pub fn ghostty_render_state_new(
        allocator: *const GhosttyAllocator,
        state: *mut GhosttyRenderState,
    ) -> GhosttyResult;
    pub fn ghostty_render_state_free(state: GhosttyRenderState);
    pub fn ghostty_render_state_update(
        state: GhosttyRenderState,
        terminal: GhosttyTerminal,
    ) -> GhosttyResult;
    pub fn ghostty_render_state_get(
        state: GhosttyRenderState,
        data: c_int,
        out: *mut c_void,
    ) -> GhosttyResult;
    pub fn ghostty_cell_get(cell: GhosttyCell, data: c_int, out: *mut c_void) -> GhosttyResult;
    pub fn ghostty_row_get(row: GhosttyRow, data: c_int, out: *mut c_void) -> GhosttyResult;
    pub fn ghostty_grid_ref_hyperlink_uri(
        grid_ref: *const GhosttyGridRef,
        buf: *mut u8,
        buf_len: usize,
        out_len: *mut usize,
    ) -> GhosttyResult;
    pub fn ghostty_key_event_new(
        allocator: *const GhosttyAllocator,
        event: *mut GhosttyKeyEvent,
    ) -> GhosttyResult;
    pub fn ghostty_key_event_free(event: GhosttyKeyEvent);
    pub fn ghostty_key_event_set_action(event: GhosttyKeyEvent, action: c_int);
    pub fn ghostty_key_event_set_key(event: GhosttyKeyEvent, key: GhosttyKey);
    pub fn ghostty_key_event_set_mods(event: GhosttyKeyEvent, mods: GhosttyMods);
    pub fn ghostty_key_event_set_unshifted_codepoint(event: GhosttyKeyEvent, codepoint: u32);
    pub fn ghostty_key_encoder_new(
        allocator: *const GhosttyAllocator,
        encoder: *mut GhosttyKeyEncoder,
    ) -> GhosttyResult;
    pub fn ghostty_key_encoder_free(encoder: GhosttyKeyEncoder);
    pub fn ghostty_key_encoder_setopt(
        encoder: GhosttyKeyEncoder,
        option: c_int,
        value: *const c_void,
    );
    pub fn ghostty_key_encoder_setopt_from_terminal(
        encoder: GhosttyKeyEncoder,
        terminal: GhosttyTerminal,
    );
    pub fn ghostty_key_encoder_encode(
        encoder: GhosttyKeyEncoder,
        event: GhosttyKeyEvent,
        out_buf: *mut c_char,
        out_buf_size: usize,
        out_len: *mut usize,
    ) -> GhosttyResult;
    pub fn ghostty_paste_encode(
        data: *mut c_char,
        data_len: usize,
        bracketed: bool,
        buf: *mut c_char,
        buf_len: usize,
        out_written: *mut usize,
    ) -> GhosttyResult;
    pub fn ghostty_grid_ref_cell(
        grid_ref: *const GhosttyGridRef,
        out: *mut GhosttyCell,
    ) -> GhosttyResult;
    pub fn ghostty_grid_ref_row(
        grid_ref: *const GhosttyGridRef,
        out: *mut GhosttyRow,
    ) -> GhosttyResult;
    pub fn ghostty_grid_ref_style(
        grid_ref: *const GhosttyGridRef,
        out: *mut GhosttyStyle,
    ) -> GhosttyResult;
    pub fn ghostty_grid_ref_graphemes(
        grid_ref: *const GhosttyGridRef,
        out: *mut u32,
        capacity: usize,
        written: *mut usize,
    ) -> GhosttyResult;
}
