# Guest approval dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { GuestApprovalDialogFixture, guestApprovalDialogFixtures } from "./fixtures/guest-approval-dialog";
  ["guest-approval-dialog", GuestApprovalDialogFixture],
  ...guestApprovalDialogFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { GuestApprovalDialogFixture, guestApprovalDialogFixtures } from "./guest-approval-dialog";
  ["guest-approval-dialog", GuestApprovalDialogFixture],
  ...guestApprovalDialogFixtures,
```

## packages/nsh/ui-units.json

```json
    "components/sections/extensions/GuestApprovalDialog.tsx": {
      "module": "src/ui/guest-approval-dialog.tsx",
      "exports": {
        "GuestApprovalDialog": "GuestApprovalDialog"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "chat-1",
  "file-list-2",
  "flag",
  "hard-drive-2",
  "link",
  "shield-check",
  "sparkling",
  "terminal",
  "timer",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_chat_1 from "./chat-1.svg";
import icon_file_list_2 from "./file-list-2.svg";
import icon_flag from "./flag.svg";
import icon_hard_drive_2 from "./hard-drive-2.svg";
import icon_link from "./link.svg";
import icon_shield_check from "./shield-check.svg";
import icon_sparkling from "./sparkling.svg";
import icon_terminal from "./terminal.svg";
import icon_timer from "./timer.svg";
  "chat-1": icon_chat_1,
  "file-list-2": icon_file_list_2,
  "flag": icon_flag,
  "hard-drive-2": icon_hard_drive_2,
  "link": icon_link,
  "shield-check": icon_shield_check,
  "sparkling": icon_sparkling,
  "terminal": icon_terminal,
  "timer": icon_timer,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Guest approval dialog | `sections/extensions/GuestApprovalDialog.tsx` | `src/ui/guest-approval-dialog.tsx` | Native lists have no `listitem` role. The close label is accessibility metadata rather than a visually hidden text node. The host supplies the panel availability and sheet layout. |
```

## Lifted props

- `guestPanelOpensHere?: boolean` supplies the result of `guestPanelOpensHere(guest)` from `@/lib/guests/phone`. The default is `true`, the desktop result. On a phone, supply whether the guest has a phone-enabled panel. The attach action never consults this value.
- `sheet?: boolean` supplies the phone layout choice that React's shared dialog gets from `useDeviceInfo()` and `useTabletLayout()` in `@/lib/device`. The default is the centered desktop dialog.

## Needs from other units

- `DialogContent` does not accept a translated close label. This unit turns off its default close button and provides a translated button that respects `busy`.

## Fixture selection

Each state uses the window dimensions in `src/ui/guest-approval-dialog.states.ts`. The fixture mounts one modal at a time because the native backdrop and focus trap cover the window. Select the state by its registered fixture name or pass `state` as a host parameter on NSH and a query parameter in React. `guest-approval-dialog` opens the base state. Use a 390-point viewport for the phone states so React selects the sheet instead of tablet layout.
