use nsh_base::{TerminalPoint, VtEmulator, replay_terminal_output};

use super::*;

fn terminal(cols: u16, rows: u16, scrollback: usize) -> Ghostty {
    Ghostty::new(TerminalSize::new(cols, rows), scrollback).expect("initialize linked Ghostty")
}

#[test]
fn combining_marks_and_emoji_clusters_keep_their_cell_widths() {
    let mut emu = terminal(12, 3, 1000);
    // Long enough to exercise a cluster larger than the inline buffer.
    let accent = format!("e{}", "\u{0301}".repeat(64));
    let family = "👨‍👩‍👧‍👦";
    let text = format!("{accent}{family}x");
    let bytes = text.as_bytes();
    emu.feed(&bytes[..2]);
    emu.feed(&bytes[2..]);
    let line = emu.line(0);
    assert_eq!(line.text(), text);
    assert_eq!(
        line.runs[0].cells.as_deref(),
        Some(
            [
                nsh_base::TerminalCell {
                    bytes: accent.len() as u16,
                    cols: 1
                },
                nsh_base::TerminalCell {
                    bytes: family.len() as u16,
                    cols: 2
                },
                nsh_base::TerminalCell { bytes: 1, cols: 1 },
            ]
            .as_slice()
        ),
    );
    assert_eq!(emu.cursor().unwrap().col, 4);
}

#[test]
fn resizing_reflows_the_primary_screen_in_both_directions() {
    let mut emu = terminal(12, 4, 1000);
    emu.feed(b"abcdefghij");
    emu.resize(TerminalSize::new(5, 4));
    assert_eq!(emu.line(0).text(), "abcde");
    assert!(emu.line(0).wrapped);
    assert_eq!(emu.line(1).text(), "fghij");
    emu.resize(TerminalSize::new(12, 4));
    assert_eq!(emu.line(0).text(), "abcdefghij");
    assert!(!emu.line(0).wrapped);
    assert!(emu.line(1).runs.is_empty());
}

#[test]
fn replay_applies_right_edge_commands_at_the_recorded_size() {
    let shown = TerminalSize::new(10, 3);
    let drawn = TerminalSize::new(5, 3);
    let mut emu = terminal(shown.cols, shown.rows, 1000);
    emu.feed(b"old");
    replay_terminal_output(&mut emu, b"\x1b[1;99HX", Some(drawn), shown);
    assert_eq!(emu.line(0).text(), "    X");
    assert_eq!(emu.cursor().unwrap().col, 5);
    assert_eq!(emu.screen_size(), shown);
}

#[test]
fn replay_starts_clean_after_an_incomplete_escape_or_utf8_sequence() {
    let shown = TerminalSize::new(10, 3);
    let mut emu = terminal(shown.cols, shown.rows, 1000);
    for partial in [&b"\x1b]0;old title"[..], &b"\xf0\x9f"[..]] {
        emu.feed(partial);
        assert_eq!(
            replay_terminal_output(&mut emu, b"fresh", None, shown),
            None
        );
        assert_eq!(emu.line(0).text(), "fresh");
    }
}

#[test]
fn only_soft_wrapped_lines_continue() {
    let mut emu = terminal(5, 4, 1000);
    emu.feed(b"12345");
    assert!(!emu.line(0).wrapped, "last column is only pending wrap");
    emu.feed(b"6\r\nhard\r\n");
    assert!(emu.line(0).wrapped);
    assert!(!emu.line(1).wrapped);
    assert!(!emu.line(2).wrapped);
}

#[test]
fn scrollback_is_pruned_in_pages_and_zero_disables_it() {
    let mut emu = terminal(80, 4, 80);
    let mut no_history = terminal(80, 4, 0);
    let output: String = (0..8000).map(|index| format!("{index:04}\r\n")).collect();
    for terminal in [&mut emu, &mut no_history] {
        terminal.feed(output.as_bytes());
        let total = terminal.line_count();
        assert_eq!(terminal.line(total - 2).text(), "7999");
        assert_eq!(terminal.line(total - 1).text(), "");
    }
    assert!(emu.line_count() > 4);
    assert!(
        emu.line_count() < 1000,
        "prunes full pages past the line limit"
    );
    assert_ne!(emu.line(0).text(), "0000");
    assert_eq!(no_history.line_count(), 4);
}

