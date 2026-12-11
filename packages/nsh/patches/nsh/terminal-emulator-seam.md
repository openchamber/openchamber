# base: Let a terminal's emulator keep clusters, links, the selection and its own keys

`TerminalEmulator` exposes lines, the cursor and two input modes. An app that gives its terminals another emulator (libghostty, `alacritty_terminal`) loses what that emulator knows beyond those: which cells an emoji sequence takes, where a line wrapped, links, the selection, the mouse and keyboard protocols. And only Rust apps can give one, since the factory is found with `provide_context`, which a TSX app cannot call.

This widens the trait. Every addition has a default, so existing emulators compile and behave as before.

- A `TerminalLine` says whether it `wrapped`; a `TerminalRun` may carry its `cells` (a cluster and its columns) and its `link` (OSC 8). The layout places clusters by the columns the emulator gave them instead of adding up `unicode-width`.
- `TerminalModes` has the mouse modes and the alternate screen.
- The trait has `reset`, `dropped_lines`, `set_cell_size`, `set_colors`, `select`, `selection`, `selection_text`, `encode_paste`, `encode_mouse` and `encode_key`. The terminal uses them in later changes; this one calls `encode_paste` and `set_cell_size`.
- `set_default_terminal_emulator` sets the emulator of every terminal with no factory above it.

`VtEmulator` gains the wrap flag, OSC 8 links, the mouse modes, the alternate screen mode and the count of dropped lines. It also stops taking `CSI > 1 u` and `CSI ? u` (Kitty's keyboard protocol) for "restore the cursor", which moved the cursor of programs that ask for the protocol.

Limits: links are kept until a reset, 4 MiB of them at most; a resize to another width forgets where lines wrapped, since `VtEmulator` does not reflow.

## Tests

`cargo test --lib term::` in `nsh-base`:

- `emulator::tests::the_default_emulator_is_made_without_a_factory`
- `emulator::tests::a_range_starts_at_its_first_cell`
- `vt::tests::a_wrapped_line_says_so`
- `vt::tests::osc_8_links_the_cells_it_covers`
- `vt::tests::an_osc_8_too_long_to_read_ends_the_link_before`
- `vt::tests::links_have_a_limit`
- `vt::tests::mouse_modes_set_and_reset`
- `vt::tests::the_alternate_screen_is_a_mode`
- `vt::tests::lines_dropped_off_the_start_are_counted`
- `vt::tests::others_sequences_ending_in_s_and_u_leave_the_cursor`
- `vt::tests::a_cell_stays_small`
- `tests::given_cells_place_a_cluster_by_its_columns`

Not compiled or run yet.
