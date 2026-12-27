# New-session draft screen

`DraftScreen({ onDirectoryChange?, exiting?, testID? })` is the phone layout's new-session draft: React's `DraftWelcome` (`components/chat/column/DraftWelcome.tsx`) with the draft's target selectors under it. On desktop the draft is drawn by the composer instead (`src/app/composer/ComposerHost.tsx` with `renderComposerForm`'s draft title, target row and starter chips), as React's `renderComposerForm` does.

## What it mounts

- `DraftWelcome` for the heading and the starter chips. The heading is React's `useDraftHeading` run through `useHook`, so it rotates through the same lines; the chips run React's `useDraftStarters` themselves (`src/ui/draft-preset-chips.tsx`).
- `DraftTargetSelectors` off the phone layout, fed by `draft-target.ts` (the projects and session UI stores, as React's `useDraftTarget` reads them).

## The draft's Session card

The desktop draft uses the same Session card as the chat column. The card reads a project draft's pending bootstrap directory, then its chosen directory, then the native session or project directory. A Chat draft passes no data directory and hides the Project section. Placement still reads `useEffectiveDirectory()`, the same directory the right context zone uses, so an open zone counts against the space available even in a Chat draft. The header hides its project metadata while the card is docked. A floating overlay leaves the metadata visible.

## The draft's target

- `openNewSessionDraft` alone decides the target, as in React: New chat without options opens on Chat unless the last draft was a project's, and a project's '+' opens on that project. After that only a pick in the draft changes it. The `directory` that a shell gives `ComposerHost` is a fallback for a draft without a folder of its own and is never written to the draft.
- With another machine paired, the draft has a machine button. `draft-target.ts` derives the machine from the draft's folder, as React's `useDraftTarget` does: the project list then holds that machine's projects, and a machine without the project opens the "Use on a machine" dialog. `draft-machines.ts` reads the machine's branch and worktrees while a draft is shown, and asks the server for the least busy machine. A machine that went away is named above the message field and Send is off until it is back or another place is picked.
- Typing into a Chats draft prepares its own folder through `prepareChatDraftDirectory`, as in React. The same folder is reused by the first send, including when preparation is still in progress. Draft replacement or a project pick releases the unsent folder. Send takes ownership after converting attachments so closing the draft cannot remove the folder the session takes. If session creation fails after the request starts, cleanup checks that the folder has no session on its original runtime. The shared Chats root still supplies the draft's model and agent defaults. The phone's starter chips go through `useInputStore.requestPresetSubmit` to the composer, as in React, so they start where a typed message would.
- Quick worktree uses the same Git creation and trust flow from the composer, palette and shortcut. NSH checks the initiating draft and its selected branch after the repository check and checks the target and request again after resolving the start folder. The checkout root remains the bootstrap target. The shared start-folder resolver supplies the directory for configuration, permission checks and session creation. Send can wait for a pending checkout; it reads the resolved catalog before capturing the model, agent and effort. If the original composer has closed or the target model catalog is unavailable, an already accepted send uses the session defaults in the new folder. A failed agent load leaves the session's agent at its default and preserves the selected target model and its supported effort.

## The composer's permission control

`src/app/composer/permission-control.ts` builds the footer's permission control as React's `useComposerControls` does:

- In the draft it is interactive. The mode is `newSessionDraft.permissionMode`, else the Settings default (`permissionDefaultMode`), shown through `displayedPermissionMode` with the safety net's availability and the enterprise policy's modes. A press, or the `toggle_permission_auto_accept` shortcut, cycles it with React's `cyclePermissionMode` into `setDraftPermissionMode`.
- The lock is React's `usePermissionModesLock` on the composer's resolved session directory, or a Chats draft's prepared folder or the chats root. A locked control shows Ask and its lock label; a press refreshes the lock and cycles once it is gone, while the same draft and directory still own the control (`handleLockedPermissionModeClick`).
- The session the draft starts gets the mode React sets on it after `createSession` (`permissionModeForNewSession`, then `withSessionPermissionMode`). `ComposerHost` captures the draft's metadata at send time and creates the session through `opencodeClient.createSession`. It registers the directory with `Data.registerSession` before posting comments and sending the prompt, so attachment uploads and permissions address it correctly. Session creation and opening are separate because a send can finish after the user leaves its draft.
- Unsent text, attachments and comments stay with their runtime and folder across draft openings. When the same open draft changes folders, its unsent contents move with it and merge with the destination's saved contents. Each send reserves both its draft ID and original folder, so reopening the folder cannot start another send before recovery finishes. If a session was created, a failure restores that send's snapshot there. A send moves subsequent edits still in the original folder and opens the session only while it still owns the open draft. Edits carried to a different folder stay with that folder. If creation failed, the snapshot is merged back into the original folder without removing newer edits. A failed send restores the undelivered comments, or restores the accepted comments too when there is otherwise nothing to retry. An open session's send stays pending through composer remounts.
- An open session's control shows the session's mode from its metadata, walking its parents as React's permission store does. A press writes the next mode through `patchSessionMetadata`, as React's `usePermissionStore.setSessionMode` does, and shows it at once from `pending`. The control stream announces the new metadata to the listed row. An accepted mode stays shown until that row changes, so it also holds while the stream is down. The row is read when the write settles, not at the press, because an earlier press can be announced in between. Only the latest press is kept this way, because an earlier one can be answered last. The listed rows hold root sessions only, so a subagent's or a fork's mode comes from `useGlobalSessionsStore`, which receives the write's answer and the announcements.

## The composer's model picker and parallel run

`src/ui/model-controls.tsx` draws React's picker but takes its data as props, and a prop left out reads as "none": the composer once passed only the selection writes, so the live picker had no Favorites, Recent, "Run on several models" or "Add new provider". `src/app/composer/model-picker-host.ts` is the main composer's side of that contract, on packages/ui's own hooks:

- Sections: `useModelLists` with the hidden models of the active target (`useProviderModelVisibility`), `selectAutoReady` for the Auto row, `filterVisibleAgents` for the agents Tab cycles through.
- "Add new provider" is `useConnectProviderAction`: it opens Settings on Providers with the connect request set. The editor takes the focus back when the picker closes, except while Settings is open.
- Each row's effort is React's `resolveModelVariantSelection`, and an effort picked in the list is remembered with `rememberEffort`.
- Shortcut labels and the agent-cycling key come from the user's bindings; a two-chord or unbound binding cycles nothing, as React's event match does.
- "Give access" is React's `useSpaceModelPicker` action: it closes the picker and opens `useSpacesStore`'s access dialog for the provider that needs a grant. `src/app/spaces/space-access-dialog-host.tsx`, mounted by the test build's `AppRoot`, fills the ported dialog's props, so the row does what React's does.

`src/app/composer/parallel-run.ts` runs React's `useParallelComposer` for the desktop draft. "Run on several models" turns a project draft into a parallel run; from a session or a Chats draft it opens a project draft with the typed text (`openParallelComposer`). While it is active, Send, Enter and the starters launch the run and never send a plain prompt (`Composer`'s `interceptSend`, checked before the editor is emptied).

