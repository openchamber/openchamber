## `packages/nsh/harness/Harness.tsx`

```tsx
import { ProviderAuthMethodsLoadingFixture } from "./fixtures/provider-auth-methods-loading";
  ["provider-auth-methods-loading", ProviderAuthMethodsLoadingFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ProviderAuthMethodsLoadingFixture } from "./provider-auth-methods-loading";
  ["provider-auth-methods-loading", ProviderAuthMethodsLoadingFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/providers/ProviderAuthMethodsLoading.tsx": {
      "module": "src/ui/provider-auth-methods-loading.tsx",
      "exports": {
        "ProviderAuthMethodsLoading": "ProviderAuthMethodsLoading"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Provider auth methods loading | `packages/ui/src/components/sections/providers/ProviderAuthMethodsLoading.tsx` | `src/ui/provider-auth-methods-loading.tsx`: the translated loading text overlays the space of the inert API key form when adding is allowed | `data-reserved-space` is a DOM query marker. The NSH test compares the reserved height to the loaded form and checks that the loading view exposes no controls. |
```

## Lifted props

None.

## Needs from other units

`provider-auth-method-cards` must render its open API key card with no sign-in methods or saved credentials when `canAdd` is true, and render no cards when `canAdd` is false. Loading derives its reserved height from that card.