#[test]
fn osc8_links_follow_their_cells_across_a_wrap() {
    let mut emu = terminal(5, 3, 1000);
    emu.feed(b"A\x1b]8;;https://example.com\x1b\\bcdef\x1b]8;;\x1b\\Z");
    let first = emu.line(0);
    let second = emu.line(1);
    assert_eq!(first.text(), "Abcde");
    assert_eq!(second.text(), "fZ");
    assert!(first.wrapped);
    assert!(first.runs[0].link.is_none());
    assert_eq!(first.runs[1].link.as_deref(), Some("https://example.com"));
    assert_eq!(second.runs[0].link, first.runs[1].link);
    assert!(second.runs[1].link.is_none());
}

#[test]
fn mouse_modes_and_formats_follow_the_program() {
    use TerminalMouseFormat::{Sgr, SgrPixels, Urxvt, Utf8};
    use TerminalMouseTracking::*;
    let mut emu = terminal(12, 3, 1000);
    for (set, reset, tracking, format) in [
        (
            &b"\x1b[?9h"[..],
            &b"\x1b[?9l"[..],
            X10,
            TerminalMouseFormat::X10,
        ),
        (b"\x1b[?1000;1005h", b"\x1b[?1000;1005l", Normal, Utf8),
        (b"\x1b[?1002;1006h", b"\x1b[?1002;1006l", Button, Sgr),
        (b"\x1b[?1003;1015h", b"\x1b[?1003;1015l", Any, Urxvt),
        (b"\x1b[?1003;1016h", b"\x1b[?1003;1016l", Any, SgrPixels),
    ] {
        emu.feed(set);
        assert_eq!(emu.modes().mouse, tracking);
        assert_eq!(emu.modes().mouse_format, format);
        emu.feed(reset);
        assert_eq!(emu.modes().mouse, Off);
        assert_eq!(emu.modes().mouse_format, TerminalMouseFormat::X10);
    }
    emu.feed(b"\x1b[?1049h");
    assert!(emu.modes().alternate_screen);
    emu.feed(b"\x1b[?1049l");
    assert!(!emu.modes().alternate_screen);
}

#[test]
fn replay_leaks_no_device_replies_bells_or_resize_reports() {
    let shown = TerminalSize::new(10, 3);
    let mut emu = terminal(shown.cols, shown.rows, 1000);
    emu.set_cell_size(8.0, 16.0);
    let title = replay_terminal_output(
        &mut emu,
        b"\x1b]0;first\x07history\x1b[?2048h\x1b[5n\x07\x1b]0;last\x07",
        Some(TerminalSize::new(12, 3)),
        shown,
    );
    assert_eq!(title.as_deref(), Some("last"));
    assert_eq!(emu.line(0).text(), "history");
    assert!(emu.take_events().is_empty());

    emu.feed(b"\x1b[5n\x1b[c");
    assert_eq!(
        emu.take_events(),
        [
            TerminalEmulatorEvent::Reply(b"\x1b[0n".to_vec()),
            TerminalEmulatorEvent::Reply(b"\x1b[?62;22c".to_vec()),
        ]
    );
    emu.resize(TerminalSize::new(20, 5));
    assert_eq!(
        emu.take_events(),
        [TerminalEmulatorEvent::Reply(
            b"\x1b[48;5;20;80;160t".to_vec()
        ),]
    );
    emu.set_cell_size(9.0, 17.0);
    assert_eq!(emu.screen_size(), TerminalSize::new(20, 5));
    assert_eq!(
        emu.take_events(),
        [TerminalEmulatorEvent::Reply(
            b"\x1b[48;5;20;85;180t".to_vec()
        )]
    );
}

