# terminal-reflow

`VtEmulator` wraps its lines again when its width changes. It is the terminal of web builds and of native builds without the Ghostty library. Native builds with that library do not use this code.

It used to cut every row at the new width and leave the rest of the line out, so a terminal moved from the right panel to the bottom lost the ends of its long lines for good. The shell then drew its prompt for the new width over rows that still stood at the old one, and a typed command vanished.

A resize now does what Ghostty's `PageList.resize` does, at the revision React's terminal is built from (`packages/ui/src/lib/ghostty/vendor/VERSION`), because the shell reckons with where its cursor ends up:

- Lines of the primary screen and its scrollback wrap at the new width. The cursor, the saved cursor and the selection stay on their text.
- Fewer rows first take the empty ones at the end. More rows take lines from the scrollback only when the cursor is on the last row.
- The alternate screen is cut, since its program draws it again. The primary screen under it wraps.
- A printed space is part of its line, an erased cell is not.
- A row stays joined to the next when the program ends it with a line feed or prints over it, as when a shell draws a long command again. Erasing to its end parts them. Erasing the whole row (`CSI 2 K`) does not, so a line that is redrawn that way is copied as one.
- `CSI S` from the top of the screen moves lines into the scrollback instead of dropping them. Rows moved by `CSI S` and `CSI T` in a scroll region part from those that stay.
- `CSI A`, `B`, `E` and `F` stop at the edge of the scroll region.

The scrollback limit counts lines, not the rows they wrap into, so a narrower terminal keeps its history. On average a line may take 512 cells, or the terminal's width if that is more, which bounds a program that prints without a line end. React's limit is one of memory: it kept about 370 to 500 lines at 150 columns where this keeps 1,000. At the limit, a narrower screen can still push out as many of the oldest lines as it moves into the scrollback.

As React's Ghostty does, though text is lost or joined (each input was played in both):

- With autowrap off (`CSI ? 7 l`) a resize cuts every row, the scrollback included.
- A selection that ends in the blanks after a line can lose part of that line when the terminal narrows.
- When the last row of a wrapped line is emptied, the line goes on into the row after it.

Deliberate differences and limits:

- Rows of an alternate screen that were cut are copied as separate lines. Ghostty joins them.
- Prompts that a shell marks with OSC 133 and `redraw=1` are not emptied before it draws them again. React's build empties them only when the shell asks so.
- Ghostty can show the background of a removed row again after a resize. This does not.
- When a wrapped row leaves the bottom of a scroll region that starts below the first row, Ghostty joins the new empty row to the one under the region. This does not.

## Tests

`loop engine-test nsh-base --lib term::vt`. Beyond those, 8,000 random sessions of text, cursor moves, erasing, scrolling, scroll regions, both screens and resizes were played in React's `ghostty-vt.wasm` and here, about 51,000 states compared by lines, wraps and cursor. 25 sessions differed: by the empty row above, or after a saved cursor was restored on another width.
