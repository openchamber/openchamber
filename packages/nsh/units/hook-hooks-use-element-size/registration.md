# `useElementSize`

`packages/nsh/src/ported/hooks/useElementSize.ts` keeps the `[ref, size]` tuple under `useHook`. The ref is a native View ref callback. Bind `onLayout={ref.onLayout}` on the same View to observe later size changes, in addition to attaching `ref={ref}`. An initial `ViewRef.measure()` provides the first dimensions when layout has not reported them yet. A layout event or detachment invalidates the outstanding measurement.

The result retains the last size after detachment, like the React hook. Dimensions come from the native layout box in points. CSS-transformed DOM bounds and browser `ResizeObserver` are not involved.

Import this module from `text-selection-menu` and `selection-comment-popup` when those units need dimensions that the native Overlay does not already provide. Both React callers use it to place a popup after its content has been laid out.

There is no colocated React test. The native test attaches and detaches a real View and checks the returned size before and after resizing.
