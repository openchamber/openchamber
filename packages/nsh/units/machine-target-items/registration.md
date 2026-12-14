## packages/nsh/harness/Harness.tsx

```tsx
import { WorktreeCreateActionsFixture } from "./fixtures/machine-target-items";
  ["machine-target-items", WorktreeCreateActionsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorktreeCreateActionsFixture } from "./fixtures/machine-target-items";
  ["machine-target-items", WorktreeCreateActionsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/composer/ui/MachineTargetItems.tsx": {
      "module": "src/ui/machine-target-items.tsx",
      "exports": {
        "WorktreeCreateActions": "WorktreeCreateActions"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Machine target items | `packages/ui/src/components/chat/composer/ui/MachineTargetItems.tsx` | `src/ui/machine-target-items.tsx`: quick and optional custom worktree actions, with machine-specific accessible names | DOM button type and event cancellation are replaced by native press, touch and keyboard handling. The picker owns disabled or unavailable targets and the result of creating a worktree. |
```

## Lifted props

None. The port uses NSH's translation runtime for `useI18n`.
