## `packages/nsh/harness/Harness.tsx`

```tsx
import { GitOperationStatusFixture } from "./fixtures/git-operation-status";
  ["git-operation-status", GitOperationStatusFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { GitOperationStatusFixture } from "./git-operation-status";
  ["git-operation-status", GitOperationStatusFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/git/GitOperationStatus.tsx": {
      "module": "src/ui/git-operation-status.tsx",
      "exports": {
        "GitOperationStatus": "GitOperationStatus"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Git operation status | `views/git/GitOperationStatus.tsx` | `src/ui/git-operation-status.tsx` | The recovery hook remains with the caller, which supplies the same entry and actions as in React. |
```

## Lifted props

None. `entry`, `onRefresh`, and `onCancel` are React's existing props.

## Needs from other units

None. The port uses the registered NSH counterparts for `Button`, `ScrollableOverlay`, and `ButtonTooltip`.
