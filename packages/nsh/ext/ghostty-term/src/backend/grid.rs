use std::{ffi::c_int, mem::size_of, ptr, rc::Rc};

use nsh_base::{
    TerminalCell, TerminalColor, TerminalEmulator, TerminalLine, TerminalPoint, TerminalRange,
    TerminalRun, TerminalSelect, TerminalStyle,
};

use crate::ffi::*;

use super::Ghostty;

const MAX_CLUSTER_CODEPOINTS: usize = 1024;
const MAX_LINK_BYTES: usize = 8192;

struct Palette {
    current: [GhosttyColorRgb; 256],
    default: [GhosttyColorRgb; 256],
    foreground: Option<GhosttyColorRgb>,
}

impl Palette {
    fn read(term: &Ghostty) -> Self {
        let mut colors = Self {
            current: [GhosttyColorRgb::default(); 256],
            default: [GhosttyColorRgb::default(); 256],
            foreground: None,
        };
        let mut current = GhosttyColorRgb::default();
        let mut default = GhosttyColorRgb::default();
        // SAFETY: each palette key writes 256 RGB entries and each foreground
        // key writes one RGB value.
        unsafe {
            term.get(GHOSTTY_TERMINAL_DATA_COLOR_PALETTE, &mut colors.current);
            term.get(
                GHOSTTY_TERMINAL_DATA_COLOR_PALETTE_DEFAULT,
                &mut colors.default,
            );
            if term.get(GHOSTTY_TERMINAL_DATA_COLOR_FOREGROUND, &mut current)
                && (!term.get(GHOSTTY_TERMINAL_DATA_COLOR_FOREGROUND_DEFAULT, &mut default)
                    || current != default)
            {
                colors.foreground = Some(current);
            }
        }
        colors
    }

    fn indexed(&self, index: u8) -> TerminalColor {
        let current = self.current[usize::from(index)];
        if current == self.default[usize::from(index)] {
            TerminalColor::Indexed(index)
        } else {
            rgb(current)
        }
    }

    fn color(&self, raw: GhosttyStyleColor) -> Option<TerminalColor> {
        // SAFETY: Ghostty initialized the union; tag determines the type.
        match raw.tag {
            GHOSTTY_STYLE_COLOR_PALETTE => Some(self.indexed(unsafe { raw.value.palette })),
            GHOSTTY_STYLE_COLOR_RGB => Some(rgb(unsafe { raw.value.rgb })),
            _ => None,
        }
    }
}

fn rgb(color: GhosttyColorRgb) -> TerminalColor {
    TerminalColor::Rgb(color.r, color.g, color.b)
}

fn read_buffer<'a, T: Copy + Default, const SMALL: usize>(
    small: &'a mut [T; SMALL],
    spill: &'a mut Vec<T>,
    max: usize,
    mut read: impl FnMut(*mut T, usize, &mut usize) -> GhosttyResult,
) -> Option<&'a [T]> {
    let mut len = 0;
    match read(small.as_mut_ptr(), small.len(), &mut len) {
        GHOSTTY_SUCCESS => small.get(..len),
        GHOSTTY_OUT_OF_SPACE if len > small.len() && len <= max => {
            spill.resize(len, T::default());
            let status = read(spill.as_mut_ptr(), spill.len(), &mut len);
            if status == GHOSTTY_SUCCESS {
                spill.get(..len)
            } else {
                None
            }
        }
        _ => None,
    }
}

