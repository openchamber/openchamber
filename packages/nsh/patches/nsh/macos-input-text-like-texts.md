# macOS: Draw input text as texts are drawn

A text input's text is drawn by AppKit (`NSTextView`, `NSTextFieldCell`), not by NSH's text renderer. AppKit drew it with the context's font smoothing, whatever the input's `fontSmoothing`, and at Core Graphics' quantized glyph positions. Typed text and placeholders looked bolder than the same text in a `Text` next to them, and bolder than Chromium's `<textarea>`.

The patch wraps AppKit's text drawing in the graphics state the text renderer uses (`macos-text-unquantized-glyphs`). An `antialiased` input draws without the stem-darkening smoothing, and every input draws each glyph at its exact fractional position. This covers the multiline text view, the field editor of a single-line field, an idle field's cell with its text or placeholder, and the multiline placeholder label. Only how glyphs are rasterized changes: layout, caret, selection, marked text and scrolling stay AppKit's.

The override on the multiline text view turned its decorations off. `macos-input-decorations-textkit2` replaces it with a text fragment that draws the same way.

The input's `fontSmoothing` is the inherited text style the core already gives it (`InputConfig::style`), so an `antialiased` class on a view around the input reaches it as it reaches a `Text`.

Measured on Mac2 (macOS 27) against Electron 45.2.1 (Chromium 156) offscreen, with a `<textarea>` styled with the React app's CSS (`-webkit-font-smoothing: antialiased`). The NSH side is an `NSTextView` configured as the multiline input configures its own, drawn through the patch's `draw_like_texts` in `drawRect:`. The cases are 28 SF Pro strings (12–14 pt, weights 400/500/600) and 4 Menlo strings (12/13 pt), in light and dark theme colours:

| | ink vs Chromium | mean difference per channel (1x / 2x) | largest pixel difference (1x / 2x) |
|---|---|---|---|
| AppKit as is | 1.11–1.40x | 8.14 / 9.25 | 156 / 200 |
| with this patch | 0.993–1.006x | 1.92 / 1.26 | 30 / 32 |

`an_input_draws_its_glyphs_as_texts_draw` draws an attributed string off the pixel grid at scale 2 through `draw_like_texts`, into a context that smooths and quantizes. It requires the same pixels as a context that does neither (antialiased), or the same as an unquantized one that keeps smoothing (not antialiased). Drawn without the wrapper, the pixels differ. With the wrapper's state changes removed, the test fails. `cargo test --lib` passed (329 tests) against the fully patched tree.
