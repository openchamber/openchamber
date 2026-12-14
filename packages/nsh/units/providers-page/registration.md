# providers-page registration

## packages/nsh/harness/Harness.tsx

```
import { ProvidersPageFixture } from "./fixtures/providers-page";
  ["providers-page", ProvidersPageFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { ProvidersPageFixture } from "./providers-page";
  ["providers-page", ProvidersPageFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "file-image",
  "tools",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_file_image from "./file-image.svg";
import icon_tools from "./tools.svg";
  "file-image": icon_file_image,
  "tools": icon_tools,
```

## packages/nsh/ui-units.json

```json
    "components/sections/providers/ProvidersPage.tsx": {
      "module": "src/ui/providers-page.tsx",
      "exports": {
        "ProvidersPage": "ProvidersPage"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ProvidersPage | `components/sections/providers/ProvidersPage.tsx` | `src/ui/providers-page.tsx` | Composes the provider grid, picker, detail, classification, and custom edit pages. Catalog, policy, and writes come from the host for the current settings location. |
```

## Lifted props

- `directory`, `runtimeKey`, `reloadRevision`, `remote`, `mobile`, and `vscode` are the results of the settings location, catalog revision, runtime, and device hooks. A scope change clears page-local navigation and pending write feedback.
- `request` and `onRequestHandled` replace the Settings store's three one-shot navigation requests. `onSelectProvider` tells the host which provider's source and machine data to load.
- `providers`, `catalog`, `connectableProviders`, `catalogProviders`, and `integrationsLoadFailed` are the filtered catalog and the existing integration-loading results. Loading and failed catalogs stay distinct.
- `enterprise`, `machineLock`, `disabledProviders`, and `gridDetails` carry existing policy decisions and grid status. The host still enforces policy at each runtime write boundary.
- `details` carries each provider's source, account, logo, model display, and custom-edit results. `candidateAuth` carries the key and sign-in methods for an unconnected provider. The host applies the existing account and model predicates before supplying these results.
- `classification` is the lifted routing state from the classification target. `visibility` is the result and writer of `useProviderModelVisibility`.
- `updateDisabledProvider`, `connectKey`, `onAuthSaved`, `onRemoveSettled`, `onMachineLabelsSaved`, `persistCustom`, and `disconnectCustom` are the existing scope-bound host operations. `persistCustom` distinguishes a committed save, a failed key write after the config write, and a stale runtime.

## Needs from other units

- The page imports the 17 mapped settings, provider, and classification dependencies. The writer check permits unresolved imports until those units land together. In particular, machine controls and credential removal still need their real host adapters before runtime proof.
- The React source tests in `ProvidersPage.test.ts` exercise `providerAuth` helpers. This unit consumes their results; its tests check what reaches the page for unread, missing, stored and empty-model states, and check the exact model visibility write arguments. Account-status and integration-method helper cases remain owned by the corresponding grid and authentication ports.
- The default layout JSON compares the loaded grid. The fixtures accept a shared `state` parameter for the other branches; those branches need their own reference captures. Remote editing, account renewal, custom save failure, and keyboard focus in the runtime remain unverified.

