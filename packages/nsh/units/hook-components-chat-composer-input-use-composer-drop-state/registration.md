# hook: components/chat/composer/input/useComposerDropState

Port: `src/ported/components/chat/composer/input/useComposerDropState.ts`. Same export, same return shape.

## Replaced

- `dropZoneRef`: `React.useRef<HTMLDivElement>` becomes `React.useRef<ViewRef>` (`nsh`). The NSH composer unit puts its drop target's native ref there (the `FileDropZone` or the `View` around the editor, as `src/ui/composer/Composer.tsx` already has one).

## Not ported

Nothing. State, counters and suppression timers are the same React state and refs, run by the hooks layer.

## Tests

packages/ui has no test of this module. `tests/ported/components/chat/composer/input/useComposerDropState.test.ts` hosts it through the layer's `createRoot(null)` and checks the initial values and that refs and setters keep their identity across renders.

## Importers in packages/ui

- `components/chat/ChatInput.tsx` (calls it)
- `components/chat/composer/input/renderComposerForm.tsx` (renders with `dropZoneRef` and the drag state)
- `components/chat/composer/input/useComposerEditorActions.ts`, `useComposerFileDrop.ts`, `useComposerMobileShell.ts` (type `Pick`s of its return)

Source only, not run.