fn cell_style(grid: &GhosttyGridRef, cell: GhosttyCell, palette: &Palette) -> TerminalStyle {
    let mut style = TerminalStyle::default();
    let mut raw = GhosttyStyle::default();
    let mut content: c_int = 0;
    // SAFETY: grid belongs to a live, unmodified row. Output types match grid_ref.h and cell.h.
    unsafe {
        if ghostty_grid_ref_style(grid, &mut raw) == GHOSTTY_SUCCESS {
            style.fg = palette
                .color(raw.fg_color)
                .or_else(|| palette.foreground.map(rgb));
            style.bg = palette.color(raw.bg_color);
            style.bold = raw.bold;
            style.italic = raw.italic;
            style.dim = raw.faint;
            style.inverse = raw.inverse;
            style.hidden = raw.invisible;
            style.strikethrough = raw.strikethrough;
            style.underline = raw.underline != GHOSTTY_SGR_UNDERLINE_NONE;
        }
        ghostty_cell_get(
            cell,
            GHOSTTY_CELL_DATA_CONTENT_TAG,
            ptr::from_mut(&mut content).cast(),
        );
        // Background-only cells store their color on the cell, without an SGR style.
        match content {
            GHOSTTY_CELL_CONTENT_BG_COLOR_PALETTE => {
                let mut index = 0u8;
                if ghostty_cell_get(
                    cell,
                    GHOSTTY_CELL_DATA_COLOR_PALETTE,
                    ptr::from_mut(&mut index).cast(),
                ) == GHOSTTY_SUCCESS
                {
                    style.bg = Some(palette.indexed(index));
                }
            }
            GHOSTTY_CELL_CONTENT_BG_COLOR_RGB => {
                let mut color = GhosttyColorRgb::default();
                if ghostty_cell_get(
                    cell,
                    GHOSTTY_CELL_DATA_COLOR_RGB,
                    ptr::from_mut(&mut color).cast(),
                ) == GHOSTTY_SUCCESS
                {
                    style.bg = Some(rgb(color));
                }
            }
            _ => {}
        }
    }
    style
}

fn push_cell(
    line: &mut TerminalLine,
    style: TerminalStyle,
    link: Option<&str>,
    codepoints: &[u32],
    cols: u8,
) {
    if line
        .runs
        .last()
        .is_none_or(|run| run.style != style || run.link.as_deref() != link)
    {
        let mut run = TerminalRun::default();
        run.style = style;
        run.link = link.map(Rc::from);
        line.runs.push(run);
    }
    let Some(run) = line.runs.last_mut() else {
        return;
    };
    let offset = run.text.len();
    if codepoints.is_empty() {
        run.text.push(' ');
    } else {
        run.text.extend(
            codepoints
                .iter()
                .map(|&cp| char::from_u32(cp).unwrap_or(char::REPLACEMENT_CHARACTER)),
        );
    }
    // Each cluster holds at most MAX_CLUSTER_CODEPOINTS four-byte scalars.
    let bytes = (run.text.len() - offset) as u16;
    run.cells
        .get_or_insert_with(Vec::new)
        .push(TerminalCell { bytes, cols });
}

impl Ghostty {
    fn grid_ref(&self, tag: c_int, col: u16, row: usize) -> Option<GhosttyGridRef> {
        if col >= self.screen_size().cols {
            return None;
        }
        let point = GhosttyPoint::new(tag, col, u32::try_from(row).ok()?);
        let mut grid = GhosttyGridRef::default();
        // SAFETY: the point tag and column are checked by the caller and above;
        // Ghostty checks the row against the requested coordinate space.
        let status = unsafe { ghostty_terminal_grid_ref(self.terminal(), point, &mut grid) };
        (status == GHOSTTY_SUCCESS && !grid.node.is_null()).then_some(grid)
    }

