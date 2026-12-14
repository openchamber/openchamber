# Diff annotations

`pierre-diff-viewer` can use `useLineAnnotations` and `useAnnotationRenderer` under `useHook`. Feed the former the original one-based comment and hunk positions. It produces native zero-based `DiffView.annotations`, keeping stable keys for comments, hunk actions, and the trailing expansion control. Use `DiffView.renderAnnotation` with the returned renderer; the viewer supplies native content for a comment ID, hunk index, or trailing expansion callback in place of DOM portal hosts.

The viewer supplies focused comment field and attachment state through `focusOwner`. The viewer must call `releaseTypingField` for focus, pointer, wheel, and touch movement that leaves the held field; retry restoration after layout when the same field still exists. The ported test checks delayed focus, successful restoration, and cancellation after reader input. The viewer must confirm the native focus result via its focus state; `ViewRef.focus()` alone does not report success.
