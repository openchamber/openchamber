# Diff context expansion

`src/ported/components/views/pierreDiff/useContextExpansion.ts` replaces
Pierre's shadow DOM and click delegation. Run it under `useHook` in
`pierre-diff-viewer`. Connect the returned actions to the native
`DiffView.renderSeparator` controls and the trailing action. The viewer
supplies a ready diff snapshot with its native ref, gap indices and
one-based addition-side ranges, including patch offsets.

The hook waits for a ready full diff before applying a pending request.
It locates the new gap by the original addition-side line, since the
partial diff's hunk indices can change. It applies the request once,
revealing up to 20 lines on each requested edge. The first native gap
expands upward and the trailing gap expands downward.

The viewer still owns raising the trailing control only when the
partial patch leaves the end unknown, and loading full file contents.
No React test directly imports this hook.
