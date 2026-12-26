# base: `Terminal` ref: `paste` and `resetAndWrite`

An app with its own Paste button can only send the clipboard's text to the program itself, without the markers a shell asked for (bracketed paste), so a pasted line break runs a command.

An app that reconnects to a session replays its history with `reset` and `write`. The terminal answers the questions in that history again, and the answers land at the live prompt as if typed. Lines also wrap at the terminal's size instead of the one they were written at.

- `paste(text)` pastes as the user's own paste does.
- `resetAndWrite(data, size?)` starts over from `data`. Nothing in it is answered, its bells do not ring, and of its titles only the last is reported. With `size` it is written at that size and then fitted to the terminal's, without an `onResize`.

Afterwards the emulator wraps the lines at the shown width: `VtEmulator` does since [terminal-reflow](terminal-reflow.md).

## Tests

`cargo test --lib term::tests` in `nsh-base`:

- `a_replay_runs_at_its_size_and_returns`
- `a_replay_answers_nothing_and_what_comes_after_it_is_answered`
- `a_grid_from_afar_has_a_limit`
- `a_paste_is_bracketed_when_the_program_asked`

Not compiled or run yet.

## TypeScript declarations

- `TerminalGrid`: A size in cells.
- `paste`: Pastes `text` as the user's own paste does: between bracketed paste's markers when the program asked for them.
- `resetAndWrite`: Starts over from `data`, a session's history, without answering the questions in it again. `size` is the one it was written at.