#[test]
fn dropped_lines_counts_an_entire_burst_beyond_scrollback() {
    let size = TerminalSize::new(80, 24);
    let mut ghostty = terminal(size.cols, size.rows, 1000);
    let mut vt = VtEmulator::new(size, 1000);
    let burst: String = (0..20_000).map(|line| format!("{line}\r\n")).collect();
    ghostty.feed(burst.as_bytes());
    vt.feed(burst.as_bytes());
    assert!(vt.dropped_lines() > 0);
    // Ghostty retains complete pages; VtEmulator retains exactly 1000 lines.
    // Their lost plus retained rows must still account for the same stream.
    assert_eq!(
        ghostty.dropped_lines() + ghostty.line_count() as u64,
        vt.dropped_lines() + vt.line_count() as u64,
    );
    assert_eq!(ghostty.line(0).text(), ghostty.dropped_lines().to_string());
}

#[test]
fn dropped_lines_counts_every_scroll_with_zero_scrollback() {
    let size = TerminalSize::new(80, 24);
    let mut ghostty = terminal(size.cols, size.rows, 0);
    let mut vt = VtEmulator::new(size, 0);
    let burst: String = (0..2_000).map(|line| format!("{line}\r\n")).collect();
    ghostty.feed(burst.as_bytes());
    vt.feed(burst.as_bytes());
    assert!(vt.dropped_lines() > 0);
    assert_eq!(ghostty.line_count(), vt.line_count());
    assert_eq!(ghostty.dropped_lines(), vt.dropped_lines());
    assert_eq!(ghostty.line(0).text(), vt.line(0).text());
}

#[test]
fn dropped_lines_tracks_eviction_without_counting_region_scrolls() {
    let mut emu = terminal(80, 4, 1000);
    for index in 0..2_000 {
        emu.feed(format!("{index}\r\n").as_bytes());
    }
    let before = emu.dropped_lines();
    let top = emu.line(0).text().parse::<u64>().unwrap();
    assert!(before > 0);
    assert_eq!(before, top);
    emu.feed(b"\x1b[2;4r\x1b[4;1Hregion\r\nscroll\x1b[r");
    assert_eq!(emu.dropped_lines(), before);
    assert_eq!(emu.line(0).text(), top.to_string());
    emu.feed(b"\x1b[?1049h\x1b[?1049l");
    assert_eq!(emu.dropped_lines(), before);
}

#[test]
fn word_and_line_selection_use_cell_positions_and_copy_unwrapped_text() {
    let mut emu = terminal(6, 3, 1000);
    emu.feed(b"one two three");
    let word = emu
        .select(TerminalSelect::Word(TerminalPoint::new(0, 5)))
        .unwrap();
    assert_eq!(word.start, TerminalPoint::new(0, 4));
    assert_eq!(word.end, TerminalPoint::new(1, 0));
    assert_eq!(emu.selection_text(), "two");
    emu.select(TerminalSelect::Line(TerminalPoint::new(1, 0)));
    assert_eq!(emu.selection_text(), "one two three");
    emu.select(TerminalSelect::Clear);
    assert!(emu.selection().is_none());
    assert_eq!(emu.selection_text(), "");
}

#[test]
fn column_mode_changes_bound_row_reads_to_the_actual_grid() {
    let mut emu = terminal(200, 3, 1000);
    emu.feed(b"\x1b[?40h\x1b[?3l\x1b[1;80HX");
    assert_eq!(emu.screen_size().cols, 80);
    assert_eq!(emu.line(0).text(), format!("{:>80}", "X"));
    assert!(
        emu.select(TerminalSelect::Word(TerminalPoint::new(0, 80)))
            .is_none()
    );
}

#[test]
fn a_new_terminal_does_not_inherit_rows_or_callback_events() {
    {
        let mut emu = terminal(12, 3, 1000);
        emu.feed(b"old\r\n".repeat(200).as_slice());
        emu.feed(b"\x1b[5n\x07");
    }
    let mut emu = terminal(12, 3, 1000);
    assert_eq!(emu.line_count(), 3);
    assert!(emu.take_events().is_empty());
    emu.feed(b"fresh");
    assert_eq!(emu.line(0).text(), "fresh");
}
