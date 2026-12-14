# hook: components/chat/composer/input/useComposerSessionLifecycle

Port: `src/ported/components/chat/composer/input/useComposerSessionLifecycle.ts`. The export keeps its name, its `Dependencies` and its result. Apart from the focus on a new draft it is packages/ui's code, run under `useHook`, with its stores and hooks imported from packages/ui through `@/`.

## Replaced

| packages/ui | NSH |
|---|---|
| relative imports | `@/components/chat/...` for packages/ui modules; `./useComposerSelection` (this port) and `./useComposerEditorState` (the other composer writer's port), both type only |
| `requestAnimationFrame(() => focus())` when a new-session draft opens outside a pinned column | `setTimeout(() => focus(), 0)`: the boundary that matters is the draft composer's commit, after which its NSH view ref is set |
| on phones `composerRef.current.focus({ preventScroll: true })`, elsewhere `focus()` | `focus()` everywhere: NSH scrolls no page when a field takes the focus, and an NSH input's focus takes no options. `isMobile` leaves that effect's dependencies with it |

Kept: the btw exit (clearing a pending btw draft, its inline comments, selections and pending request), the pending btw composer request (restore, then focus in a microtask), the held queued send restore, the session phase of the shown session or its btw session, the auto review flag, the mobile panel opening (blurs the composer), and the pending composer text with its slash command handling.

## Not ported, and what a user sees

- Nothing a user sees, provided the composer handle `composerRef` holds (from the ported `useComposerEditorState`) focuses the native input. Whether the platform scrolls the focused field into view on a phone is the platform's own behavior in NSH; there is no `preventScroll` to pass.
- Imports not yet admitted by `shared-modules.json`: `stores/useAutoReviewStore`, `sync/selection-store`, `sync/input-store`, `stores/useInlineCommentDraftStore`, `lib/chatDraftPersistence`, `hooks/useHeldQueuedSendRestore`, `lib/btw`, `hooks/useSessionActivity`, `components/chat/composer/state/usePendingComposerText`.

## Tests

None ported: packages/ui has no test of this hook. Hosting it needs the btw, selection, input, inline comment and auto review stores and the sync bridge; it belongs to the ported `ChatInput` screen's tests.

## Importers in packages/ui

- `components/chat/ChatInput.tsx`, `components/chat/composer/input/renderComposerForm.tsx`, `useComposerRows.tsx`
- input hooks (type imports of its result): `useComposerSubmission` (ported here), `useComposerEditorActions` (other composer writer), `useComposerSendActions`, `useComposerSendAvailability`, `useComposerSending`, `createComposerKeyHandler`

## Lifted for check-imports

These packages/ui reads reach the sync layer's per-event modules (`tools/shared-ts/check-imports.ts`), so the hook takes them from its host instead of importing them; the types stay `import type`. The NSH app passes native counterparts, a test may pass packages/ui's own functions.

- `live.currentSessionPhase`, `live.btwSessionPhase` stand for `useSessionActivity(...).phase` (`hooks/useSessionActivity.ts`).
- `live.btwPendingComposerKey` is `lib/btw`'s.
