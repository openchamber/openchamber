# Tool preview overlay lifecycle

`src/ported/hooks/useToolPreviewOverlayState.ts` keeps the entry frame, 150 ms exit and close callback used by `ToolOutputDialog`. It replaces DOM focus reads with NSH focus-in and focus-out events and returns the two handlers with the native root ref. Wire `rootRef.current` through the root view's `ref`, and apply `onFocusIn` and `onFocusOut` to that same view. Keep the view mounted while `isRendered` is true.

The closing overlay restores focus only while it still owns focus at the end of the exit. The target is an NSH `ViewRef`; an unmounted target cannot be focused. Native focus has no `preventScroll` option.

The original hook has no direct tests. The image-preview flag still uses the shared UI store.
