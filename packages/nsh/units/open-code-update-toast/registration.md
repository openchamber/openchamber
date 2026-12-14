# OpenCode update toast

The component publishes to the shared Toaster. The fixtures mount one controller per page because it owns two fixed toast IDs. Open the unit for the default offer, or open a state ID as a fixture name. Both fixtures also accept `state` with the full state ID.

## packages/nsh/harness/Harness.tsx

```tsx
import { OpenCodeUpdateToastFixture } from "./fixtures/open-code-update-toast";
import { openCodeUpdateToastStates } from "../src/ui/open-code-update-toast.states";

  ["open-code-update-toast", OpenCodeUpdateToastFixture],
  ...openCodeUpdateToastStates.map(({ id }) => [id, OpenCodeUpdateToastFixture] as const),
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { OpenCodeUpdateToastFixture } from "./open-code-update-toast";
import { openCodeUpdateToastStates } from "../../../src/ui/open-code-update-toast.states";

  ["open-code-update-toast", OpenCodeUpdateToastFixture],
  ...openCodeUpdateToastStates.map(({ id }) => [id, OpenCodeUpdateToastFixture] as const),
```

## packages/nsh/ui-units.json

```json
    "components/update/OpenCodeUpdateToast.tsx": {
      "module": "src/ui/open-code-update-toast.tsx",
      "exports": {
        "OpenCodeUpdateToast": "OpenCodeUpdateToast"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| OpenCode update toast | `update/OpenCodeUpdateToast.tsx` | `src/ui/open-code-update-toast.tsx` | The host supplies upgrade status, installation, reload and update events. The ported Toaster does not yet accept custom icons: progress keeps its close button and the success toast uses the default glyph. |
```

## Lifted props

| Prop | React source | When omitted |
|---|---|---|
| `fetchOpenCodeUpgradeStatus` | `components/update/openCodeUpgrade.ts` | No check and no update offer. Pass the resolved status, including `latestVersionLookupFailed`; a settled unavailable status does not retry. |
| `runOpenCodeUpgrade` | `components/update/openCodeUpgrade.ts` | If a supplied status offers an upgrade, pressing Update shows the translated fallback error. The callback returns the installed version or `null` and rejects on failure. |
| `reloadOpenCodeConfiguration` | `stores/useAgentsStore.ts` | Reload dismisses the success toast without invoking the runtime. The callback receives the translated restart message and `scopes: ["all"]`. |
| `subscribeOpenCodeUpdateAvailable` | `sync/sync-context.tsx`, which emits `openchamber:opencode-update-available` in the browser | The startup and runtime-switch checks still run if a status reader is supplied. The listener takes the version already resolved by `resolveOpenCodeUpdateVersion`. |

## Needs from other units

`src/ui/toast.ts` and `src/ui/sonner.tsx` need a custom icon option for message and success toasts. React shows a spinner in an otherwise dismissible progress toast and a Remix check on success. The shared NSH loading toast removes the close button, so this port keeps the ordinary message and its close button. The shared success glyph is visible until custom icons are supported.

Shared keyboard behavior also differs. React Sonner puts Close before the action in tab order and Escape leaves the toast visible. The NSH Toaster puts its action first and handles Escape as dismiss. Enter and Space activate the focused control on both.
