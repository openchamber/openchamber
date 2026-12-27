# Windows: Keep letters and chips of a tight line whole

Not upstream yet.

**Letters.** A line height below the font's own height (a 28 px title with
`leading-tight`, a Segoe UI label on a 1.0 line) leaves the tails of `g` and `p`
below the text's box. CSS shows them, and so does macOS. On Windows the text
was cut at the box. `text::overhang` now says how far the fonts of the first
and the last line reach out of it. The text's clip and the view's painted area
(`decor::outset`) both grow by it, so nothing stays behind when the text moves.
A view that clips (`overflow-hidden`, `truncate`) still cuts at its box, as
Edge does.

**Chips.** RichEdit puts all the spare room of a line above the text, and CSS
halves it. A file chip centered on that lower text ended about a point below
the input's last line and lost its bottom edge. A chip no taller than the font
now ends no lower than the font does. On a 14 px font with a 21 px line it is
less than a pixel from where CSS puts it.

## Tests

On Windows, in the crate: `descenders_below_a_tight_line_are_drawn` in
`render.rs` and `a_chip_ends_inside_its_line` in `text_input/decorations`. Both
fail without the change.
