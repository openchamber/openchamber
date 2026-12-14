# useReadingAnchor

`src/ported/hooks/useReadingAnchor.ts` takes a native scroll adapter rather than an element. The owner supplies the ordered measured entries, the current entry for a key, and the scroll offset in content coordinates. Its `scrollTo` returns the effective, clamped offset. Native scrolling captures the first entry still visible at the top; content layout and row insertion/removal notifications restore it only if the reader has not moved. Native `onScroll` and the content's `onLayout` replace the original listeners and observers.

Pass `null` when using a windowed list that already owns anchoring. The adapter is released when replaced or when the hook unmounts. Tests cover late height changes, the exact viewport edge, manual scrolling, removal, and detachment; the original module has no colocated tests.

Consumers: the review scope accordion and unified working changes body.
