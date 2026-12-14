# hook: components/views/files/view/useFileNavigation

Port: `src/ported/components/views/files/view/useFileNavigation.tsx` (`useFileNavigation`, `useFileNavigationMask`, `useFileNavigationRequests`, plus the pure `isEditorTextSyncedWithDraft` and `editorNavigationTarget`). Tests: `tests/ported/components/views/files/view/useFileNavigation.test.ts`. Source only, not run.

## Replaced

- CodeMirror's `EditorView` becomes NSH's `EditorRef` (`nsh/base`): `editorViewRef` is a `RefObject<EditorRef | null>`, which the editor port sets from `CodeMirrorEditor`'s `onViewReady`.
- `view.state.doc` / `sliceDoc` / `selection.main.head`: NSH's editor answers its text (`value()`) and selections (`selections()`) asynchronously, so the effect's last step (synced check, target, dispatch) runs when both arrive. The run is dropped when the effect has run again (its cleanup marks it stale) or the editor changed meanwhile; a rejected read retries on the next frame as a missing view does.
- The synced check is React's (length, first and last 128 characters) on the editor's text. `value()` gives line breaks as `\n`, as CodeMirror's document counts them.
- `doc.line(n)` and offsets become `EditorPosition` (line and column from 0): `editorNavigationTarget` clamps the line to the document's lines and the column to the line's length, as React does.
- `view.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) })` and `view.focus()` become `setSelections([{ anchor, head }])`, `revealPosition(pos, true)` (centered) and `focus()`.
- `requestAnimationFrame`/`cancelAnimationFrame` stay: NSH has both, and the retry is a frame boundary in React too. `typeof window` guards take the seam's `window`.
- `useFileNavigationMask` and `useFileNavigationRequests` are React's code unchanged.

## Gap

The "already at target" check compares the primary caret's head with the target position; React compares document offsets, which is the same position.

## Depends on

- The `useFileEditor` port (`useFileEditorExtensions`) must keep `editorViewRef` as a `RefObject<EditorRef | null>` and bump `editorViewReadyNonce` when the view arrives, as React does.
- `@/components/views/files/view/fileViewPaths` is not in `shared-modules.json` (pure, needs the sweep). `@/components/views/pendingFileNavigation` is shared; `@/stores/useUIStore` is known.

## Tests

React has none for this module. The ported tests cover the two pure steps that changed form: the synced check and the clamped target. The effect's flow is React's and needs the Files view hosted with an editor; it belongs with the source editor unit's test (open a file at a line, see the caret there).

## Importers in packages/ui

`components/views/FilesView.tsx`, `components/views/files/view/renderFileSourceEditor.tsx` (the mask).
