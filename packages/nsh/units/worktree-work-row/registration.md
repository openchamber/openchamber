# worktree-work-row registration

## packages/nsh/harness/Harness.tsx

```
import { WorktreeWorkRowFixture, worktreeWorkRowExtraFixtures } from "./fixtures/worktree-work-row";
  ["worktree-work-row", WorktreeWorkRowFixture],
  ...worktreeWorkRowExtraFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { WorktreeWorkRowFixture, worktreeWorkRowExtraFixtures } from "./worktree-work-row";
  ["worktree-work-row", WorktreeWorkRowFixture],
  ...worktreeWorkRowExtraFixtures,
```

## packages/nsh/src/ui/icons/names.json

```
  "alert",
  "chat-check",
  "edit",
  "instance",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_alert from "./alert.svg";
import icon_chat_check from "./chat-check.svg";
import icon_edit from "./edit.svg";
import icon_instance from "./instance.svg";
  "alert": icon_alert,
  "chat-check": icon_chat_check,
  "edit": icon_edit,
  "instance": icon_instance,
```

## packages/nsh/theme/derived.json

The selected row uses `bg-oc-selected`; the token's line is in `units/session-row-rename/registration.md` (`"oc-selected": { "over": ["var(--interactive-selection)", "var(--oc-chat-background)"] }`). Add it once.

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/works/WorktreeWorkRow.tsx": {
      "module": "src/ui/worktree-work-row.tsx",
      "exports": {
        "WorktreeWorkRow": "WorktreeWorkRow"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Worktree work row | `session/sidebar/works/WorktreeWorkRow.tsx`, `sessionTreeGeometry.ts`, `lib/surfaces/modes.ts` (shared) | `src/ui/worktree-work-row.tsx` on the ported context and dropdown menus (one slot set: NSH's context menu items are the dropdown's), input, spinner, tooltips and its fifteen dependency units: tree and detailed rows, the mark / chevron slot that swaps on hover, the lead avatar, the label coloured by activity, pinned / missing / space / machine marks, the PR or issue mark that opens its tracker item, guest marks, the hover actions (track, archive with Shift, new chat, the menu), rename in place (double click, Return, Escape), the work menu (track, rename, read state, pin, lead appearance, take over, folders, space items, archive, delete), the tooltip with project, branch, space, machine, links and marks | Everything the row reads from `useWorktreeWork` and the stores and modules around it (`useShiftKeyHeld`, `useZoneProjectNames`, `useWorkRowGuestMarks`, the session folders store with `requestNewFolder`, `sessionEvents.requestDelete`, `openTrackerItem`, `openGuestUrl` / `openGuestSurface`) is not admitted: lifted props. Named Tailwind groups (`group/work`, `group-has-[:focus-visible]`) are NSH's `group-hover` / `group-focus-within`. `--oc-actions-reserve` / `oc-actions-mask` (the title fading under the hover actions) are not ported. The menu button shows only with `alwaysShowActions`, as `pointer-fine:hidden` hides it under a mouse. The fixture's `work` is what `useWorktreeWork` gives a worktree group with no sessions in empty stores |
```

## Lifted props

- `work?: WorktreeWork` — `useWorktreeWork({ group, projectId, collapsed, onNavigate })` (`./useWorktreeWork`, not admitted: it reads a dozen stores and sync hooks). Absent: nothing is drawn.
- `shiftKeyHeld?: boolean` — `useShiftKeyHeld()`. Absent: not held.
- `zoneProjectNames?: boolean` — `useZoneProjectNames()`. Absent: false.
- `guestMarks?: RowGuestMark[]` — `useWorkRowGuestMarks(...)`. Absent: none.
- `folders?: { list, currentFolderId, moveToFolder, newFolder }` — `useSessionFoldersStore`, `requestNewFolder`, `worktreeFolderMemberId`, `normalizePath`, `formatDirectoryName`. Absent: no folder submenu (as when the row cannot be filed).
- `openTrackerItem?: (url, directory) => void` — `useOpenTrackerItem()`. Absent: the ref mark does nothing.
- `openGuestUrl?: (url) => void`, `openGuestSurface?: (request) => void` — `lib/guests/open-url`, `lib/guests/open-surface` (with `resolveEffectiveDirectory`). Absent: a guest mark opens nothing.
- `requestDelete?: (request) => void` — `sessionEvents.requestDelete`. Absent: delete does nothing.

## Needs from other units

React's names and props for each, `className` as `class`:

- `pin-to-menu`: `PinToMenu` (`slots`, `current`, `onPin`, `onUnpin`). NSH's slots are `{ Item, Separator, Sub }`: there is no `SubTrigger` / `SubContent`; `Sub` takes `label` and the items as children.
- `take-over-worktree-item`: `TakeOverWorktreeItem` (`path`, `Item`).
- `lead-avatar-icon`: `LeadAvatarIcon` (`sessionId`, `avatar`, `class`).
- `hand-to-lead-menu`: `LeadAppearanceMenuItem` (`session`, `avatar`, `Item`).
- `file-tree-row-parts`: `FileTreeChevron` (`expanded`).
- `session-read-menu-item`: `SessionReadShortcut`.
- `directory-action-indicator` (W4): `DirectoryActionIndicator` (`directory`).
- `collapsed-activity-indicator`: `CollapsedActivityIndicator` (`state`).
- `session-activity-duration`: `SessionActivityDuration` (`sessionId`, `running`, `class`).
- `sidebar-ref-links`: `SidebarRefLinks` (`items`, `directory`).
- `guest-row-marks`: `GuestRowMarks` (`marks`, `onOpen`), `GuestRowMarkLines` (`marks`). Behavior tests use the controls' accessible names; the fixture interaction format needs the dependency to expose per-mark test IDs before it can replay those presses on both renderers.
- `session-timeline-row-body`: `TimelineProjectIcon` (`project`, `label`), `TimelineProjectName` (`project`, `fallback`, `separated`).
- `space-actions`: `SpaceMenuItems` (`spaceId`, `slots`).
- `space-status`: `SpaceStatusMark`, `SpaceStatusLines` (`spaceId`).
- `machine-status`: `MachineStatusMark`, `MachineStatusLines` (`nodeId`).

## Interaction coverage

The row's Open and expand/collapse targets are buttons. Enter and Space activate them, and collapse changes the accessible expanded state. The Rename command focuses and selects the title; Return or Save submits it, and Escape or Cancel discards it. The row and disclosure sit in the tab order at rest; hovering reveals the disclosure and action strip. The action strip cannot track an unreachable machine, and New chat is absent there. The row's context click and its double click to rename have no dedicated replay step in the fixture format.

`WorktreeWorkRow.marks.test.tsx` maps to the mark visibility, per-mark URL and panel payload, folder scope transition, and both compact and detailed machine naming assertions in the NSH tests.
