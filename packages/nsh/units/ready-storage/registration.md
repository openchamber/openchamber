# ready-storage registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ReadyStorageFixture } from "./fixtures/ready-storage";
  ["ready-storage", ReadyStorageFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReadyStorageFixture } from "./ready-storage";
  ["ready-storage", ReadyStorageFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/account/storage/ReadyStorage.tsx": {
      "module": "src/ui/ready-storage.tsx",
      "exports": { "ReadyStorage": "ReadyStorage" }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ReadyStorage | `components/sections/account/storage/ReadyStorage.tsx` | `src/ui/ready-storage.tsx`: account storage status, first-sync choice, enrolment requests, sync kinds, sign-in choices, removals, safety code, invitations and recovery kit | The original account and sync data drive the same branches; status times are formatted through NSH Intl rather than the React status helper. |
```

## Lifted props

None. The status display reads the original `SyncStatus`, giving priority to first-sync choice, syncing, a namespace error and the last sync time in that order.

## Needs from other units

- Settings helpers, enrolment request, extension removals, invite panel, safety code, sign-in and sync kind components provide their React contracts. Their nested interactions belong to their own units.

No adjacent React tests. The fixtures drive the original React and NSH components with the same storage snapshots and locally simulated invitation callbacks. The behavior test checks disabled state, sync status and exact first-sync choices.
