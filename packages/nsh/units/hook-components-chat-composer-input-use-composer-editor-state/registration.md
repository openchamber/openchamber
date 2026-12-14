# hook: components/chat/composer/input/useComposerEditorState

Port: `src/ported/components/chat/composer/input/useComposerEditorState.ts`. Same export, same return shape.

## Replaced

- `composerRef` holds the port's `ComposerEditorHandle`: packages/ui's handle (`focus`, `blur`, `isFocused`, `getValue`, `getSelection`, `setSelection`, `selectAll`, `insertText`, `replaceRange`, `caretCoords`) with `getScrollDOM()` returning the native `ScrollRef` instead of an `HTMLElement`. The reads stay synchronous, so the editor unit that fills the ref answers them from what its native input last reported (`onChange`, `onSelectionChange`) and `caretCoords` from its last measured caret box (`null` before one, as React's handle answers before layout). Every ported composer hook takes this type.
- `composerFormRef` holds `ComposerFormNode` (`ViewRef`), the composer's root native view, instead of the `<form>` element.

## Not ported

- `composerViewStore` keeps packages/ui's shared `createComposerEditorViewStore` (a registered shared module). NSH mounts no CodeMirror `EditorView`, so `view` stays null and the unmount cleanup is the no-op React's is before the editor mounts. Consumers that read `composerViewStore.view` (CodeMirror commands) have no counterpart; the native editor unit owns that behaviour.

## Tests

packages/ui has no test of this module. `tests/ported/components/chat/composer/input/useComposerEditorState.test.ts` checks the initial refs, their identity across renders, and that unmount destroys and clears a stored view.

## Importers in packages/ui

- `components/chat/ChatInput.tsx` (calls it)
- `components/chat/composer/input/renderComposerForm.tsx` and `useComposerRows.tsx` (render with its refs)
- type `Pick`s of its return in `components/chat/composer/input/`: `createComposerKeyHandler.ts`, `runComposerActionCommand.ts`, `useComposerCompletions.ts`, `useComposerControls.ts`, `useComposerDictation.ts`, `useComposerDraftHistory.ts`, `useComposerEditorActions.ts`, `useComposerEditorHandlers.ts`, `useComposerFileDrop.ts`, `useComposerFileIntake.ts`, `useComposerFocus.ts`, `useComposerLanguage.ts`, `useComposerLargePasteScope.ts`, `useComposerMobileActions.ts`, `useComposerMobileShell.ts`, `useComposerPaste.ts`, `useComposerQueueActions.ts`, `useComposerReferenceActions.ts`, `useComposerSelection.ts`, `useComposerSendActions.ts`, `useComposerSendAvailability.ts`, `useComposerSending.ts`, `useComposerSessionLifecycle.ts`, `useComposerSubmission.ts`

Source only, not run.
