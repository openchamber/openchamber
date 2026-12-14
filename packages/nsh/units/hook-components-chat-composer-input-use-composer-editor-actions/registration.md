# hook: components/chat/composer/input/useComposerEditorActions

Port: `src/ported/components/chat/composer/input/useComposerEditorActions.ts`. Same export and dependencies; the return keeps every React field and adds two NSH inputs (`handlePlaceholderFitChange`, `handleDictationHostMetrics`).

## Replaced

- `useAutocompletePosition` (caret coordinates, `getBoundingClientRect` of the drop zone and `main`, `viewportLimits()`, `window` and `visualViewport` resize and scroll listeners): NSH places the autocomplete list as an `<Overlay>` anchored to the composer (`src/ui/composer/autocomplete-overlay.ts` picks the side and size from `windowSize()`, `keyboardFrame()` and the safe area). `autocompleteOverlayPosition` is therefore always `null` (React's value while no list is open) and `updateAutocompleteOverlayPosition` is a no-op. A popup unit must anchor an `Overlay` rather than read pixel offsets from here.
- `usePlaceholderFitsOneLine` (canvas `measureText` against `.cm-content`'s width, `ResizeObserver`, `document.fonts.ready`): the unit that lays out the placeholder reports the answer through the new `handlePlaceholderFitChange(fits)` (from its `onLayout` and text measurement). Until it does, the answer is React's initial `true`, so desktop shows the full placeholder.
- `useComposerHeightLimit` for the dictation host (`querySelector` of `.cm-content`, `[data-chat-input]`, `.cm-scroller`, `closest('[data-composer-bound]')`, `getComputedStyle().lineHeight`, `ResizeObserver`): the host's unit reports `ComposerHostMetrics` (line height, editor and scroller heights, and on phones the bound, branch and host heights) through the new `handleDictationHostMetrics`. The limit is computed by the same shared `getComposerHostHeightLimit` with React's line counts (8 / 16) and bound gap (4 px on phones), is `null` while no dictation content shows or the composer is expanded, and keeps its last value while no metrics are known, as React keeps it when the nodes are missing.
- `dictationHeightHostRef` is a `ViewRef` ref.
- `editorState` and `dropState` are typed by the ported `useComposerEditorState` and `useComposerDropState`; edits go through the native editor handle.
- Relative imports become `@/` imports of the same packages/ui modules; `ComposerChange` and the overlay position are type-only imports.

Unchanged: the agent and thinking cycles, abort target, autocomplete trigger resolution (with `isVSCodeRuntime()` answered false by the window seam), `insertTextAtSelection`, the shell `!` trigger, share-link capture, pasted session links, the large-paste gesture, both 700 ms suppression timers and their unmount cleanup.

## Not ported / depends on a consumer

- `i18n` and `dropState.dropZoneRef` stay in the dependency type for React's callers but are not read: they only fed the placeholder measurement and the autocomplete placement.
- Without `handleDictationHostMetrics` the dictation overlay has no height limit (React has none either before its nodes exist); without `handlePlaceholderFitChange` a narrow desktop composer keeps the full placeholder where React switches to the compact one.
- Not yet in `shared-modules.json`, all without DOM reads except through the window seam: `columnAgentLevel`, `cycleThinkingVariant`, `lib/desktop`, `language/triggers`, `received-pages/link`, `takeShareLink`, `composerMentionTokens`. The import checker has to admit them before a unit imports this port.

## Tests

packages/ui has no test of this module. `tests/ported/components/chat/composer/input/useComposerEditorActions.test.ts` covers insertion with and without an editor and the trigger it opens, the shell `!` normalization, a value set from the prop, both suppression expiries at 700 ms and their cleanup on unmount, the abort target, the compact placeholder, and the dictation height limit on desktop, on phones with a bound, and when expanded.

## Importers in packages/ui

- `components/chat/ChatInput.tsx` (calls it), `components/chat/composer/input/renderComposerForm.tsx` and `useComposerRows.tsx` (render with its refs and values)
- type `Pick`s of its return in `components/chat/composer/input/`: `createComposerKeyHandler.ts`, `useComposerEditorHandlers.ts`, `useComposerFileDrop.ts`, `useComposerFileIntake.ts`, `useComposerPaste.ts`

Source only, not run.

## Lifted for check-imports

These packages/ui reads reach the sync layer's per-event modules (`tools/shared-ts/check-imports.ts`), so the hook takes them from its host instead of importing them; the types stay `import type`. The NSH app passes native counterparts, a test may pass packages/ui's own functions.

- `live.takeShareLink` (`sharePages/received/takeShareLink.ts`).
