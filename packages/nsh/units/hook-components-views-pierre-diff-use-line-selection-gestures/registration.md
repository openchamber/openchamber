# Diff line selection gestures

`src/ported/components/views/pierreDiff/useLineSelectionGestures.ts` exports `useLineSelectionGestures`. The `pierre-diff-viewer` unit is the sole React importer and owns the native adapter.

- Run it under `useHook`. Pass one-based file or patch line numbers and the resolved addition/deletion side. `paintSelection` is a viewer operation; the viewer maps those source line numbers to `DiffViewRef.setSelectedLines`' zero-based offsets, including patch offsets. Native line selection events remain separate from the painter.
- `handleGutterUtilityClick` and `handleLineClick` retain the original semantics. The content drag and gutter-preflight handlers take resolved native hit results, rather than searching a shadow tree. Pass pointer identity and real modifiers, and forward cancellation when the pointer is interrupted. Pass existing text-selection state and the hit word and offset rather than deriving either from display strings.
- The current `DiffView` exposes gutter selection and its annotation slot, but no content hit-test or word-at-position event. The viewer can use native gutter interaction now; content drags, direct code clicks and modifier word lookup require those hit events or a renderer supplying them. No browser fallback is included.
- A new comment with unsaved text is preserved when another target is hit. Cancellation restores the last accepted range. There are no adjacent React tests; the native logic tests exercise pointer ownership, cancellation, exact find arguments, drafts and the cross-side gutter case.
