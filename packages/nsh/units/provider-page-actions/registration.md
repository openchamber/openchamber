## `packages/nsh/harness/Harness.tsx`

```tsx
import { ProviderPageActionsFixture } from "./fixtures/provider-page-actions";
  ["provider-page-actions", ProviderPageActionsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ProviderPageActionsFixture } from "./provider-page-actions";
  ["provider-page-actions", ProviderPageActionsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/providers/ProviderPageActions.tsx": {
      "module": "src/ui/provider-page-actions.tsx",
      "exports": {
        "ProviderPageActions": "ProviderPageActions"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Provider page actions | `packages/ui/src/components/sections/providers/ProviderPageActions.tsx` | `src/ui/provider-page-actions.tsx`: edit, disable, removal confirmation and feedback | The host supplies provider writes and appearance cleanup. HTML title hints use the native tooltip. |
```

## Lifted props

`providerRemoval` supplies the operations below. Omitting it leaves Edit, Disable and confirmation available; confirming a removal reports the localized failure and settles with `false` without touching the runtime.

| Operation | React module |
|---|---|
| `nodeIdOfLocation` | `lib/locations/location.ts` |
| `checkMachineProviderRemoval`, `removeProviderFromConfig` | `components/sections/providers/providerSource.ts` |
| `removeLocalProviderCredentials` | `lib/opencode/integration-catalog.ts` and `components/sections/providers/provider-key-writes.ts`. Check `isCurrent()` after loading the catalog and before deleting credentials. |
| `removeProviderLogo` | `lib/customProviderLogos.ts` |
| `clearMachineProviderIcon` | `lib/customProviderIcons.ts`, a write with a `null` icon |
| `clearLocalProviderAppearance` | `stores/useUIStore.ts`, `lib/persistence.ts` and `lib/customProviderLogos.ts`. Clear the saved custom icon, then remove the uploaded logo if supported, updating the store after each successful write. |

## Needs from other units

`ConfirmDialog` inherits a fixed English label for its close icon from `DialogContent`. It needs to forward the current locale's `dialog.common.actions.close`. The shared `Button` has no HTML `title`; the port preserves the hints through a native hover tooltip around the button. The browser's own title bubble is outside the DOM layout comparison.
