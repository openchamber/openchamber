# usePreviewReturnScroll

`reference-picker-dialog` and `source-board-view` call this hook under `useHook` around the native mobile viewport. Pass the active preview key or `null` for the list. The returned `ref` binds the `ScrollRef`; its native `onScroll` handler passes that view's own ref and `event.offset.y` back to the hook. Keep the per-viewport ref local so late events cannot be mistaken for events from a replacement viewport.

Each preview starts at zero. Only list scroll events from the attached viewport can save a position. Returning applies that position to the same view with a nonanimated scroll. A new viewport clears the prior position. The ported tests check the actual native scroll offsets across a preview swap and across replacement.
