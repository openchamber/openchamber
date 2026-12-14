# Text truncation

`model-controls` should import `src/ported/hooks/useIsTextTruncated.ts`. Supply an accessor for the current label's measured intrinsic single-line width and its available width, both in points. Measure the intrinsic width on an unclipped label with the same typography and measure the visible content width with `onLayout`. Keep those measurements in signals, reset them when the label is replaced, and return `null` until both are available. Read the hook in a reactive scope. The optional dependency argument is retained for callers migrating from React; signal reads replace the DOM observer and effect dependencies.

The ported test checks that the result follows a replacement measurement source and preserves the one-point tolerance. Actual label remount and measurement delivery still need native integration coverage.
