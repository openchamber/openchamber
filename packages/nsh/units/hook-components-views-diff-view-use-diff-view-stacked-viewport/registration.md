# Stacked diff viewport

The `DiffView` port uses `useDiffViewStackedViewport` under `useHook`. `registerSectionRef(path, bounds)` takes native `onLayout` bounds relative to the scroll content instead of an element reference. Pass `null` on section removal. Feed `updateViewport(top, height)` with the initial and resized viewport and the offset from the native scroll event. Both inputs use logical pixels in the same vertical coordinate system. If a section is wrapped, the owner must translate its bounds to the scroll content's coordinates.

The port keeps the 300 px mount margin, keeps previously mounted files until collapse or removal, tracks the nearest scroll anchor using the admitted helper, and retains the original expansion thresholds and layout precedence. It coalesces layout and scroll updates by frame. The React hook has no direct test file; its scroll-anchor helper and tests are already admitted.