    pub(super) fn read_line(&self, index: usize) -> TerminalLine {
        let size = self.screen_size();
        let total = self.line_count();
        if index >= total {
            return TerminalLine::default();
        }
        let history = total.saturating_sub(usize::from(size.rows));
        let (tag, y) = if index < history {
            (GHOSTTY_POINT_TAG_SCREEN, index)
        } else {
            (GHOSTTY_POINT_TAG_ACTIVE, index - history)
        };
        let Some(mut grid) = self.grid_ref(tag, 0, y) else {
            return TerminalLine::default();
        };
        let mut line = TerminalLine::default();
        let mut row = 0u64;
        // SAFETY: grid belongs to this terminal, which is not mutated
        // throughout the read. WRAP writes a bool.
        unsafe {
            if ghostty_grid_ref_row(&grid, &mut row) == GHOSTTY_SUCCESS {
                ghostty_row_get(
                    row,
                    GHOSTTY_ROW_DATA_WRAP,
                    ptr::from_mut(&mut line.wrapped).cast(),
                );
            }
        }
        let mut blanks = 0;
        let mut cluster = [0u32; 32];
        let mut cluster_spill = Vec::new();
        let mut uri = [0u8; 256];
        let mut uri_spill = Vec::new();
        let mut palette = None;
        for column in 0..size.cols {
            // A page holds the full width of the row. Its width may be
            // larger than the visible column count, never smaller.
            grid.x = column;
            let mut cell = 0u64;
            let mut wide = GHOSTTY_CELL_WIDE_NARROW;
            let mut linked = false;
            // SAFETY: grid still refers to the same page and row and column is
            // within the terminal width. Getter output types match cell.h.
            unsafe {
                if ghostty_grid_ref_cell(&grid, &mut cell) != GHOSTTY_SUCCESS || cell == 0 {
                    blanks += 1;
                    continue;
                }
                ghostty_cell_get(
                    cell,
                    GHOSTTY_CELL_DATA_WIDE,
                    ptr::from_mut(&mut wide).cast(),
                );
                ghostty_cell_get(
                    cell,
                    GHOSTTY_CELL_DATA_HAS_HYPERLINK,
                    ptr::from_mut(&mut linked).cast(),
                );
            }
            if wide == GHOSTTY_CELL_WIDE_SPACER_TAIL {
                continue;
            }
            if wide == GHOSTTY_CELL_WIDE_SPACER_HEAD {
                blanks += 1;
                continue;
            }
            let colors = palette.get_or_insert_with(|| Palette::read(self));
            let style = cell_style(&grid, cell, colors);
            // SAFETY: read_buffer passes a live writable slice and checks the
            // reported length before exposing its initialized data.
            let codepoints = read_buffer(
                &mut cluster,
                &mut cluster_spill,
                MAX_CLUSTER_CODEPOINTS,
                |buf, cap, len| unsafe { ghostty_grid_ref_graphemes(&grid, buf, cap, len) },
            )
            .unwrap_or(&[0xfffd]);
            let link = if linked {
                read_buffer(
                    &mut uri,
                    &mut uri_spill,
                    MAX_LINK_BYTES,
                    |buf, cap, len| unsafe { ghostty_grid_ref_hyperlink_uri(&grid, buf, cap, len) },
                )
                .filter(|bytes| !bytes.is_empty())
                .and_then(|bytes| std::str::from_utf8(bytes).ok())
            } else {
                None
            };
            let cols = if wide == GHOSTTY_CELL_WIDE_WIDE { 2 } else { 1 };
            if cols == 1
                && style == TerminalStyle::default()
                && link.is_none()
                && (codepoints.is_empty() || codepoints == [u32::from(' ')])
            {
                blanks += 1;
                continue;
            }
            for _ in 0..std::mem::take(&mut blanks) {
                push_cell(&mut line, TerminalStyle::default(), None, &[], 1);
            }
            push_cell(&mut line, style, link, codepoints, cols);
        }
        if line.wrapped {
            for _ in 0..blanks {
                push_cell(&mut line, TerminalStyle::default(), None, &[], 1);
            }
        }
        line
    }

    fn selection_grid(&self, point: TerminalPoint) -> Option<GhosttyGridRef> {
        self.grid_ref(GHOSTTY_POINT_TAG_SCREEN, point.col, point.line)
    }

