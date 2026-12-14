# session-actions-menu-items registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SessionActionsMenuItemsFixture } from "./fixtures/session-actions-menu-items";
```

```tsx
  ["session-actions-menu-items", SessionActionsMenuItemsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionActionsMenuItemsFixture } from "./session-actions-menu-items";
```

```ts
  ["session-actions-menu-items", SessionActionsMenuItemsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/SessionActionsMenuItems.tsx": {
      "module": "src/ui/session-actions-menu-items.tsx",
      "exports": {
        "SessionActionsMenuItems": "SessionActionsMenuItems"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "download",
  "fire",
  "fire-fill",
  "folder-received",
  "folder-shared",
  "inbox-archive",
  "inbox-unarchive",
  "pencil-ai",
  "picture-in-picture-2",
  "user",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_download from "./download.svg";
import icon_fire from "./fire.svg";
import icon_fire_fill from "./fire-fill.svg";
import icon_folder_received from "./folder-received.svg";
import icon_folder_shared from "./folder-shared.svg";
import icon_inbox_archive from "./inbox-archive.svg";
import icon_inbox_unarchive from "./inbox-unarchive.svg";
import icon_pencil_ai from "./pencil-ai.svg";
import icon_picture_in_picture_2 from "./picture-in-picture-2.svg";
import icon_user from "./user.svg";
```

```ts
  "download": icon_download,
  "fire": icon_fire,
  "fire-fill": icon_fire_fill,
  "folder-received": icon_folder_received,
  "folder-shared": icon_folder_shared,
  "inbox-archive": icon_inbox_archive,
  "inbox-unarchive": icon_inbox_unarchive,
  "pencil-ai": icon_pencil_ai,
  "picture-in-picture-2": icon_picture_in_picture_2,
  "user": icon_user,
```

### packages/nsh/DOCUMENTATION.md

```md
| Session actions menu items | `session/sidebar/sessions/SessionActionsMenuItems.tsx` | `src/ui/session-actions-menu-items.tsx`: the session's menu through the menu slots: open in (side panel, the mini chat window when the host offers it, the run overview of a live multi-run), rename (with its shortcut for the current session) and AI rename, track or mark done (or the blocked-by-pin item), take over an operator child, make or stop a lead with its appearance and hand-to-lead, pin to a list, move to a folder, mark read, keep warm, move to another project, a worktree or a machine, export (Markdown and the guests' actions), copy the session ID, archive or restore, delete; the machine-unavailable reason greys the items | VS Code (`isVSCodeRuntime`, the editor's session tabs) is never true in NSH. The values and actions of the modules packages/ui does not share come in as props, the folder and worktree submenus as ready lists (registration.md). Copying the ID uses NSH's `Clipboard`. A modal menu shows one state at a time: the fixture draws the state `host.params.state` names (`?state=` on the React page) |
```

## Lifted props

- `machineActionUnavailable?: string | null`: `useMachineActionUnavailable(directory)` (`works/useMachineActionUnavailable.ts`).
- `shortcuts?: { rename, archive }`: `formatShortcutForDisplay(getEffectiveShortcutCombo(...))` for `rename_current_session` and `archive_current_session` (`lib/shortcuts`).
- `isStreaming?`: `useSessionTurnActivity(session.id) !== null` (`sync/global-session-status`).
- `isMovingToWorktree?`: `useIsSessionWorktreeMovePending` (`lib/worktrees/sessionWorktreeMove`).
- `inLiveRun?`: `useMultiRunMemberIds(session.id).length > 0` (`lib/multirun/useMultiRuns`); the run key is `getMultiRunIdentity` (shared).
- `warming?: { enabled, warmed, setWarm }`: `useSessionWarmingStore`, `useSessionWarmUntil`.
- `directoryTraits?: { warming, isolated }`: `traitsOf(directory)` (`lib/locations/traits`).
- `canMoveToMachine?` and `machineMove?: { directory, source, projectLabel }`: `useHasPairedMachines`, `useIsGitRepo`, `movedToOf`, `nodeIdOfLocation`, the project's label.
- `worktreeMenu?`: what `startWorktreeLoad`, `getSessionWorktreeMenuState`, `canShowSessionWorktreeMenu`, `getSessionWorktreeMenuDisabled` and `requestSessionTreeMove` give React: `{ disabled, targets: [{ path, label, primary, current, disabled, move }], loadFailed, showNewWorktreeAction, onOpenChange, moveToNew }`. React's `startWorktreeLoad` prop is folded into it.
- `folderMenu?`: the folder submenu `useSessionFoldersStore`, `getWorkFolderScope`, `machineCheckoutScopesOf`, `requestNewFolder` compute: `{ entries: [{ key, name, current, select }], canCreate, create, removeCurrent }`.
- `guestActions?`: `guestSessionActions(useGuestActions(...))` with `runGuestSessionAction` bound as `run`.
- `pinList?` and `setSessionPinList?`: `getSessionPinList(session)` (`lib/sessionPins`) and `setSessionPinList` (`sync/session-pins`).
- `setSessionLead?`: `sync/session-lead`. `takeOverSession?`: `sync/session-take-over`.
- `openSessionInSidePanel?`: `components/session/sessionSidePanel`. `openMiniChatWindow?`: the desktop's mini chat window (`invokeDesktop`), offered only when given.

## Needs from other units

- `session-menu-slots` (`./session-menu-slots`): `SessionMenuSlots` and `dropdownSessionMenuSlots`, whose `Item` takes NSH's menu item props (`onSelect`, `disabled`, `variant`, `class`, `testID`, `accessibilityLabel`, children), `Sub` `onOpenChange`, `SubTrigger` `disabled`/`testID`, `SubContent` `class`.
- `session-ai-rename-menu-item`, `session-read-menu-item` (`sessionId`, `Item`, `showShortcut`), `track-blocked-by-pin-item`, `hand-to-lead-menu` (`HandToLeadMenu`, `LeadAppearanceMenuItem`), `pin-to-menu` (`slots`, `current`, `onPin`, `onUnpin`), `session-machine-move-items`, `guest-rail-icon` (`GuestIcon` with `icon`, `iconSrc`, `class`): React's props.
