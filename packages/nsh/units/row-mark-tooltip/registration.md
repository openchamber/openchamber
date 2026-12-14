# row-mark-tooltip registration

## packages/nsh/harness/Harness.tsx

```tsx
import { RowMarkTooltipFixture } from "./fixtures/row-mark-tooltip";
```

```tsx
  ["row-mark-tooltip", RowMarkTooltipFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { RowMarkTooltipFixture } from "./row-mark-tooltip";
```

```ts
  ["row-mark-tooltip", RowMarkTooltipFixture],
```

## packages/nsh/ui-units.json

No line. `components/session/sidebar/sessions/RowMarkTooltip.tsx` already maps to `src/ui/sidebar-row-mark-tooltip.tsx` (`RowMarkTooltip` as `SidebarRowMarkTooltip`, hand-written with a `renderTrigger` contract). One React module maps to one NSH module, so the entry stays as it is. Units written against React's `{ label, children }` contract import `RowMarkTooltip` from `./row-mark-tooltip`.

## packages/nsh/DOCUMENTATION.md

```md
| Row mark tooltip | `session/sidebar/sessions/RowMarkTooltip.tsx` | `src/ui/row-mark-tooltip.tsx`: React's `{ label, children }` contract over `SidebarRowMarkTooltip`. The child mark is wrapped in one trigger view that carries the tooltip: the label opens above the mark 6 points away after the tooltip delay on hover, a long press on a phone or tablet opens it for 1.6 seconds, and keyboard focus inside a focusable child opens it on macOS and iOS | `TooltipTrigger asChild` (an NSH element cannot lend its props to a child, so the trigger is a wrapper view around the child; it has no box of its own beyond the child's) |
```

## Lifted props

None.

## Needs from importers

None. Both importers (`sidebar-conversation-row.tsx`, `collapsed-activity-indicator.tsx`) already pass `label` and the child mark.

## Needs from other units

None.
