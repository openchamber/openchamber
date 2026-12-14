# session-tree-guides registration

Taken from the wave 4 candidate: `def4653477` (states, React fixture, frozen React references), `68483df917` (the unit, NSH fixture, tests) and `2cf721abec` (guide geometry and disclosure input). Added here: the registration lines below and `interactions.json` (the steps behind the frozen `line-*` references; `line-tap` is a touch, covered by the behavior test).

### packages/nsh/harness/Harness.tsx

```tsx
import { SessionTreeGuidesFixture } from "./fixtures/session-tree-guides";
```

```tsx
  ["session-tree-guides", SessionTreeGuidesFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionTreeGuidesFixture } from "./session-tree-guides";
```

```ts
  ["session-tree-guides", SessionTreeGuidesFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/SessionTreeGuides.tsx": {
      "module": "src/ui/session-tree-guides.tsx",
      "exports": {
        "SessionTreeGuides": "SessionTreeGuides"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Session tree guides | `session/sidebar/sessions/SessionTreeGuides.tsx` | `src/ui/session-tree-guides.tsx`: per guide level a 1-point vertical line, or for the last child a corner (start and bottom border, 3-point radius) to the row's middle, `FILE_TREE_INDENT_PX` per level from the slot start, mirrored right to left, hidden from assistive technologies and not hit-testable | Nothing |
```

## Lifted props

None: `fileTreeRow` (`FILE_TREE_INDENT_PX`) and `sessionTreeGeometry` are admitted.
