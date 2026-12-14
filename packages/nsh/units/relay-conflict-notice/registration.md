# Relay conflict notice registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { RelayConflictNoticeFixture } from "./fixtures/relay-conflict-notice";
  ["relay-conflict-notice", RelayConflictNoticeFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { RelayConflictNoticeFixture } from "./relay-conflict-notice";
  ["relay-conflict-notice", RelayConflictNoticeFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/remote-instances/RelayConflictNotice.tsx": {
      "module": "src/ui/relay-conflict-notice.tsx",
      "exports": {
        "RelayConflictNotice": "RelayConflictNotice"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Relay conflict notice | `sections/remote-instances/RelayConflictNotice.tsx` | `src/ui/relay-conflict-notice.tsx` | The host supplies `clientAuth` and mounts the shared toaster. The close button inherits the native dialog's English label. |
```

## Lifted props

None. `clientAuth` already comes from the caller in React; its type is imported from `@/lib/api/types`.

## Needs from other units

The landed `useConfirmDialog` uses the native dialog's English close label. The shared dialog needs to translate that label.

Both fixtures expose a successful reset that still reports a conflict. The interaction verifies that it keeps the notice and re-enables the action. Static layout assertions require each frame and distinguish status outcomes that show no notice.
