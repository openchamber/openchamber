## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileSessionStateBadgesFixture } from "./fixtures/mobile-session-state-badges";
  ["mobile-session-state-badges", MobileSessionStateBadgesFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { MobileSessionStateBadgesFixture } from "./mobile-session-state-badges";
  ["mobile-session-state-badges", MobileSessionStateBadgesFixture],
```

## `packages/nsh/ui-units.json`

```json
    "apps/MobileSessionStateBadges.tsx": {
      "module": "src/ui/mobile-session-state-badges.tsx",
      "exports": {
        "MobileSessionGoalGlyph": "MobileSessionGoalGlyph",
        "MobileSessionPendingBadges": "MobileSessionPendingBadges",
        "MobileSessionPendingBadgeButtons": "MobileSessionPendingBadgeButtons"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "shield",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_shield from "./shield.svg";
  "shield": icon_shield,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Mobile session state badges | `packages/ui/src/apps/MobileSessionStateBadges.tsx` | `src/ui/mobile-session-state-badges.tsx`: goal status glyph, pending indicators, and permission and question buttons | Native hit slop supplies the expanded touch targets. HTML `type`, `touch-action`, and `data-pending-request-badge` have no native equivalent; badges use native button activation and test IDs. No colocated React tests. The parent row still owns request lookup and session navigation. |
```

## Lifted props

None. The React props already supply the session, pending flags, and request callback.
