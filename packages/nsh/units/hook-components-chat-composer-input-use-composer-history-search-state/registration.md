# hook: components/chat/composer/input/useComposerHistorySearchState

Port: `src/ported/components/chat/composer/input/useComposerHistorySearchState.ts`. Same export, same argument and return shape.

## Replaced

- The argument and `promptHistorySearchOwner` hold `ComposerFormNode` (`ViewRef`, from the ported `useComposerEditorState`) instead of `HTMLFormElement`. `setPromptHistorySearchForm` is the composer root view's `ref` callback, as it is the `<form>`'s in React.

## Not ported

Nothing. The owner is still what the ported `useComposerMobileActions` registers the prompt history route on; in NSH no DOM key event walks to it, so the composer unit calls `handlePromptHistoryShortcut` from its own key handling (see that hook's registration).

## Tests

packages/ui has no test of this module. `tests/ported/components/chat/composer/input/useComposerHistorySearchState.test.ts` checks that the callback writes the native root into the form ref and the owner state, keeps its identity, clears both on null, and that the search and focus-pending state update.

## Importers in packages/ui

- `components/chat/ChatInput.tsx` (calls it), `components/chat/composer/input/renderComposerForm.tsx` (passes `setPromptHistorySearchForm` as the form's ref)
- type `Pick`s of its return in `components/chat/composer/input/`: `runComposerActionCommand.ts`, `useComposerDraftHistory.ts`, `useComposerMobileActions.ts`, `useComposerMobileShell.ts`, `useComposerSending.ts`, `useComposerSubmission.ts`

Source only, not run.
