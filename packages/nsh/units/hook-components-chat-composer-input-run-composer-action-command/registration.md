# hook: components/chat/composer/input/runComposerActionCommand

Port: `src/ported/components/chat/composer/input/runComposerActionCommand.ts`. Same export and context type; a plain async function, not a hook.

## Replaced

- `toast` from `@/components/ui` (sonner, DOM) becomes NSH's `toast` (`src/ui/toast.ts`), same `toast.error(title)`.
- `composerRef` and `setPromptHistorySearch` are typed by the ported `useComposerEditorState` and `useComposerHistorySearchState`; on phones the editor is blurred through the native handle.
- `planLocalSlashCommand` was a value import used only in a type; it is now `import type`, so the bundle does not load `slashCommands` for it. Relative imports become `@/` imports.

Unchanged: the draft clearing order, the side-chat expansion rule, undo / redo / timeline / handoff-review / fork / compact, the fork selection fallbacks and its restore target, `getRuntimeKey()` (aliased to NSH's `src/state/runtime-switch.ts`) for the forked draft identity, and every failure path (undo swallowed, fork and compact toasted, others rethrown, the draft restored first).

## Not ported / depends on a consumer

- `@/sync/session-actions`, `@/sync/input-store` and `@/lib/chatDraftPersistence` are not in `shared-modules.json` (`sync/session-ui-store` is in `known`); the import checker has to admit them before a unit imports this port. `forkCommand` is registered.
- The timeline dialog and handoff review dialog it opens (`openTimelineDialog`, `setReviewDialogOpen`) are the consumer's.

## Tests

packages/ui has no test of this module. `tests/ported/components/chat/composer/input/runComposerActionCommand.test.ts` calls it with a recorded context and covers the clearing order, the side-chat and phone rules, undo scrolling after the store, a failed undo restored and swallowed, and a failed redo restored and rethrown. Fork and compact need a live OpenCode client (`session-actions`) and stay with the composer unit's app proof.

## Importers in packages/ui

- `components/chat/composer/input/useComposerSubmission.ts`

Source only, not run.

## Lifted for check-imports

These packages/ui reads reach the sync layer's per-event modules (`tools/shared-ts/check-imports.ts`), so the hook takes them from its host instead of importing them; the types stay `import type`. The NSH app passes native counterparts, a test may pass packages/ui's own functions.

- `sessionActions` (`forkFromLastCompletedTurn`, `waitForConnectionOrThrow`, `compactSession`, `NothingToForkError`) is `sync/session-actions.ts`'s.
