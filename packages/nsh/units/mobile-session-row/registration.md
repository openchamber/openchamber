# Mobile session row

## packages/nsh/harness/Harness.tsx

```tsx
import { MobileSessionRowFixture } from "./fixtures/mobile-session-row";
  ["mobile-session-row", MobileSessionRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { MobileSessionRowFixture } from "./mobile-session-row";
  ["mobile-session-row", MobileSessionRowFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/mobileSidebar/MobileSessionRow.tsx": {
      "module": "src/ui/mobile-session-row.tsx",
      "exports": {
        "MobileSessionRow": "MobileSessionRow"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "alert",
  "edit",
  "instance",
  "linear",
  "record-circle",
  "unpin",
  "user",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_alert from "./alert.svg";
import icon_edit from "./edit.svg";
import icon_instance from "./instance.svg";
import icon_linear from "./linear.svg";
import icon_record_circle from "./record-circle.svg";
import icon_unpin from "./unpin.svg";
import icon_user from "./user.svg";
  "alert": icon_alert,
  "edit": icon_edit,
  "instance": icon_instance,
  "linear": icon_linear,
  "record-circle": icon_record_circle,
  "unpin": icon_unpin,
  "user": icon_user,
```

## packages/nsh/DOCUMENTATION.md

```md
| Mobile session row | `apps/mobileSidebar/MobileSessionRow.tsx` | `src/ui/mobile-session-row.tsx`: compact and detailed rows, independent blocking-request buttons, context menu, swipe actions and inline rename | Results and callbacks from modules outside the NSH shared graph are supplied by the row owner; see `units/mobile-session-row/registration.md` |
```

## Lifted props

| Prop | React owner |
|---|---|
| `close` | `useMobileSidebarActions` closes the drawer after selection. |
| `swipe`, `rowStore` | `useMobileRowSwipe` and `useMobileSidebarRowsStore` give the revealed, confirming and renaming states and transitions. |
| `sessionDirectory` | `getSessionDirectory` resolves the session's directory. |
| `machineActionUnavailable` | `useMachineActionUnavailable` supplies the translated reason that disables the menu actions and removes the swipe area. |
| `aiRename` | `useSessionAiRenameAction` supplies the pending flag, availability, hint and invocation. |
| `unread`, `markedUnread` | `useSessionUnread` and `useSessionMarkedUnread`. |
| `turnActivity`, `hasTurnDuration` | `useSessionTurnActivity` and `useHasSessionTurnDuration`. |
| `pinned`, `pinnedInWork` | `useSessionPinnedStore` with `isSessionPinned`, and `useSessionDisplayStore`. |
| `pendingRequests` | `usePendingRequests` reports permission and form badges after filtering out visible child rows and reconciling directory-store coverage. |
| `openPendingRequest` | `findBlockingRequestTarget` and `openBlockingRequestTarget` resolve the requesting child and schedule waiting-page reveal before calling `openMobileSession`. |
| `showsOpenHiddenSession` | `useShowsOpenHiddenSession` identifies the parent representing a hidden current child. |
| `sessionsInWork`, `isChatDirectory` | `collectSessionWorkInWork` and `isChatDirectoryPath`. |
| `detailedContext`, `inPinnedZone`, `expansionKey` | `isMultiLineTimelineContext`, `isPinnedZoneRowKey` and `sessionExpansionKey` from the row model. |
| `zoneProjectNames`, `branch`, `refLines` | `useZoneProjectNames`, `useMachineBranch` with `resolveTooltipBranchLabel`, and `useSessionRefLines`. |
| `projectDirectoryName` | `formatDirectoryName` supplies the timeline project's display name when it has no explicit label. |
| `guestMarks`, `guestActions`, `runGuestAction` | `useSessionRowGuestMarks`, `guestSessionActions(useGuestActions(...))`, and `runGuestSessionAction` with message loading and failure reporting. |
| `opensGuestMarkPanelHere`, `openGuestMarkSurface` | The guest phone availability rule and the guest panel host's open result. |
| `folderGoneLabel` | `useFolderGoneLabel` passes the localized missing-folder label for unarchived rows. |
| `projectLeads`, `leadActions` | `useProjectLeads`, `setSessionLead`, `handSessionToLead`, `takeOverSession` and `openLeadAppearance`. |
| `sessionActions` | `mobileSessionActions` owns selection, title updates, pin and work changes and archival/deletion. |

## Needs from other units

- The swipe, badge and rename fixtures address controls through the dependency test ID prefixes (`action-*`, `request-*`, `rename-*`). Their dependency units must forward those IDs to the actual buttons and input. `MobileTwoLineLayout` places its nested button at `content-select`.
- `MobileProjectIcon` must forward `testID` to its visible glyph for the machine/project ordering assertion.
- `SessionActivityDuration` needs its session activity timestamps and recorded duration state. The row provides `sessionId` and `running` as React does. This dependency is absent from the writer base.
- Linked changes use `git-pull-request` from the existing registry. `record-circle` and `linear` register the linked issue glyphs.

## React test coverage

| React scenario | Native assertion |
|---|---|
| Spawned hidden child, no listed children | Permission button is present and the parent has no chevron. |
| Named machine, both row shapes | The `Machine: Studio` image and chevron are present, and `Studio` does not show as text. |
| Machine before project | Server icon x precedes project icon x. |
| A request settled offline | The reconnected directory-store coverage fixture no longer shows the permission button. |
| Expanded parent leaves listed children to report themselves | The listed-child and listed-review fixtures have no parent badge. The mixed fixture retains the hidden child's badge. |
| Permission badge opens the hidden child | The out-of-button permission control opens the exact child and directory once and closes the drawer. |
| Detailed badge reserves room and requests a waiting page | The question button sits on the second line outside the row button. Press records the child, directory, waiting-page reveal and drawer close. |
| Tap beside a badge opens the parent | The row opens the exact parent and directory. |
| Lead mark before title in both layouts | The named lead image precedes the title in both layouts. |
| Parent stands in for the open hidden child | The hidden ancestor uses the current-row title color and loses it when another session opens. |

`MobileSessionRow.test.tsx` also checks the paused folder message and trust button on `MobileStatusRow`, and three drawer-scroll cases for `findCurrentRowIndex`. Their assertions belong to the status-row and drawer-index units; the session row neither renders a folder status nor picks a scroll target.
