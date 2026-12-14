# OpenCode plugin banner registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { OpenCodePluginBannerFixture } from "./fixtures/open-code-plugin-banner";
  ["open-code-plugin-banner", OpenCodePluginBannerFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { OpenCodePluginBannerFixture } from "./open-code-plugin-banner";
  ["open-code-plugin-banner", OpenCodePluginBannerFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/extensions/OpenCodePluginBanner.tsx": {
      "module": "src/ui/open-code-plugin-banner.tsx",
      "exports": {
        "OpenCodePluginBanner": "OpenCodePluginBanner"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| OpenCode plugin banner | `sections/extensions/OpenCodePluginBanner.tsx` | `src/ui/open-code-plugin-banner.tsx`: both offers, disabled while writing, config path on success, and an error toast on failure | The host supplies the config write and catalog refresh. The Extensions page decides when there is no notice. |
```

## Lifted props

- `addGuestPluginToGlobalConfig` from `@/lib/guests/opencode-plugin`: writes the selected extension to the active runtime's global config and returns the path or failure reason. Without the host action, a press shows the same generic error as a failed request.
- `loadGuestCatalog` from `@/lib/guests/load-catalog`: refreshes the catalog after `onAdded`. The host can omit it when it owns catalog refresh.

Neither module is in the NSH shared-module registry. The parent still supplies `notice` and handles the no-banner cases.
