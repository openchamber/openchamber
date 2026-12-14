# hook: components/views/files/view/useFileMobileKeyboard

Port: `src/ported/components/views/files/view/useFileMobileKeyboard.tsx` (`useFileMobileKeyboard`, plus the pure `keyboardOverlap`). Tests: `tests/ported/components/views/files/view/useFileMobileKeyboard.test.ts`. Source only, not run.

## Replaced

- The continuous part, React's listeners on `visualViewport` `resize` and `scroll` and on `document` `selectionchange`, is the platform owner's adapter `createFileKeyboardReveal` (`src/ui/code-mirror-editor/file-keyboard-reveal.ts`), which the native file editor creates for itself: on a phone or tablet it scrolls the caret, or the focused inline comment field, 20 points above the keyboard whenever the selection, the keyboard or the focused comment changes. The hook adds no listener of its own.
- `nudgeEditorSelectionAboveKeyboard(view)` stays for a one-off call (the source editor calls it once the view is ready). It takes NSH's `EditorRef` and does what the adapter does once: on mobile with the keyboard up (`keyboardFrame`), it measures the caret (`caretBounds()`, root view coordinates) against the window's height less the keyboard (`windowSize`, React's `visualViewport` bottom), and scrolls by the overlap plus 20 points (`scrollOffset()` / `setScrollOffset`, React's `scrollDOM.scrollTop +=`). `keyboardOverlap` is that arithmetic.
- React's `view.hasFocus` check: NSH's `EditorRef` does not say whether it holds the focus. The port skips when a text field holds the focus (`focusedField()`, `src/host/focus.ts`), which is React's "the editor does not have the focus" for the editor's search field and the comment inputs; with no keyboard up it does nothing either.

## Not ported

The focused comment input branch of the nudge (`closest('[data-comment-input="true"]')` and its bounding box): the adapter reveals the focused comment field itself (`onCommentFocus` from the comment widgets), so the one-off nudge handles only the caret.

## Tests

React has none. The ported test checks the overlap: none without a keyboard, the overlap plus the 20 point clearance under it, none when the caret is clear.

## Importers in packages/ui

`components/views/FilesView.tsx`; as a type, `renderFileSourceEditor.tsx` and `useFileEditorExtensions.tsx` (ported; it no longer takes `mobileKeyboard`). Units: `files-view`, `render-file-source-editor` (optional `mobileKeyboard`).
