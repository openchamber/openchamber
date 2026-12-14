# Quota credentials registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { QuotaCredentialsFixture } from "./fixtures/quota-credentials";
  ["quota-credentials", QuotaCredentialsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { QuotaCredentialsFixture } from "./quota-credentials";
  ["quota-credentials", QuotaCredentialsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/usage/QuotaCredentials.tsx": {
      "module": "src/ui/quota-credentials.tsx",
      "exports": {
        "QuotaCredentials": "QuotaCredentials"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Quota credentials | `packages/ui/src/components/sections/usage/QuotaCredentials.tsx` | `src/ui/quota-credentials.tsx`: masked fields, provider-scoped status and drafts, and Save, Validate, Connect and Delete | The host supplies authenticated quota requests. `data-settings-item` is a DOM anchor for React Settings search; native Settings has no matching search anchor. |
```

## Lifted props

- `runtimeFetch` stands for `@/lib/runtime-fetch`. Supply the authenticated OpenChamber request adapter with the same paths, JSON body and response semantics as React. The adapter owns transport, authorization and response validation. Without it, the form uses the unconfigured presentation and reports the translated save failure for mutations; it sends nothing.

## Needs from other units

- `src/ui/input/input.tsx` does not expose password masking. The form uses `nsh/base`'s masked input with the landed field surface and edges, preserving native protected input and disabled autofill.

## Fixture coverage

- The loading read and rejected read have the same controls as an unconfigured account. Validation in the `quota-credentials-busy` interaction holds the request open so all four Cursor actions are disabled while the password fields remain editable.
- The React and NSH reference fixtures load Arabic from their usual catalogs. The RTL frame exercises logical layout; the narrow exe.dev frame exercises wrapping. The scan and request routes on the existing React surfaces are unchanged. NSH sends requests only through the injected adapter, leaving the server's host-only route guard in place.
