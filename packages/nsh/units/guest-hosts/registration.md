# Guest hosts

## `packages/nsh/harness/Harness.tsx`

```tsx
import { GuestHostsFixture, guestHostsFixtureVariants } from "./fixtures/guest-hosts";
  ["guest-hosts", GuestHostsFixture],
  ...guestHostsFixtureVariants,
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { GuestHostsFixture, guestHostsFixtureVariants } from "./guest-hosts";
  ["guest-hosts", GuestHostsFixture],
  ...guestHostsFixtureVariants,
```

## `packages/nsh/ui-units.json`

```json
    "components/layout/GuestHosts.tsx": {
      "module": "src/ui/guest-hosts.tsx",
      "exports": {
        "GuestHosts": "GuestHosts"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Guest hosts | `packages/ui/src/components/layout/GuestHosts.tsx` | `src/ui/guest-hosts.tsx`: mounts one headless pane per background request, a separate command resolver pane, and the requested attachment dialog and model picker. | Native imports do not suspend or use the browser's chunk retry. Native wrappers are off-screen, ignore pointer input and are hidden from accessibility; there is no DOM `inert` subtree. Iframe entry choice, sandbox, message ownership, teardown and toast actions belong to the guest pane and its bridge. |
```

## Lifted props

| Prop | React owner | Default |
|---|---|---|
| `scopePaths` | `hooks/useGuestScopeSync.ts` | Empty scope. The host supplies the current directory and its owning project paths; the shared folder store normalizes and publishes them. |
| `actionRequests` | `lib/guests/run-action.ts` | No background actions. The host owns authorization, completion and timeouts. |
| `resolveGuestId` | `lib/guests/run-command.ts` | No command resolver pane. |
| `dialogRequest`, `closeDialog` | `lib/guests/dialog-store.ts` | No attachment dialog; a caller that supplies a request clears it on close. |
| `modelPickRequest`, `modelPickLoadFailed` | `lib/guests/model-pick.ts` | No model picker and no catalog load failure. The request owns settlement. |
| `modelPicker`, `attachment` | Child unit contracts | No supplied model readiness or attachment actions. The owner supplies those values when mounting the coordinator. |

The native app host must supply live request props when wiring this unit into the shell. `GuestHosts` does not subscribe to the unadmitted React request stores.

## Needs from other units

- `plugin-pane`: accepts `headless`, `mode`, `surface`, and `backgroundAction` with their React shape. A hidden pane must keep the sandbox and execution bridge active without exposing focus targets, even when its children normally take focus. The command resolver uses `surface="panel"` on purpose: the pane chooses the execution entry and the surface it reports to the guest. The pane/bridge tests own execution entry fallback, sandboxing, scope and one-shot delivery, rejection of stale or foreign replies, parked items and badges, cleanup on unmount, and toast buttons that outlive a pane.
- `guest-attach-dialog`: accepts `guestId`, `item`, and `onOpenChange`; exposes the named dialog and close button and calls `onOpenChange(false)` on desktop dismissal.
- `guest-model-picker`: accepts the lifted `request` and `loadFailed` from `lib/guests/model-pick.ts`; exposes the named picker and settles its request on selection or dismissal. Model readiness, selection, search and disabled choices belong to that unit.

## Verification boundary

`state` selects the same initial frame in both fixtures, by native host parameter or React query parameter. The interaction file drives request changes and dismissal. The reference uses the same React stores and real `GuestHosts` with no installed guest, so it never loads external extension content. The React integration test's iframe and `postMessage` assertions require the native guest pane and bridge; the coordinator test covers mounting, accessibility exclusion, request removal and dialog cancellation. Background requests are keyed by request ID; one guest can own several at once.
