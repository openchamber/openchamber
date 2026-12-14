# mobile-row-parts registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MobileRowChevronFixture } from "./fixtures/mobile-row-parts";
```

```tsx
  ["mobile-row-parts", MobileRowChevronFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileRowChevronFixture } from "./mobile-row-parts";
```

```ts
  ["mobile-row-parts", MobileRowChevronFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/mobileSidebar/mobileRowParts.tsx": {
      "module": "src/ui/mobile-row-parts.tsx",
      "exports": {
        "MOBILE_ACTIVE_ROW_CLASS": "MOBILE_ACTIVE_ROW_CLASS",
        "MOBILE_ACTIVE_TITLE_CLASS": "MOBILE_ACTIVE_TITLE_CLASS",
        "MobileRowChevron": "MobileRowChevron",
        "MobileSlotChevron": "MobileSlotChevron",
        "MobileTwoLineLayout": "MobileTwoLineLayout",
        "MobileSwipeAction": "MobileSwipeAction",
        "MobileShowControl": "MobileShowControl"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

No new icons.

## packages/nsh/DOCUMENTATION.md

```md
| Mobile row parts | `apps/mobileSidebar/mobileRowParts.tsx` | `src/ui/mobile-row-parts.tsx`: the row chevron (session, work group, run; named and expanded per kind), the chevron slot, the two-line row layout (a button when selectable, the chevron in the indent, the second line's end), the swipe actions (default, success, destructive, armed, disabled; focusable only when revealed), show more and fewer with the hidden sessions' activity | `MOBILE_ACTIVE_ROW_CLASS` is a selection fill (`bg-interactive-selection`): React paints it as a 100vmax inset shadow so the row keeps its own background, which NSH draws as the fill; `touch-action: manipulation` and the zero touch floor have no counterpart |
```

## Lifted props

None.

## Needs from other units

- `file-tree-row-parts`: `FileTreeChevron` with React's `expanded`.
- `collapsed-activity-indicator`: `CollapsedSessionActivityIndicator` with React's `nodes`.
