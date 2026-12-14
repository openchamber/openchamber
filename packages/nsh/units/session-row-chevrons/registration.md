# session-row-chevrons registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionRowChevronsFixture } from "./fixtures/session-row-chevrons";
```

```tsx
  ["session-row-chevrons", SessionRowChevronsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionRowChevronsFixture } from "./session-row-chevrons";
```

```ts
  ["session-row-chevrons", SessionRowChevronsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/SessionRowChevrons.tsx": {
      "module": "src/ui/session-row-chevrons.tsx",
      "exports": {
        "SessionTreeChevron": "SessionTreeChevron",
        "SessionLeadToggle": "SessionLeadToggle",
        "SessionLeadSlot": "SessionLeadSlot"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Session row chevrons | `session/sidebar/sessions/SessionRowChevrons.tsx` | `src/ui/session-row-chevrons.tsx`: `SessionTreeChevron` and `SessionLeadToggle` (buttons named Expand or Collapse subsessions with their expanded state, one toggle per press, Enter and Space through NSH's native press) and `SessionLeadSlot` (the lead mark named Lead, and the chevron that takes its place on the row's hover or focus unless the actions always show) | `event.stopPropagation()` and `blur()` after a click have no counterpart: an NSH press does not reach the row behind it and leaves no focus ring after a pointer press. `group-has-[:focus-visible]` is `group-focus-within` (no `:has()` in NSH). The mobile `.oc-row-lead-toggle` hit area is not ported |
```

## Lifted props

None.

## Needs from other units

- `file-tree-row-parts` (`./file-tree-row-parts`): `FileTreeChevron` with `expanded`.
- `lead-avatar-icon` (`./lead-avatar-icon`): `LeadAvatarIcon` with `sessionId`, `avatar`, `class`, `role` and `accessibilityLabel` (React passes `role="img"`, `aria-label`, `aria-hidden={false}`).
