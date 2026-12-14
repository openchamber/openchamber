# session-row-pr-badge registration

### packages/nsh/harness/Harness.tsx

```ts
import { SessionRowPrBadgeFixture } from "./fixtures/session-row-pr-badge";
  ["session-row-pr-badge", SessionRowPrBadgeFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionRowPrBadgeFixture } from "./session-row-pr-badge";
  ["session-row-pr-badge", SessionRowPrBadgeFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/SessionRowPrBadge.tsx": {
      "module": "src/ui/session-row-pr-badge.tsx",
      "exports": {
        "SessionRowPrBadge": "SessionRowPrBadge"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| session-row-pr-badge | `components/session/sidebar/sessions/SessionRowPrBadge.tsx` | `src/ui/session-row-pr-badge.tsx` | The mark's tint (`oc-ref-tint` with `--oc-ref-tint`) is the PR state's token class for React's `var(--pr-…)` colours; a ref without a colour (a linked change with no state) keeps the muted text colour, as React. The extra count takes its own press, so a press on it opens nothing, as React's `data-ref-more` check. Not ported: the tooltip's 750 ms close delay (`SIDEBAR_REF_TOOLTIP_CLOSE_DELAY_MS`; NSH's tooltip has no close delay), the pointer and mouse down handlers that keep the row from taking the press (an NSH press goes to the innermost pressable), the modifier-click event `openTrackerItem` reads. The badge takes the keyboard focus with React's focus-visible ring and opens on Enter. React has no tests of this component. |
```

## Lifted props

- `openTrackerItem`: `useOpenTrackerItem()` (`components/sourceBoard/openTrackerItem`). Absent, a press does nothing.

## Needs from other units

- sidebar-ref-links: `SidebarRefLinks` (`items`, `directory`) and the `SidebarRefLink` type, which `SessionRefLine` is.
