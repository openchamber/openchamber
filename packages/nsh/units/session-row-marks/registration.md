# Session row marks

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionRowMarksFixture } from "./fixtures/session-row-marks";
  ["session-row-marks", SessionRowMarksFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { SessionRowMarksFixture } from "./session-row-marks";
  ["session-row-marks", SessionRowMarksFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/sessionRowMarks.tsx": {
      "module": "src/ui/session-row-marks.tsx",
      "exports": {
        "SessionGoalMark": "SessionGoalMark",
        "PinnedMark": "PinnedMark",
        "FolderGoneMark": "FolderGoneMark",
        "HubOwnedMark": "HubOwnedMark",
        "SessionActionSpinner": "SessionActionSpinner",
        "DoneHintMark": "DoneHintMark",
        "PendingRequestBadges": "PendingRequestBadges"
      },
      "hand": true
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "alert",
  "shield",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_alert from "./alert.svg";
import icon_shield from "./shield.svg";
  "alert": icon_alert,
  "shield": icon_shield,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Session row marks | `packages/ui/src/components/session/sidebar/sessions/sessionRowMarks.tsx` | `src/ui/session-row-marks.tsx`: goal, pin, missing folder, hub, action spinner, done hint and pending request marks | The caller supplies the missing-folder label and owns request selection. The request callback receives a native view ref. DOM event cancellation and the badge's DOM data attribute have no native equivalent. The shared native tooltip does not close on Escape. |
```

## Lifted props

- `FolderGoneMark.folderGoneLabel?: string | null` is the result of `useFolderGoneLabel.ts` from the React module's folder. The caller resolves presence, machine name and locale. An absent or empty label draws nothing, as React does when the folder is not known to be missing. `directory` stays in the props.

## Native behavior

- Enter, Space, and pointer activation go through the native button press, with `onOpen(kind, ViewRef)` in place of `onOpen(kind, HTMLElement)`. The ref belongs to the pressed badge and can measure the anchor. Without `onOpen`, the marks have no tab stop or press handler and the row receives the press.
- Pending buttons take the keyboard-visible hover fill. React's global focus rule clears the ring declared in the button classes. NSH dispatches a press to the nearest press target; it exposes no DOM-style pointer, click, double-click or key propagation cancellation.
- The action spinner keeps React's two labels on its hidden image. It is decorative in both accessibility trees.
- The module has no React test file of its own. The desktop and mobile row tests also cover choosing a session, revealing its request, and closing the drawer. Those actions belong to the parent rows. This unit tests the badge's kind and anchor, its independent activation, and the passive press reaching the row.

## Needs from other units

- The existing registry maps React's `RowMarkTooltip` to `SidebarRowMarkTooltip` in `src/ui/sidebar-row-mark-tooltip.tsx`. This port uses its `renderTrigger` binding. The shared tooltip owns hover, keyboard hints and the 600 ms long press / 1600 ms dismissal. Its long-press binding follows the native device idiom; it does not expose React's per-pointer touch/pen policy on desktop.
- `SidebarRowMarkTooltip` needs Escape dismissal while the hint is visible, even when its trigger has no focus. The native tooltip does not consume Escape, and the shared binding exposes neither visibility nor a dismiss action.
