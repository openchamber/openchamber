# Keep single-line text advances through flex layout

The web text engine rounded a canvas advance to a whole point even for an unconstrained label. The core also rounded labels styled with `truncate`: those labels are represented as one-line clamps so they can ellipsize when flex shrinks them.

After `linux-text-measure-device-pixels.patch`, let unconstrained one-line clamps and no-wrap text pass their fractional widths through flex. The core snaps the final frame edges. One-line clamps still typeset at their unrounded frame width and ellipsize when they are constrained. Widths used to wrap text retain their rounding.

The web text-engine test checks a fractional advance for both types of label. The core test checks the text frame and the next icon's position at 1x and 2x.