    pub(super) fn set_selection(&mut self, what: TerminalSelect) {
        let mut selection = GhosttySelection::default();
        let selected = match what {
            TerminalSelect::Clear => false,
            TerminalSelect::All => {
                // SAFETY: the slot has its ABI size set and the terminal is live.
                (unsafe { ghostty_terminal_select_all(self.terminal(), &mut selection) })
                    == GHOSTTY_SUCCESS
            }
            TerminalSelect::Range(range) => {
                if let (Some(start), Some(end)) = (
                    self.selection_grid(range.start),
                    self.selection_grid(range.end),
                ) {
                    selection.start = start;
                    selection.end = end;
                    true
                } else {
                    false
                }
            }
            TerminalSelect::Word(point) => self.selection_grid(point).is_some_and(|grid_ref| {
                let options = GhosttyTerminalSelectWordOptions {
                    size: size_of::<GhosttyTerminalSelectWordOptions>(),
                    grid_ref,
                    boundary_codepoints: ptr::null(),
                    boundary_codepoints_len: 0,
                };
                // SAFETY: grid_ref still belongs to this terminal. Null and 0 select the defaults.
                (unsafe { ghostty_terminal_select_word(self.terminal(), &options, &mut selection) })
                    == GHOSTTY_SUCCESS
            }),
            TerminalSelect::Line(point) => self.selection_grid(point).is_some_and(|grid_ref| {
                let options = GhosttyTerminalSelectLineOptions {
                    size: size_of::<GhosttyTerminalSelectLineOptions>(),
                    grid_ref,
                    whitespace: ptr::null(),
                    whitespace_len: 0,
                    semantic_prompt_boundary: false,
                };
                // SAFETY: grid_ref still belongs to this terminal. Null and 0 select the defaults.
                (unsafe { ghostty_terminal_select_line(self.terminal(), &options, &mut selection) })
                    == GHOSTTY_SUCCESS
            }),
        };
        // SAFETY: the selection's refs are from this unmodified terminal.
        // This option copies into tracked state; null clears it.
        unsafe {
            if !selected
                || selection.start.node.is_null()
                || selection.end.node.is_null()
                || !self.set(GHOSTTY_TERMINAL_OPT_SELECTION, &selection)
            {
                self.set_raw(GHOSTTY_TERMINAL_OPT_SELECTION, ptr::null());
            }
        }
    }

    pub(super) fn selection_range(&self) -> Option<TerminalRange> {
        let mut selection = GhosttySelection::default();
        // SAFETY: this query writes a GhosttySelection.
        if !unsafe { self.get(GHOSTTY_TERMINAL_DATA_SELECTION, &mut selection) } {
            return None;
        }
        let point = |grid: &GhosttyGridRef| {
            if grid.node.is_null() {
                return None;
            }
            let mut point = GhosttyPointCoordinate::default();
            // SAFETY: grid comes from the live selection of the same terminal;
            // there has been no intervening mutation.
            let status = unsafe {
                ghostty_terminal_point_from_grid_ref(
                    self.terminal(),
                    grid,
                    GHOSTTY_POINT_TAG_SCREEN,
                    &mut point,
                )
            };
            (status == GHOSTTY_SUCCESS).then_some(TerminalPoint::new(point.y as usize, point.x))
        };
        Some(TerminalRange::new(
            point(&selection.start)?,
            point(&selection.end)?,
        ))
    }

    pub(super) fn copy_selection(&self) -> String {
        let options = GhosttyTerminalSelectionFormatOptions {
            size: size_of::<GhosttyTerminalSelectionFormatOptions>(),
            emit: GHOSTTY_FORMATTER_FORMAT_PLAIN,
            unwrap: true,
            trim: true,
            selection: ptr::null(),
        };
        let mut bytes = ptr::null_mut();
        let mut len = 0;
        // SAFETY: null selection uses the terminal's current selection. The
        // library's default allocator owns the result until ghostty_free.
        let status = unsafe {
            ghostty_terminal_selection_format_alloc(
                self.terminal(),
                ptr::null(),
                options,
                &mut bytes,
                &mut len,
            )
        };
        if status != GHOSTTY_SUCCESS || bytes.is_null() || len > isize::MAX as usize {
            return String::new();
        }
        // SAFETY: bytes/len are the successful allocation from the C API.
        // The guard frees it even if constructing the Rust text unwinds.
        let output = SelectionText { bytes, len };
        String::from_utf8_lossy(output.as_bytes()).into_owned()
    }
}

struct SelectionText {
    bytes: *mut u8,
    len: usize,
}

impl SelectionText {
    fn as_bytes(&self) -> &[u8] {
        // SAFETY: construction checks the successful allocation and its length.
        unsafe { std::slice::from_raw_parts(self.bytes, self.len) }
    }
}

impl Drop for SelectionText {
    fn drop(&mut self) {
        // SAFETY: this is the original pointer and length from the default allocator.
        unsafe { ghostty_free(ptr::null(), self.bytes, self.len) };
    }
}
