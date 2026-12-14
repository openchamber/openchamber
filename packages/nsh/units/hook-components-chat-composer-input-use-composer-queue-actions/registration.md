# hook: components/chat/composer/input/useComposerQueueActions

Port: `src/ported/components/chat/composer/input/useComposerQueueActions.ts`. The export keeps its name, its `Dependencies` and its result (`handleQueueMessage`, `handleQueuedMessageEdit`, `handleQueuedMessageSend`, `restoreQueuedContext`). The hook reads no DOM: it is packages/ui's code line for line, run under `useHook`, with only its imports moved.

## Replaced

| packages/ui | NSH |
|---|---|
| relative imports | `@/components/chat/...` for packages/ui modules; `./useComposerSelection` (this port) and `./useComposerEditorState` (the other composer writer's port), both type only |
| `toast` from `@/components/ui` (sonner, a JSX barrel) | `toast` from `src/ui/toast.ts`, NSH's toaster with the same `error` call |
| `captureRuntimeInstance`, `getRuntimeKey` from `@/lib/runtime-switch` | the same import, which `nsh.json` aliases to `src/state/runtime-switch.ts`: the stale-runtime checks are NSH's runtime generation |

Kept: every guard (outage, mobile comment open, draft switched while waiting, large paste offer, pending attachments and held attachment saves, slash and guest commands handed to submit, missing folder, runtime change at each await), the model and agent pick settlement, the restore of text, attachments, inline comments, synthetic parts and references when queueing fails, the focus after queueing (desktop) and after taking a message to edit (next task).

## Not ported, and what a user sees

- Nothing the hook does itself. The focus calls go to `composerRef`, whose handle the ported `useComposerEditorState` defines.
- Imports not yet admitted by `shared-modules.json` (`tools/shared-ts/check-imports.ts` rejects them until the sweep proves them): `components/connection/connectionRecovery`, `stores/messageQueueStore`, `stores/messageQueueAttachments`, `stores/useSessionGoalArmStore`, `sync/selection-store`, `sync/session-selection`, `sync/user-message-resume`, `sync/model-attachment-paths`, `sync/input-store`, `stores/useInlineCommentDraftStore`, `stores/useSnippetsStore`, `lib/chatDraftPersistence`, `lib/messages/contextParts`, `lib/attachmentIdentity`, `lib/received-pages/link`, `components/chat/lib/runningActionsNote`, `components/chat/composer/sessionReferences`, `components/chat/composer/submit/buildOutgoingMessage`, `components/chat/sharePages/received/takeShareLink`, `components/chat/composer/input/composerMentionTokens`, `recordLinkedReferences`, `saveAttachmentsHeldForSend`.

## Tests

`tests/ported/components/chat/composer/input/useComposerQueueActions.test.tsx` with its `-app.tsx`: packages/ui's five cases (an outage neither waits nor queues; queueing after the files are read; nothing queued after a session switch during the read; editing keeps the draft and appends the queued text; an empty draft takes the queued text). The hook is hosted by `useHook` with the same dependencies instead of react-dom on a stub DOM; the app shows the queue, the wait count, the composer text and a count of finished calls, which the test waits on instead of draining microtasks.

## Importers in packages/ui

- `components/chat/composer/input/useComposerRows.tsx`, `useComposerSending.ts`, `useComposerSendActions.ts`
- `components/chat/composer/input/useComposerSubmission.ts` (ported here, type import), `createComposerKeyHandler.ts` (type import)

## Lifted for check-imports

These packages/ui reads reach the sync layer's per-event modules (`tools/shared-ts/check-imports.ts`), so the hook takes them from its host instead of importing them; the types stay `import type`. The NSH app passes native counterparts, a test may pass packages/ui's own functions.

- `live.prepareUserMessageResume` (`sync/user-message-resume.ts`), `live.withRegisteredSharedPages`, `live.recordLinkedReferences`, `live.isSessionModelChosen`, `live.messages` (`lib/messages/contextParts.ts`, `submit/buildOutgoingMessage.ts`) and `live.messageQueue` (`useMessageQueueStore.getState()`'s `capturePendingQueueItem`, `getQueueForTarget`).
