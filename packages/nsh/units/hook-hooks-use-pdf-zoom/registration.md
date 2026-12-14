# usePdfZoom

`src/ported/hooks/usePdfZoom.ts` is the native hook for `components/views/files/previews/PdfArtifact.tsx` (`pdf-artifact`). Call it through `useHook`. It shares the page widths, rounded page heights, ceiling, page hit testing and wheel factor with the browser.

The host passes viewport size, scroll offset, the horizontal placement of a page at a requested width, and a native scroll command. The hook converts a gesture point to a page-relative coordinate and computes the new offsets from the same page at the new width. It applies scroll after the zoom state commits and includes pending zoom/offset in a burst of gestures. It keeps the eight-point page gaps and preserves both scroll axes. No DOM measurement or `flushSync` is required.

Wire the native pinch gesture to `onPinch` and modified wheel to `onWheel`; the host leaves ordinary wheel movement with its scroll view. The browser's touch-distance listeners become incremental native pinch events. The toolbar keeps `zoomAtCenter`. This hook replaces the existing center-only math in the `pdf-artifact` port; the preview's own reader and page renderer remain separate.
