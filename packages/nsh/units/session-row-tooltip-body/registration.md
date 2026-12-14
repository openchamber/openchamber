# session-row-tooltip-body registration

### packages/nsh/harness/Harness.tsx

```ts
import { SessionRowTooltipBodyFixture } from "./fixtures/session-row-tooltip-body";
  ["session-row-tooltip-body", SessionRowTooltipBodyFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionRowTooltipBodyFixture } from "./session-row-tooltip-body";
  ["session-row-tooltip-body", SessionRowTooltipBodyFixture],
```

### packages/nsh/src/ui/icons/names.json

```json
  "instance",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_instance from "./instance.svg";
  "instance": icon_instance,
```

### packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/SessionRowTooltipBody.tsx": {
      "module": "src/ui/session-row-tooltip-body.tsx",
      "exports": {
        "SessionRowTooltipBody": "SessionRowTooltipBody"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| session-row-tooltip-body | `components/session/sidebar/sessions/SessionRowTooltipBody.tsx` | `src/ui/session-row-tooltip-body.tsx` | The branch mark's tint (`oc-ref-tint`) is the PR state's token class for React's `var(--pr-…)` colours; another colour is not applied (an NSH view takes text colour from classes only). The updated time's `title` is its accessibility hint; the place marks are images named by React's `aria-label`. The place icons are `rowPlaceIcon`'s two names written out (`instance`, `server`). `dir="auto"` is dropped (NSH takes a text's direction from its first strong character). React has no tests of this component. |
```

## Lifted props

None.

## Needs from other units

- sidebar-ref-links: `SidebarRefLinks` (`items`, `directory`) and the `SidebarRefLink` type, which `SessionRefLine` is.
- guest-row-marks: `GuestRowMarkLines` (`marks`). A `testID` per line (React's `data-guest-mark-line`) would let the layout comparison reach each guest line; until then the guest state is compared by its texts.
