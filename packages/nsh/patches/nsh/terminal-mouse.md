# base: Give a `Terminal`'s mouse to the program that asks for it

Programs such as `vim`, `htop` and `tmux` ask the terminal for the mouse. `Terminal` ignores them: clicks select text and the wheel scrolls past the program.

With `reportMouse` (read when the terminal is made, off by default):

- While the program asks, presses, drags, moves and the wheel go to it through `onData`, in the format it chose. Shift, Control or Command gives the mouse back to the user, so a link opens there too. A primary button's drag that leaves the terminal is followed until its release; another button comes up for the program as the mouse leaves.
- On the alternate screen of a program that does not ask, the wheel sends arrows, so `less` scrolls.
- `onMouseReportingChange` and the ref's `mouseReporting()` say whether the program asks. A context menu around the terminal is the app's to keep closed meanwhile.
- `onMiddleClick` reports a middle press that is not the program's, for pasting the selection on Linux.

The oldest format holds positions up to 223, past 95 as bytes that are not text. `onData` is text, so the terminal does not send those. Mode 1016 counts device pixels from 1.

The wheel sends one row a line; on GTK, which counts notches, three rows a notch.

Needs `mouse-down-event`.

## Tests

`cargo test --lib term::mouse` in `nsh-base`:

- `a_program_hears_the_events_it_asked_for`
- `events_are_written_in_the_format_the_program_asked_for`
- `the_modifier_keys_are_told_but_in_the_oldest_mode`
- `a_position_past_the_format_is_not_told`
- `the_wheel_counts_whole_rows_and_keeps_the_rest`

Not compiled or run yet. Who gets the press, the drag outside and the wheel need a run in an app with `vim` (`:set mouse=a`) and `less`.

## TypeScript declarations

- `mouseReporting`: Whether the program asks for the mouse.
- `reportMouse`: The program gets the mouse while it asks for it, and Shift, Control or Command gives it back to the user (default false; read when the terminal is made).
- `onMouseReportingChange`: The program asked for the mouse, or no longer does.
- `onMiddleClick`: The middle button was pressed, and not for the program, with Shift or without.
