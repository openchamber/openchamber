# External OpenCode plugin banner registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { ExternalOpenCodePluginBannerFixture } from "./fixtures/external-open-code-plugin-banner";
  ["external-open-code-plugin-banner", ExternalOpenCodePluginBannerFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ExternalOpenCodePluginBannerFixture } from "./external-open-code-plugin-banner";
  ["external-open-code-plugin-banner", ExternalOpenCodePluginBannerFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/openchamber/ExternalOpenCodePluginBanner.tsx": {
      "module": "src/ui/external-open-code-plugin-banner.tsx",
      "exports": {
        "ExternalOpenCodePluginBanner": "ExternalOpenCodePluginBanner"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| External OpenCode plugin banner | `packages/ui/src/components/sections/openchamber/ExternalOpenCodePluginBanner.tsx` | `src/ui/external-open-code-plugin-banner.tsx` | The host supplies the plugin's status and actions. Status refresh on `refreshKey` and window focus, project lookup, writes, clipboard access and toasts belong to the host because the React hook uses browser APIs and runtime fetch. Tests cover what the reported project status changes on screen; the host owns the directory query. |
```

## Lifted props

All six values come from `@/hooks/useExternalOpenCodePlugin`:

| Prop | Default and host responsibility |
|---|---|
| `status` | Missing or `null` hides the banner. The host supplies the delivery mode, paths and registration state, including whether the plugin is loaded in the active project. |
| `busy` | Defaults to `false`. During a configuration write, it disables Add or Remove and leaves Copy path enabled. |
| `justAddedPath` | Defaults to `null`. Set it after a successful add and clear it after a successful remove. |
| `copyPath` | Defaults to no action. The host copies the current plugin path and reports success. |
| `addToGlobalConfig` | Defaults to no action. The host adds the plugin, refreshes status and reports failures. |
| `removeFromGlobalConfig` | Defaults to no action. The host removes the plugin, refreshes status and reports the result. |

`refreshKey?: number` keeps the React prop contract. The owner of `status` handles changes to the key and window focus.

The React fixture feeds the original hook through its HTTP boundary. It mounts one case per initial read and ignores window-focus refreshes so reads for separate cases never coalesce. Control focus still works. The fixture uses real button handlers to reach the busy and just-added states.

Both fixtures distinguish an unknown project load result from a known failure to load. The NSH keyboard and busy-state checks assert the exact plugin path placed on the clipboard.
