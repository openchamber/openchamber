## `packages/nsh/harness/Harness.tsx`

```tsx
import { MachineProviderDiscoveryFixture } from "./fixtures/machine-provider-discovery";
  ["machine-provider-discovery", MachineProviderDiscoveryFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MachineProviderDiscoveryFixture } from "./machine-provider-discovery";
  ["machine-provider-discovery", MachineProviderDiscoveryFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/providers/MachineProviderDiscovery.tsx": {
      "module": "src/ui/machine-provider-discovery.tsx",
      "exports": {
        "MachineProviderDiscovery": "MachineProviderDiscovery"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Machine provider discovery | `sections/providers/MachineProviderDiscovery.tsx` | `src/ui/machine-provider-discovery.tsx`: scoped discovery, masked API key, pending, error and model results | The host supplies the parsed discovery result. Native fields block invalid submissions and focus the URL field; Chromium's validation bubble and DOM form and list-item roles have no NSH equivalent. |
```

## Lifted props

- `discoverModels` stands for `@/lib/runtime-fetch` and the response and error parsers in `@/components/sections/providers/discovered-model`. The host calls the machine discovery route and returns the parsed model list or throws the parsed error. The callback receives the original directory, provider ID, trimmed Base URL and API key, `enrich: false`, and an abort signal. Without the callback, submitting a valid URL shows the translated discovery failure.

`initialBaseURL` and `initialDiscovery` seed the form for fixtures. Their defaults are an empty draft and no discovery result.

## Needs from other units

- `settings-section` exports `SettingsSection` with the React `title`, `settingsItem`, and `children` props. This unit is pending in the base.
- The landed `Input` does not expose masking, URL keyboard type, or a focus ref. This port uses `nsh/base`'s `Input` with the landed field surface and edges.

## Runtime ownership

The React Providers page shows discovery only for an editable custom provider on a selected machine and directory with provider management available. Enterprise locks hide it, and the machine route enforces provider policy. Web, Electron, hosted mobile, and Capacitor keep their existing Providers page and server route. VS Code has no machine discovery route in its extension host. The NSH unit delegates the request to its caller and does not add a transport or change server policy.

Mount one instance per runtime, directory, and provider ID, as `ProvidersPage` does. Remount on any of those changes so the old request aborts and its draft credentials stay with the old target.