### Why a parallel launch borrows the input store's attachments

React's launch reads attachments from `useInputStore.attachedFiles`; NSH's editor owns them. The launch puts the editor's files there for its own duration and takes them out after. `holdsFiles` keeps the intake effect from pulling them back into the editor meanwhile; files another surface adds in that time are delivered after it.

### Why the parallel hook's text reaches the editor through a signal

`openParallelComposer` fills the text before the new draft's editor is ready, and React's hook writes it from an effect. The text waits in `pendingMessage` until there is an editor.

### Not wired

- The Auto row's live updates: the test build's `AppRoot` runs React's `useRoutingSync`, which loads the routing store at start and on a runtime change. Its `routing-updated` event comes over `lib/openchamberEvents.ts`, which opens no stream in NSH (no `EventSource`, not an Electron shell), so a change made elsewhere shows after the next start or a visit to the Routing settings.

## Unadmitted modules used

- `components/chat/useDraftHeading.ts` and what it reaches: `lib/easter-eggs/easterEggCopy.ts` (loads each locale's copy with a dynamic `import()`), `lib/easter-eggs/lines.ts`, `lib/i18n/useI18n.ts`. `src/app/composer/ComposerHost.tsx` uses it for the desktop draft title too.
- `components/chat/useDraftStarters.ts`, through `src/ui/draft-preset-chips.tsx` (its registration lists what that reaches).
- For the desktop draft's target row, `ComposerHost` uses `lib/shortcuts/bindings.ts` for shortcut labels and `lib/worktrees/pendingDraftWorktree.ts` for a send waiting on a pending worktree. The shell owns the shared setup trust dialog. `quick-worktree.ts` uses `lib/gitApi.ts`, `lib/worktreeSessionCreator.ts` (`createQuickWorktree`) and the pending worktree registry for the branch picker, shortcut and palette.
- For the permission control (above), `src/app/composer/permission-control.ts` uses `hooks/usePermissionModesLock.ts` and `stores/usePermissionHookStore.ts` (the lock and its refresh), `stores/useRoutingStore.ts` (`selectSafetyNetAvailable`), `stores/useEnterprisePolicyStore.ts` (`permissionModes`) and `lib/chatDirectoryRoots.ts` (`getChatsRoot`); `ComposerHost` uses `lib/locations/traits.ts` (`traitsOf`, whether the new session's directory is an isolated space).
- For a Chats send, `ComposerHost` uses `sync/session-ui-store.ts` (`prepareChatDraftDirectory`), `lib/chatDirectories.ts` (`captureChatDirectoryCleanup`) and `lib/opencode/client.ts` (`listSessions`), as described above.
- For the model picker and the parallel run (above): `components/chat/useConnectProviderAction.ts`, `hooks/useModelLists.ts`, `hooks/useProviderModelVisibility.ts`, `lib/modelEfforts.ts`, `lib/spaces/useSpaceModelPicker.ts`, `lib/spaces/space-model-offer.ts`, `stores/useAgentsStore.ts` (`filterVisibleAgents`), `components/chat/composer/parallel/useParallelComposer.ts`, `lib/multirun/openParallelComposer.ts`, `lib/worktrees/worktreeStatus.ts` (`getRootBranch`), and `stores/useModelPickerSectionsStore.ts` in `src/ui/model-picker-list.tsx`. For the access dialog they open: `components/session/spaces/spaceModelKeys.ts` and `spaceNetwork.ts` (its hooks), `lib/spaces/space-access.ts`, `spaces-api.ts` (`grantSpaceAccess`, `providerGrantOf`), `space-repair.ts` (`runSpaceAction`, `spaceMenuActionsOf`), `spaces-store.ts` (the dialog target and journey refresh) and `model-access.ts` in `src/app/spaces/space-access-dialog-host.tsx`.
