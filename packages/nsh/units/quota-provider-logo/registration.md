## `packages/nsh/harness/Harness.tsx`

```tsx
import { QuotaProviderLogoFixture } from "./fixtures/quota-provider-logo";
  ["quota-provider-logo", QuotaProviderLogoFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { QuotaProviderLogoFixture } from "./quota-provider-logo";
  ["quota-provider-logo", QuotaProviderLogoFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/usage/QuotaProviderLogo.tsx": {
      "module": "src/ui/quota-provider-logo.tsx",
      "exports": {
        "QuotaProviderLogo": "QuotaProviderLogo"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| QuotaProviderLogo | `packages/ui/src/components/usage/QuotaProviderLogo.tsx` | `src/ui/quota-provider-logo.tsx` | The quota store lookup and authenticated SVG loading stay with the caller; the mark renders from their results. The React module has no tests or interactive controls. |
```

## Lifted props

- `extension`: the matching extension's ID and configured icon from `stores/useQuotaStore.ts`, after the extension-ID check in `lib/quota/extensionProviders.ts`. An absent match uses `ProviderLogo`.
- `iconSrc`: the drawable SVG source after `lib/runtime-url.ts` and `lib/guests/useGuestIconSource.ts` do their work. An absent source draws the standard guest fallback while loading or after failure.
- `customIcon`, `uploadedLogo`, `guestLogo`: results from `stores/useUIStore.ts`, `lib/customProviderLogos.ts`, and `lib/guests/provider-logos.ts`, respectively. These are forwarded to `ProviderLogo` for its built-in path.

## Needs from other units

- `guest-rail-icon` supplies `GuestIcon` with the React `icon`, `iconSrc`, and `className` props. It renders a supplied native drawable SVG with the package mask and accepts the `apps` fallback returned by the shared icon resolver.
