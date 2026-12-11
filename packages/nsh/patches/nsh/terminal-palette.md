# base: Give `Terminal` a palette and a live cursor

A terminal's 16 ANSI colors are fixed, so an app with themes cannot color it. Its cursor is always a steady block, whatever the program asks for, and looks the same with and without the keyboard focus.

- `palette` sets the default text color, the background, the cursor, the selection and the 16 colors. The background is what programs are told (OSC 11) and what inverse text uses; the view's own background stays the app's `class` or `style`.
- `liveCursor` gives the cursor the shape the program asks for, blinks it while the terminal has the focus and draws it hollow while it has not. It stays steady when the program asks for that or the user asks for less motion.
- The shape a program asks for (DECSCUSR: block, underline, bar) is drawn. This needs no prop.
- With a palette the character under a block cursor is drawn again over it in the background color, so an opaque cursor does not hide it.

Without the props only the cursor's shape changes, and only for programs that ask for one.

## Tests

`cargo test --lib term::` in `nsh-base`:

- `tests::the_palette_colors_the_sixteen`
- `tests::the_emulator_is_told_the_palette`
- `tests::the_cell_under_the_cursor`
- `vt::tests::the_cursor_is_the_one_the_program_asked_for`
- `vt::tests::answers_what_colors_it_draws_with`

Not compiled or run yet. The blink and the hollow cursor have no test: look at them in an app.

## TypeScript declarations

- `TerminalPalette`: The colors of a `Terminal` (its `palette`), as CSS colors.
- `foreground`: The default text color.
- `background`: The default background, as the program is told and where colors are swapped.
- `ansi`: The 16 ANSI colors: black, red, green, yellow, blue, magenta, cyan and white, then their bright ones. Any left out stay NSH's.
- `palette`: The colors it draws with. The view's background stays its `class` and `style`.
- `liveCursor`: Blink the cursor while the terminal has the focus and draw it hollow while it has not (default false).
