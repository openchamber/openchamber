# macOS: Draw text glyphs at their unquantized positions

Core Graphics quantizes each glyph's origin by default, in its own bitmap contexts and in the contexts Core Animation hands a layer. Chromium draws every glyph at the fractional position the layout gives it. With the same font, size and smoothing, the quantized glyphs land their stems on other pixels than Chromium's, and a run of text has visibly rougher edges next to the same run in Chromium.

`paint` now turns on subpixel positioning and turns off subpixel quantization in the graphics state it already saves and restores. This covers the raster threads' contexts, the atlas contexts and a layer's own drawing alike. Layout, glyph advances and font smoothing are unchanged.

Measured on Mac2 (macOS 27, Electron 45.2.1 / Chromium 156 as the reference), with 28 SF Pro label and paragraph strings at 12, 13, 13.5 and 14 pt, weights 400/500/600, in light and dark theme colours, drawn with `fontSmoothing: 'antialiased'` (the React app's `-webkit-font-smoothing`) and compared pixel by pixel with Chromium's offscreen rendering:

| | mean difference per channel (1x / 2x) | largest pixel difference (1x / 2x) |
|---|---|---|
| quantized (before) | 5.16 / 4.64 | 92 / 110 |
| unquantized (this patch) | 1.92 / 1.26 | 30 / 32 |

Ink per string stayed within 0.7% of Chromium's in both cases; only the glyph positions changed.

`a_text_draws_its_glyphs_unquantized_in_any_context` draws a text off the pixel grid at scale 2 into a context that quantizes and one that does not, and requires identical pixels. Drawn straight into the same two contexts without `paint`, the glyphs differ, which shows the test exercises quantization. With the four new lines removed, the test fails. `cargo test --lib text -- --test-threads=1` passed (94 tests) against the patched tree.
