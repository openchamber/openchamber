# RowsSnapshot registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { RowsSnapshotFixture } from "./fixtures/rows-snapshot";
  ["rows-snapshot", RowsSnapshotFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { RowsSnapshotFixture } from "./rows-snapshot";
  ["rows-snapshot", RowsSnapshotFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/timeline/RowsSnapshot.tsx": {
      "module": "src/ui/rows-snapshot.tsx",
      "exports": {
        "RowsSnapshot": "RowsSnapshot"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| RowsSnapshot | `chat/timeline/RowsSnapshot.tsx` | `src/ui/rows-snapshot.tsx`: observes array replacements during rendering and notifies the caller with the previous and next references; draws nothing | React's `getSnapshotBeforeUpdate` is a DOM commit hook. In NSH the caller owns native list publication and any layout capture. |
```

## Lifted props

None.

## Needs from other units

None.

## Fixtures

The unit always renders nothing. Both fixtures use the same single-row, empty, and RTL inputs, and expose the same lifecycle updates in interactive mode. NSH receives `rows-snapshot:update` through the harness host; React receives a browser `CustomEvent` of that name and records the reference pairs and callback name in `data-changes`. There are no user-facing controls.
