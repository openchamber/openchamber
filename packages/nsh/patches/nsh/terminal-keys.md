# base: Let a `Terminal`'s emulator encode its keys, and bind the missing ones

An emulator with a keyboard protocol of its own (Kitty's) tells programs it has it, but the keys are sent from a fixed table, so those programs wait for sequences that never come. The terminal now asks the emulator first (`TerminalEmulator::encode_key`) and uses the table when it answers nothing.

Keys that were not bound now are: Shift+Enter, Ctrl+Enter, Alt+Enter, Shift+Backspace, Ctrl+Backspace, Insert, Ctrl+[, Ctrl+\ and Ctrl+]. Shift+Enter and Ctrl+Enter send what Enter does unless the emulator says otherwise.

## Tests

`cargo test --lib term::keys` in `nsh-base`:

- `an_emulators_key_encoding_wins`
- `without_one_keys_are_sent_as_xterm_does`
- `a_binding_names_its_key_and_modifiers`
- `every_binding_can_be_bound_once`, since a keystroke that cannot be bound ends the terminal

Not compiled or run yet.
