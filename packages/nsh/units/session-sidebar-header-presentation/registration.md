# Session sidebar header presentation

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionSidebarActivityHeaderFixture } from "./fixtures/session-sidebar-header-presentation";
  ["session-sidebar-header-presentation", SessionSidebarActivityHeaderFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionSidebarActivityHeaderFixture } from "./session-sidebar-header-presentation";
  ["session-sidebar-header-presentation", SessionSidebarActivityHeaderFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessionSidebarHeaderPresentation.tsx": {
      "module": "src/ui/session-sidebar-header-presentation.tsx",
      "exports": {
        "SessionSidebarActivityHeader": "SessionSidebarActivityHeader",
        "SessionSidebarCaption": "SessionSidebarCaption",
        "SessionSidebarDateHeading": "SessionSidebarDateHeading"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Session sidebar header presentation | `session/sidebar/sessionSidebarHeaderPresentation.tsx` | `src/ui/session-sidebar-header-presentation.tsx`: activity headers, captions and timeline date headings | The containing row owns drag because NSH has no `data-row-drag` DOM marker. The containing sidebar supplies the add-project action. A native tooltip closes as the pointer leaves its trigger, even if the pointer moves to the tooltip. No component-local React tests. |
```

The existing `add`, `arrow-down-s` and `arrow-right-s` SVGs and theme tokens need no registration.

## Lifted props

| Prop | Source and default |
|---|---|
| `requestDirectoryDialog` | `lib/sessionEvents.ts` sends the directory request to a subscriber. The owning sidebar supplies that dispatch; without a subscriber there is no action. |
| `addProjectShortcut` | `lib/shortcuts/index.ts` formats the effective `add_project` shortcut using the current `stores/useUIStore.ts` override. The unit uses the stock platform display when omitted. An empty string means unassigned and hides the shortcut. |
| `formattedTimelineDate` | `session/sidebar/timelineDates.ts` formats a date outside Today and Yesterday. A caller may supply that result. Without it, the native locale formatter formats the stored calendar day in UTC, with the year shown only for dates from a different year. |

## Tooltip states

The shared fixture rows start closed. `interactions.json` opens the real tooltip by hover or focus, then tests Escape and activation separately. The React fixture feeds real bindings into `useUIStore` on entry to a row; the native fixture passes their display values. The interaction with an assigned shortcut checks `F8` before activation closes the tooltip. The label-only interactions leave the popup on screen for layout comparison. The interaction format has no long press, so the headless test drives the raw touch events and clock.

## Needs from other units

`TooltipLabelWithShortcut` has no test ID for its shortcut text. The legacy unit dump combines the popup's label and shortcut into one string in React, while NSH reports the two text views separately. The assigned shortcut is checked in the behavior test; the open popup's geometry is compared in the label-only states.

`TooltipContent` uses the native tooltip, which does not keep the popup open when the pointer leaves the trigger for the popup itself. React's Base UI tooltip can keep it open there.
