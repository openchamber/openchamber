### packages/nsh/harness/Harness.tsx

```tsx
import { GuestRowMarksFixture } from "./fixtures/guest-row-marks";
  ["guest-row-marks", GuestRowMarksFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { GuestRowMarksFixture } from "./guest-row-marks";
  ["guest-row-marks", GuestRowMarksFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/GuestRowMarks.tsx": {
      "module": "src/ui/guest-row-marks.tsx",
      "exports": {
        "GuestRowMarkIcon": "GuestRowMarkIcon",
        "GuestRowMarks": "GuestRowMarks",
        "GuestRowMarkLines": "GuestRowMarkLines"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```markdown
| Guest row marks | `session/sidebar/sessions/GuestRowMarks.tsx` | `src/ui/guest-row-marks.tsx`: toned glyphs, the first two marks inline, and every mark in the detail list | NSH owns pointer focus and key delivery; the landed tooltip does not dismiss on Escape and limits long press to phone and tablet idioms. Mark lookup, session selection and launching the extension panel or URL belong to the caller. |
```

### Lifted props

None. The caller already passes `mark`, `marks` and `onOpen`. `lib/guests/marks` supplies only the `RowGuestMark` type here; the compact strip has a fixed two-mark limit. The existing shared guest icon resolver and sprite supply the full configured icon set.

### Needs from other units

`RowMarkTooltip` is registered as `SidebarRowMarkTooltip` in `src/ui/sidebar-row-mark-tooltip.tsx`. It needs Escape dismissal and touch/pen long press based on the input event on devices with a desktop idiom. NSH `View` has no equivalent to preventing pointer-down focus while leaving a button in the Tab order or stopping the propagation of an observed key event.

### Behavior coverage

`GuestRowMarks.tsx` has no adjacent tests of its own. The mark assertions from `SessionNodeItem.marks.test.tsx` and `WorktreeWorkRow.marks.test.tsx` cover input order and the two-mark cap, actionable panel and URL marks, the passive image role, and the exact mark delivered once to `onOpen`. Store subscriptions, mark precedence, folder and space filtering, session selection, and the actual panel and URL launch stay with the row owners.

React's `data-guest-mark` and `data-guest-mark-line` attributes identify marks in the reference fixture. NSH uses the same guest IDs in the fixture's test IDs.
