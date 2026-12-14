# Registry banner registration

## `packages/nsh/harness/Harness.tsx`

```ts
import { RegistryBannerFixture } from "./fixtures/registry-banner";

  ["registry-banner", RegistryBannerFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { RegistryBannerFixture } from "./registry-banner";

  ["registry-banner", RegistryBannerFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/plugins/RegistryBanner.tsx": {
      "module": "src/ui/registry-banner.tsx",
      "exports": {
        "RegistryBanner": "RegistryBanner"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "alert",
  "cloud-off",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_alert from "./alert.svg";
import icon_cloud_off from "./cloud-off.svg";
  "alert": icon_alert,
  "cloud-off": icon_cloud_off,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Registry banner | `packages/ui/src/components/sections/plugins/RegistryBanner.tsx` | `src/ui/registry-banner.tsx`: available update, registry unavailable and invalid plugin states; the update button disables while the request is pending and reports the result through the native toaster | The plugin page store is web-only. The host supplies the registry lookup and update action. |
```

## Lifted props

Both props replace selectors from `@/hooks/usePluginPageStore`, backed by `@/stores/usePluginsStore`.

- `registryInfo`: registry results by key. Without it, the banner stays hidden as it does before React receives a result.
- `updateToLatest`: the update action for `entryId`. If absent, an update attempt reports failure, like a store action that returns `{ ok: false }`.

## Verification fixtures

The fixtures use the Ukrainian catalog and an explicit RTL frame. The pending state starts with a real press or keyboard activation in `interactions.json`. The fixture holds the update open so it stays disabled until capture. Separate headless cases let the request resolve and check the native toaster. React has no adjacent `RegistryBanner` test.

## Fixture states

Both fixtures take `result=success` or `result=failure` (`host.params.result` on NSH, the `result` query parameter on React) so an update press settles and shows its toast; without it the update stays pending.
