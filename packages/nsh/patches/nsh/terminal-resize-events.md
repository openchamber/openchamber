# Deliver terminal emulator events after a resize

An emulator can reply to the program during a resize, for example when the
program has enabled in-band size reports (DEC mode 2048). Drain those events
with the same path as output writes, after releasing the emulator borrow and
notifying `onResize`.

Cell pixel size can also change while the grid stays the same. Deliver
effects from `set_cell_size` without waiting for a grid resize.

Export `replay_terminal_output` so external emulator crates can test the same
sized replay and event filtering used by `TerminalApi::reset_and_write`.
