# useCommentAnchorRestore

`src/ported/hooks/useCommentAnchorRestore.ts` replaces the DOM observer and range used by `components/chat/message/TextSelectionMenu.tsx` (`text-selection-menu`). Call it under `useHook`, as with the React hook's state and effect lifetime.

- `scopeRef` is the transcript's native `ViewRef`. The caller registers and unregisters `observeScope` with its rendered answer segments, notifying after a segment mounts, unmounts or is replaced. It does not need to observe unrelated layout.
- `resolveRange(scope, messageId, anchor)` finds the saved quote against the native answer segments and returns its start/end view refs, an attachment check tied to those segment generations, and page-relative bounds for the comment editor. The hook coalesces notifications to a frame, leaves an intact pending range alone, and rejects stale asynchronous measurements after another edit, target change or unmount.
- `pendingRef.current.range` holds the native range record instead of a DOM `Range`; `onRestored` receives native `Bounds`. The owner computes its boundary and placement from those bounds.

The hook does not fabricate a text selection or query the DOM. The `text-selection-menu` port must supply its existing selection index for resolution and forward native segment changes. There is no companion React hook test; the native behavior cases cover intact anchors, restoration and closing during a measurement.
