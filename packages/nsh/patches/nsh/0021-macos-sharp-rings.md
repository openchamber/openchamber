# macOS: A ring is a sharp shape, not a shadow

Box shadows are Core Animation shadows cast by shape layers, and so are rings (`ring-*`, `inset-ring-*`, `0 0 0 0.5px` layers), which are shadows without blur. Core Animation softens a shadow of radius 0 too: a half-point ring on a 2x screen spread over about three device pixels at about a third of its color. Chromium paints the same ring as one sharp device pixel in the full color.

A shadow without blur is now its shape filled in its color: the grown box for an outer one (offset by the shadow's offset; the box is hidden by the existing mask, or by the opaque fill above it), the frame around the hole for an inset one (clipped to the padding box by its holder). Shadows with blur are cast as before.

Measured in OpenChamber's composer, light: the `inset-ring-[0.5px] inset-ring-black/14` edge drew three to four device pixels peaking at `#eae9e6` on `#fdfcfa`; React draws one pixel of `#dad8d7`.

`a_ring_without_blur_is_a_sharp_shape` in `visual.rs` checks that both kinds draw a filled shape and cast no shadow, and the outer ring's shape is the box grown by its spread.
