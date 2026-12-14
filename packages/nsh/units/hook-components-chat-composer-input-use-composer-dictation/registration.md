# hook: components/chat/composer/input/useComposerDictation

Port: `src/ported/components/chat/composer/input/useComposerDictation.ts`. Same export, same dependencies and return.

## Replaced

- `toast` from `@/components/ui` (sonner, DOM) becomes NSH's `toast` (`src/ui/toast.ts`, same `toast.info(title)` call).
- `editorState` is typed by the ported `useComposerEditorState` (native editor handle); the hook only calls `composerRef.current?.focus()`.
- Relative imports become `@/` imports of the same packages/ui modules.

Everything else runs unchanged under the hooks layer: `useDictationOrigin` (no DOM), `useOwnSlotHasComposerRecording` (a React context and a zustand store; with no `ComposerRecordingSlotContext` provider it reads slot `''`, as React does outside a slot), `appendInlineText` (shared). The focus after an inserted transcript keeps React's `setTimeout(0)`.

## Not ported / depends on a consumer

- `@/components/chat/composer/state/useDictationOrigin` and `@/lib/dictation/composerRecording` are not in `shared-modules.json` yet; they read no DOM. The import checker has to admit them (or the shared-ts sweep prove them) before a unit can import this port.
- `recordingActive` is only true while a dictation unit publishes a composer recording (`publishComposerRecording`) for the provided slot; that unit is not ported.

## Tests

`tests/ported/components/chat/composer/input/useComposerDictation.test.ts` is packages/ui's `useComposerDictation.test.tsx` with the same four cases (moved new-session draft before and after confirming, away and back, a later dictation). `installHookTestDom` is dropped: the layer's `createRoot(null)` renders the probe with no DOM, elements are built with `createElement` (NSH's JSX transform calls components at once), and the window seam answers `useComposerDraft`'s `visibilitychange`, `freeze` and `pagehide` listeners.

## Importers in packages/ui

- `components/chat/ChatInput.tsx` (calls it), `components/chat/composer/input/renderComposerForm.tsx`, `components/chat/composer/input/useComposerMobileActions.ts` (type `Pick`s)

Source only, not run.
