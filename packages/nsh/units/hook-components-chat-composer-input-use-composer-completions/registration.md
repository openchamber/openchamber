# hook: components/chat/composer/input/useComposerCompletions

Port: `src/ported/components/chat/composer/input/useComposerCompletions.ts`. Same export, same dependencies and returned handlers.

## Replaced

- The command pick's refocus: React's `requestAnimationFrame(() => { refocus(); requestAnimationFrame(refocus); })` becomes two nested `setTimeout(0)`s, since NSH applies the replaced text's layout before its next turn; the extra `setTimeout(refocus, 60)` is kept as is.
- `toast` from `@/components/ui` (sonner, DOM) becomes NSH's `toast` (`src/ui/toast.ts`), same `toast.error(title)`.
- `editorState` is typed by the ported `useComposerEditorState`: every read (`getValue`, `getSelection`) and edit (`replaceRange`, `setSelection`, `focus({ preventScroll })`) goes through the native editor handle the editor unit fills, with React's signatures.
- Relative imports become `@/` imports of the same packages/ui modules.

## Not ported / depends on a consumer

- `focus({ preventScroll: true })` is passed through; whether NSH's editor honours it is the editor unit's handle (it may only `focus()`). The `try`/`catch` fallback is kept.
- `@/lib/guests/mentions` (fetch through `runtimeFetch`, which the window seam and the route bridge answer), `@/components/chat/composer/sessionReferences`, `@/components/chat/composer/state/composerText` and `@/components/chat/composer/input/useStableHandler` read no DOM but are not in `shared-modules.json` yet; the import checker has to admit them before a unit imports this port. `confirmMention`, `lastPrefixSigilIndex` and `withoutSnippetToken` are registered.

## Tests

packages/ui has no test of this module. `tests/ported/components/chat/composer/input/useComposerCompletions.test.ts` (with `composerEditorFake.ts`, a synchronous native handle) covers file, agent, skill, emoji and command picks, the mention-completion flag around the replace, the no-editor fallbacks, `/btw` submitting at once, the refocus on the next turns and after 60 ms, and the snippet draft text.

## Importers in packages/ui

- `components/chat/ChatInput.tsx` (calls it), `components/chat/composer/input/renderComposerForm.tsx` (passes its handlers to the autocomplete popups)

Source only, not run.
