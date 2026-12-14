# mobile-work-rows registration

## packages/nsh/harness/Harness.tsx

```
import { MobileWorktreeRowFixture } from "./fixtures/mobile-work-rows";
  ["mobile-work-rows", MobileWorktreeRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { MobileWorktreeRowFixture } from "./mobile-work-rows";
  ["mobile-work-rows", MobileWorktreeRowFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "alert",
  "attachment-2",
  "chat-check",
  "edit",
  "instance",
  "unpin",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_alert from "./alert.svg";
import icon_attachment_2 from "./attachment-2.svg";
import icon_chat_check from "./chat-check.svg";
import icon_edit from "./edit.svg";
import icon_instance from "./instance.svg";
import icon_unpin from "./unpin.svg";
  "alert": icon_alert,
  "attachment-2": icon_attachment_2,
  "chat-check": icon_chat_check,
  "edit": icon_edit,
  "instance": icon_instance,
  "unpin": icon_unpin,
```

## packages/nsh/ui-units.json

```json
    "apps/mobileSidebar/MobileWorkRows.tsx": {
      "module": "src/ui/mobile-work-rows.tsx",
      "exports": {
        "MobileWorktreeRow": "MobileWorktreeRow",
        "MobileRunRow": "MobileRunRow",
        "MobileDraftRow": "MobileDraftRow"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Mobile work rows | `apps/mobileSidebar/MobileWorkRows.tsx` | `src/ui/mobile-work-rows.tsx` | Worktree, run and draft rows keep the shared disclosure, context menu, swipe actions and rename field. The native sidebar passes the resolved work, project and status data and owns row selection, reveal and rename state. |
```

## Lifted props

- `work` carries the fields and actions from `useWorktreeWork`, `useRunWork` or `useSessionDraftRow`. An absent worktree result displays the group label and location from the row; an absent run result has no work status. A draft needs its computed label and actions.
- `revealed`, `renaming`, `onRevealedChange`, `onStartRename` and `onStopRename` carry the row-scoped results and actions of `mobileSidebarState`. Omitted flags are closed; the host must keep a single revealed or renaming row.
- `mixedProject`, `projectIcon`, `showProjectName`, `branch` and `inPinnedZone` carry the mixed project lookup, configured project icon, `useZoneProjectNames`, `useGitBranchLabel` and pinned-zone result. Missing metadata does not add a project, branch or pin override.
- `guestMarks`, `refMark`, `branchColor`, `activityState`, `duration`, `shownLeadAvatar`, `providerLogos`, `spaceStatus`, `machineStatus` and `takeOver` carry results from the guest, refs, activity, avatar, provider, space, machine and take-over selectors. The child units consume their own admitted props. `refMark` contains the priority PR or issue computed by the caller.
- `onPinWork`, `onLeadAppearance`, `onOpenSpaceActions` and `requestWorktreeDelete` are the host actions from `sectionActions`, `leadAppearanceRequest`, `spaces-store` and the mobile sidebar provider. The worktree delete passes the project ID, project directory and exact worktree record.

## Evidence and remaining integration

Both fixtures use the same real sidebar row records. The React fixture uses the actual mobile sidebar components and seeds their project, draft, selection, row swipe and removal stores. State-specific fixtures include both rename fields and selected rows, which cannot all be active in one sidebar. Native tests assert worktree open and toggle targets, run disclosure and cancel, draft attachment state, and that revealing actions suppresses the first open or allows discarding the exact draft. No React test directly targets `MobileWorkRows.tsx`.

Live reference chips, guest marks, lead and duration data, work completion, pinning, and native context-menu positioning need the integrated sidebar and mapped child units. The directory action mark is imported by directory; its resolved activity inputs need to be supplied if the admitted unit requires them.

