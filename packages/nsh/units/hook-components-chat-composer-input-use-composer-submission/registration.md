# hook: components/chat/composer/input/useComposerSubmission

Port: `src/ported/components/chat/composer/input/useComposerSubmission.ts`. The export keeps its name, its `Dependencies` and its result (`handleSubmit`). The hook reads no DOM: it is packages/ui's code line for line, run under `useHook`, with only its imports moved.

## Replaced

| packages/ui | NSH |
|---|---|
| relative imports | `@/components/chat/...` for packages/ui modules; `./runComposerActionCommand` (value) and `./useComposerEditorState`, `./useComposerHistorySearchState` (types) from the other composer writer's ports; `./useComposerSelection`, `./useComposerSessionLifecycle`, `./useComposerQueueActions` (types) from this port |
| `toast` from `@/components/ui` (sonner, a JSX barrel) | `toast` from `src/ui/toast.ts`, NSH's toaster, with the same `error` and `info` calls and the stopped space toast's `action` (`label`, `onClick`) |
| `captureRuntimeInstance`, `getRuntimeKey` from `@/lib/runtime-switch` | the same import, aliased by `nsh.json` to `src/state/runtime-switch.ts` |

Kept: every guard and stale-result check (outage, mobile comment open, unavailable machine, draft switched while waiting, large paste offer, pending and held attachments, btw creation in flight, first send pending, parallel run, auth expiry, missing folder, guest commands, stopped space with start-and-send, missing model, space model refusal, held model changed, auto review queueing, open permissions and forms, local action commands, runtime change at each await), magic prompt commands, the btw fork, queued message take and restore on failure, linked reference recording, tracker notification, the blur on phones and the focus on desktop after sending.

## Not ported, and what a user sees

- Toasts raised inside packages/ui helpers this hook calls go through packages/ui's sonner `toast`, which no NSH view renders: `refuseSpaceModel` (a space that does not offer the model), `saveAttachmentsHeldForSend` (an attachment that could not be saved before sending; the queue port calls it too) and `handleComposerSendFailure` (a failed send). In NSH the send still stops or restores the draft as in React, but the message explaining why does not appear. Closing it means pointing packages/ui's `components/ui/toast` at `src/ui/toast.ts` (an `nsh.json` alias) or porting those helpers; neither is this module's.
- The focus and blur calls go to `composerRef`, whose handle the ported `useComposerEditorState` defines.
- Imports not yet admitted by `shared-modules.json` (`tools/shared-ts/check-imports.ts` rejects them until the sweep proves them): `components/connection/connectionRecovery`, `stores/messageQueueStore`, `stores/messageQueueAttachments`, `stores/useHeldQueuedSendStore`, `lib/attachmentIdentity`, `lib/modelEfforts`, `sync/selection-store`, `sync/session-selection`, `sync/input-store`, `sync/session-actions`, `stores/useInlineCommentDraftStore`, `stores/useSnippetsStore`, `lib/magicPrompts`, `lib/chatDraftPersistence`, `lib/btw`, `lib/desktop`, `lib/trackers/sessionStatus`, `lib/trackers/matchTrackerUrl`, `lib/guests/run-command`, `lib/runtime-auth-expiry`, `lib/unconfirmedSends`, `lib/spaces/space-model-access`, `lib/locations/nodes-store`, `lib/spaces/space-repair`, `lib/spaces/space-send`, `hooks/useSendWhenSpaceReady`, `components/chat/lib/runningActionsNote`, `components/chat/composer/submit/buildOutgoingMessage`, `components/chat/composer/state/machineTargetOptions`, `components/chat/sharePages/received/takeShareLink`, `components/chat/inputHistory`, and the input helpers `refuseSpaceModel`, `composerMentionTokens`, `recordLinkedReferences`, `handleComposerSendFailure`, `saveAttachmentsHeldForSend`.

## Tests

None ported: packages/ui has no test of this hook (its helpers have their own: `handleComposerSendFailure.test.ts`, `submit/__tests__/*`, which run against the shared modules). Hosting `handleSubmit` needs the session UI, selection, input, btw, nodes, auth and snippets stores and the sync bridge; it belongs to the ported `ChatInput` screen's tests.

## Importers in packages/ui

- `components/chat/composer/input/useComposerSending.ts`
- `components/chat/composer/input/useComposerExternalSubmits.ts` (type import), `createComposerKeyHandler.ts` (type import)

## Lifted for check-imports

These packages/ui reads reach the sync layer's per-event modules (`tools/shared-ts/check-imports.ts`), so the hook takes them from its host instead of importing them; the types stay `import type`. The NSH app passes native counterparts, a test may pass packages/ui's own functions.

- `live.sessionActions` (`sync/session-actions.ts`), `live.btw` (`lib/btw.ts`), `live.withRegisteredSharedPages` (`sharePages/received/takeShareLink.ts`), `live.recordLinkedReferences`, `live.isSessionModelChosen` (`sync/session-selection.ts`), `live.messages` (`submit/buildOutgoingMessage.ts`) and `live.isServerOwnedMessageQueue` (`stores/messageQueueStore.ts`).
