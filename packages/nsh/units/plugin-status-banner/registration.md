# PluginStatusBanner registration

## packages/nsh/harness/Harness.tsx

```tsx
import { PluginStatusBannerFixture } from "./fixtures/plugin-status-banner";
  ["plugin-status-banner", PluginStatusBannerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { PluginStatusBannerFixture } from "./plugin-status-banner";
  ["plugin-status-banner", PluginStatusBannerFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/plugins/PluginStatusBanner.tsx": {
      "module": "src/ui/plugin-status-banner.tsx",
      "exports": {
        "PluginStatusBanner": "PluginStatusBanner"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "time",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_time from "./time.svg";
  "time": icon_time,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| PluginStatusBanner | `packages/ui/src/components/sections/plugins/PluginStatusBanner.tsx` | `src/ui/plugin-status-banner.tsx` | The React store and hooks are outside the NSH shared-module list. The host supplies scoped status, update state, and actions through props. |
```

## Lifted props

| Prop | React source | When omitted |
|---|---|---|
| `runtimeStatus` | `components/sections/plugins/usePluginRuntimeStatus.ts`, `usePluginRuntimeStatus` | The banner stays hidden, as it does with an idle runtime inventory. Supply the status for the current scope and target. The existing `target` prop supplies the package spec. |
| `packageUpdate` | `components/sections/plugins/usePluginRuntimeStatus.ts`, `usePluginPackageUpdate` | No package update request is running or has failed. The runtime's update flag still applies. |
| `loadRuntime` | `hooks/usePluginPageStore.ts`, `usePluginStore` → `stores/usePluginsStore.ts`, `loadRuntime` | Retry has no action when the host provides none. |
| `updatePackage` | `hooks/usePluginPageStore.ts`, `usePluginStore` → `stores/usePluginsStore.ts`, `updatePackage` | Update has no action or outcome toast when the host provides no action. |

## Needs from other units

None. The banner gives the landed `Button` the running label's padding directly, matching the React button's `has-[>svg]:px-2` rule.
