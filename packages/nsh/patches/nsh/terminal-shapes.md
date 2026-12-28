# terminal-shapes

`Terminal` draws box drawing (U+2500 to U+257F), block elements (U+2580 to U+259F) and the four Powerline arrows (U+E0B0 to U+E0B3) as shapes that fill their cells. As font text they were as tall as the font's ascent and descent, so in a taller row a frame fell apart into pieces, and a fallback font's block was not a cell wide.

`term/glyphs.rs` has the shapes, the same as in the React terminal (`packages/ui/src/lib/ghostty/boxDrawing.ts`): edges on whole points that neighboring cells share, a light line an eighth of a cell thick. A row with such characters gets one canvas, other rows get none. The canvas starts at the row's left edge, so that at 125 % or 150 % layout rounds every row alike and a frame's sides meet. The characters stay in the row's text in a transparent color, so the columns of the text beside them, a copy and assistive technologies are as before. The block cursor draws the shape under it too. In the terminal backend (`is_terminal()`) nothing changes: there a cell holds the character itself.

It also draws faint text (SGR 2) faint. A run is a span of its segment's text, and the engine does not draw a span's opacity, so the 0.6 it had was lost and the text came at full strength. Faint and hidden are now in the run's color. A faint color keeps 155 / 255 of itself, as in Ghostty.

A row is a whole number of pixels high. At 150 % a row of 19 points is 28.5 pixels, the list laid each out at 29, and the grid was fitted to 28.5: a full screen was taller than the terminal and its first row was cut.

## Tests

`loop engine-test nsh-base --test base term` and `loop engine-test nsh-base --lib term::`: `a_frames_rows_are_filled_from_edge_to_edge`, `faint_and_hidden_are_in_the_color`, `what_is_drawn_as_a_shape_keeps_its_text_unseen_and_moves_nothing_after_it`, `the_grid_is_of_the_rows_that_fit_at_a_scale_that_splits_one` and those of `term/glyphs.rs`. In the app: `tools/nsh-lab/loop/scenarios/terminal-look.mjs`.
