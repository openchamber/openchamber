# sync-kinds registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SyncKindsFixture } from "./fixtures/sync-kinds";
  ["sync-kinds", SyncKindsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SyncKindsFixture } from "./sync-kinds";
  ["sync-kinds", SyncKindsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/account/storage/SyncKinds.tsx": {
      "module": "src/ui/sync-kinds.tsx",
      "exports": {
        "SyncKinds": "SyncKinds"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Sync kinds | `sections/account/storage/SyncKinds.tsx` | `src/ui/sync-kinds.tsx`: the account storage's kinds by group, each a `SettingsCheckboxRow` with its state note, a menu to remove it, and its footer (bring back, confirm deletes, plan conflicts, `SyncItemLists`); busy, blocked and retired kinds take no toggle | `@xl:grid-cols-2` is the list's measured width (two columns from 576 pt). The menu trigger's `stopPropagation` has no counterpart: an NSH press on the trigger does not reach the row |
```

## Lifted props

None.

## Needs from other units

- settings-section: `SettingsCheckboxRow` with React's props plus `testID`, and `SettingsGroupTitle`.
- settings-info-hint: `SettingsInfoHint({ children })`.
- sync-item-lists: `SyncItemLists({ deferred, skipped })`.
