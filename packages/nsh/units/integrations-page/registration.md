# IntegrationsPage registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { IntegrationsPageFixture } from "./fixtures/integrations-page";
```

```tsx
  ["integrations-page", IntegrationsPageFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { IntegrationsPageFixture } from "./integrations-page";
```

```tsx
  ["integrations-page", IntegrationsPageFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/integrations/IntegrationsPage.tsx": {
      "module": "src/ui/integrations-page.tsx",
      "exports": {
        "IntegrationsPage": "IntegrationsPage"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| `IntegrationsPage` | `packages/ui/src/components/sections/integrations/IntegrationsPage.tsx` | `src/ui/integrations-page.tsx` | The runtime host supplies provider registries, active built-in guests and its enterprise policy. The page reuses the Settings and integration cards and opens the catalog through the shared UI store. |
```

## Lifted props

- `sourceControlProviders` is the ordered list from `lib/source-control/providers/registry.ts`.
- `trackerDescriptors` is the ordered list from `lib/trackers/registry.ts`. `trackersAvailable` optionally supplies the runtime's `trackers` capability; by default the page reads the admitted runtime API registry.
- `activeBuiltInGuests` is the bundled, configured, active part of the guest catalog after `lib/guests/capabilities.ts` has determined activation. An empty catalog, unavailable registry or missing prop yields no cards from that source.
- `enterpriseMode` is the result of `useEnterpriseMode` in `stores/useEnterprisePolicyStore.ts`. Wire it to the runtime's policy, as on React. The server continues to authorize catalog requests.
- `isVSCodeRuntime`, `isMobile` and `mobileSurface` are the results from `lib/desktop.ts`, `lib/device.ts` and `lib/runtimeSurface.ts`. Defaults use the registered runtime and the Native Shell device idiom.
- `sourceControlCard`, `trackerSettings`, `guestIntegrations` and `extensionActions` pass the respective child units' own host inputs through. The page has no credential or install implementation of its own.

## Needs from other units

- `settings-page-layout` supplies the named-by-sidebar heading, save feedback, and trailing header. `settings-section` supplies the first-party heading, info hint and Settings search anchor.
- The source-control, tracker, catalog extension and guest cards keep their own settings, API calls and behavior tests. This page's React module has no adjacent tests.

## Runtime visibility

Web and Electron desktop offer Browse outside enterprise mode. Hosted mobile and Capacitor use the same mobile rule and omit Browse. VS Code omits Browse, source-control cards and bundled guests; the tracker API capability still determines whether any non-extension tracker is served. The port retains the same guards and does not add a network route.
