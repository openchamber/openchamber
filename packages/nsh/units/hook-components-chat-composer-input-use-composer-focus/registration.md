# hook: components/chat/composer/input/useComposerFocus

Port: `src/ported/components/chat/composer/input/useComposerFocus.ts`. Same export and return (none).

## Replaced

- `window.requestAnimationFrame` / `cancelAnimationFrame` around the autofocus become `setTimeout(0)` / `clearTimeout`: the frame only waits for the column's layout, which NSH applies before its next turn. The unmount and dependency-change cancellation is kept.
- The two DOM reads around `document.activeElement` become a typed `focusPlacement` dependency (`ComposerFocusPlacement`): `insideChatColumn()` stands for "the `[data-chat-column]` around the form contains the focused element" and `inSessionRenameForm()` for "the focused element is inside `[data-session-rename-form]`". NSH views have no ancestry JS can walk, so the unit that owns the chat column and the rename form answers them (for example from `src/host/focus.ts`'s `focusedField()` and its own knowledge of which field reported focus).
- `composerFormRef` is no longer read: it was only the start of the `closest('[data-chat-column]')` walk.

## Not ported / depends on a consumer

- Without `focusPlacement`, a pinned column never autofocuses (React's answer when the focus is outside the column) and a focused rename form is not protected from the autofocus. The consumer that renders split columns and the sidebar rename form must pass it; until then pinned columns lose React's autofocus and a rename typed in the sidebar can lose focus when a session becomes active.

## Tests

packages/ui has no test of this module. `tests/ported/components/chat/composer/input/useComposerFocus.test.ts` hosts the hook through the layer's `createRoot(null)` and checks the guards (inactive, no session, phone), the pinned-column and rename-form checks, cancellation on unmount, and that the mobile controls panel closes on desktop only.

## Importers in packages/ui

- `components/chat/ChatInput.tsx`

Source only, not run.
