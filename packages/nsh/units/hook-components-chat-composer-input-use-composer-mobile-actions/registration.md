# hook: components/chat/composer/input/useComposerMobileActions

Port: `src/ported/components/chat/composer/input/useComposerMobileActions.ts`. Same export and return; one added dependency (`useMobileCommentMode`).

## Replaced

- `handlePromptHistoryShortcut(event)` takes `PromptHistoryShortcutEvent` (`Pick<KeyEvent, 'defaultPrevented'>` from `nsh`) instead of a DOM `KeyboardEvent`. React's check that `event.target` is inside `[data-chat-input="true"]` or `[data-prompt-history-search-input]` becomes `composerRef.current?.isFocused()`: the history search input exists only while the search is open, which the branch before the check already answers, so the chat input holding the focus is the same condition. The selected text is read through the native editor handle.
- The route: `registerPromptHistorySearchRoute(owner, handler)` is still registered with the owner (the composer's root `ViewRef`, used only as a `WeakMap` key). packages/ui's `dispatchPromptHistorySearch` walks DOM targets from the window's `keydown`, which NSH never fires, so the composer unit calls `handlePromptHistoryShortcut` from its own key handling for the `search_prompt_history` binding.
- `useMobileCommentComposerMode` is no longer imported: it renders through `@/components/ui`'s DOM toast barrel and `flushSync`, which NSH cannot bundle. The hook calls the new `useMobileCommentMode` dependency with the same options on every render; the unit passes the ported mobile comment mode.
- `historySearchState`, `editorState` and `dictation` are typed by the ported hooks.

Unchanged: the dictation send end and hold, the dictation active change, the shortcut's guards (suspended registry, handled key, input mode, side chat, open autocomplete, mobile comment, large paste offer), the older-entries request, the dismiss refocus with its identity check, the candidate pick, and `attachMobileCommentRef`.

## Not ported / depends on a consumer

- The `search_prompt_history` shortcut works only once the composer unit routes that key to `handlePromptHistoryShortcut`; NSH has no app-level keymap bridge to packages/ui's shortcut handlers yet.
- `useMobileCommentMode` needs a ported `useMobileCommentComposerMode` (not in this batch).
- With no editor in `composerRef` the shortcut returns false; React would open the search with an empty query if the key came from the chat input, which cannot happen before the editor mounts.
- `@/lib/shortcuts` and `promptHistorySearchRoute` read no DOM in what runs here but are not in `shared-modules.json`; the import checker has to admit them before a unit imports this port.

## Tests

packages/ui has no test of this module. `tests/ported/components/chat/composer/input/useComposerMobileActions.test.ts` covers the dictation send end and hold, the active change with and without a send in flight, the shortcut opening the search with the selected text only while the composer is focused, the older-entries request, the guards, the dismiss refocus and its identity check, and the candidate pick.

## Importers in packages/ui

- `components/chat/ChatInput.tsx` (calls it), `components/chat/composer/input/renderComposerForm.tsx` (renders the mobile comment and history search with it), `components/chat/composer/input/createComposerKeyHandler.ts` (type `Pick`)

Source only, not run.
