# web: Move the desktop scroll bar's thumb with the scroll offset

The desktop bar's thumb was placed by `showBar` on every scroll event: a style write, and with it style and layout work on the main thread for every scroll frame. Where the browser has scroll timelines, the thumb now runs on one (`animation-timeline: scroll(nearest y)`, or `x` for a horizontal view) from `--nsh-bar-from` to `--nsh-bar-to`, and its style is written only when its track or length changes. The compositor moves it with the content. A right-to-left view's horizontal timeline starts at its right edge, and so does the thumb's track there. Under reduced motion the thumb keeps its timeline and still loses its fade. Browsers without scroll timelines keep placing it on scroll events.

The thumb also follows its content and viewport when they change size without a scroll, such as a reply growing under a list that doesn't follow it. `op_scs`, a scroll view's resize in `op_f` and a new `scrollbarInset` place it again once, after the batch, without showing a faded one. Before, it kept its old length and place until the next scroll or hover, so it didn't match where a press found it.

`barThumb` reads a right-to-left view's negative `scrollLeft`. It clamped it to 0 before, so a horizontal thumb stayed at the left edge and was pressed there whatever the offset.

The bar's sticky holder spans the view and sticks to both its left and right edges, so the thumb is placed from the view's left edge whichever way the view runs. A zero-width holder starts at a right-to-left view's right edge, and its thumbs drew a view's width to the right of where they were pressed, outside the view.

## Why no `will-change: scroll-position`

At 1x, where Chromium keeps LCD text, it gives a scroll view a compositor layer only when its background is opaque. Otherwise it paints the view into the page and rasters the visible part again on every frame. `will-change: scroll-position` would force a layer for every scroll view, and text over a transparent background would lose LCD antialiasing. An app gives the scroll views it wants scrolled on the compositor an opaque background instead: Chromium then promotes them by its own rule and keeps LCD text, and the rest scroll as plain web pages do.

## Measurements

VS Code 1.149 on Linux (Xvfb, software compositing, 1x), the OpenChamber transcript in its webview at 1082×799, the 910-record history, and the same 15-second triangle scroll of about 41,500 px. The candidate is the same build with this change applied to its runtime, and with the opaque backgrounds the app now gives its transcript and session list.

| Per frame, traced | Before | After |
|---|---:|---:|
| Render passes in the GPU process | 2 | 1 |
| `Display::DrawAndSwap` | 7.95 ms | 1.72 ms |
| `PaintArtifactCompositor::Update` (frames that ran it) | 853 of 853 | 85 of 847 |
| Raster tasks | 2.09 ms | 0.10 ms |

| Process CPU over untraced scrolls, % of one core | Before | After |
|---|---:|---:|
| GPU process | 46.9–47.7% | 11.9–12.6% |
| Webview renderer | 37.4–39.3% | 24.7–25.5% |

The two render passes came from the browser's thin scrollbar, which `web-transcript-native-scrollbar.patch` gave the transcript and which this series no longer applies. Chromium draws that thumb as a quad with a slow rounded-corner mask, and inside an iframe with rounded corners, such as a VS Code webview, Viz then can't merge the page into its embedder (`CanMergeMaskFilterInfo`). It draws the page through an extra full-size render pass on every frame. Both other ways to keep a browser scrollbar cost more: with `scrollbar-color` the thumb kept the second pass, and a `::-webkit-scrollbar` thumb is repainted on the main thread every frame.

In the trace, every layer with text keeps LCD antialiasing, as in React's transcript under the same stand. The exception is the floating composer, in both builds, and React's floating toast layer has the same exception.

`scroll-browser.test.mjs` draws the thumb in a headless Chromium that renders frames, on both axes, left to right and right to left, with and without reduced motion, and compares its box on screen at each offset with the box `barHit` takes presses in. It also checks that the thumb follows content and viewport growth while visible and while faded. Before this patch, the growth case showed a 98 px thumb at 18.33 px where `barThumb` gave 49 px at 26.5 px.
