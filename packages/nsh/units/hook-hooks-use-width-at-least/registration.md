# Width threshold hook

The `workflows-panel` port should import `useWidthAtLeast` from `src/ported/hooks/useWidthAtLeast.ts`. Run it under `useHook`, use the first tuple member as the panel view's `onLayout` callback, and read the second member for layout selection. The native layout event supplies the border-box width that React gets from `getBoundingClientRect` and `ResizeObserver`.

The hook starts narrow, enters wide at the inclusive enter threshold, and stays wide until the width falls below the leave threshold. It retains its last measured width to apply a changed threshold without waiting for another layout. No React test file targets this hook.
