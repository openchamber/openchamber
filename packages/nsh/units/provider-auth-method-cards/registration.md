# provider-auth-method-cards registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ProviderAuthMethodCardsFixture } from "./fixtures/provider-auth-method-cards";
```

```tsx
  ["provider-auth-method-cards", ProviderAuthMethodCardsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProviderAuthMethodCardsFixture } from "./provider-auth-method-cards";
```

```ts
  ["provider-auth-method-cards", ProviderAuthMethodCardsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/providers/ProviderAuthMethodCards.tsx": {
      "module": "src/ui/provider-auth-method-cards.tsx",
      "exports": {
        "ProviderAuthMethodCards": "ProviderAuthMethodCards"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

Each line goes in sorted position:

```json
  "key",
  "user-3",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_key from "./key.svg";
import icon_user_3 from "./user-3.svg";
```

```ts
  "key": icon_key,
  "user-3": icon_user_3,
```

The SVG files (written by `node tools/icons.mjs`) are committed.

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| ProviderAuthMethodCards | `packages/ui/src/components/sections/providers/ProviderAuthMethodCards.tsx` | `src/ui/provider-auth-method-cards.tsx` | `connectionNeedsAuth` (`providerAuth.ts`, not admitted: it fetches) is evaluated in the unit as React's one comparison of `status.status` with `needs_auth`. React's `key` props that remount the sign-in and key forms per integration, kind and replaced account have no counterpart: the forms are created when their branch shows. `!font-normal` is `font-normal`. The module has no React tests of its own. |
```

## Lifted props

None.

## Fixture

Every state is its own props: an API key only (its card opens on its own), OAuth and key accounts with the OAuth one in use, an OAuth account that needs signing in again, read only (no adding, so only the key card), an external sign-in, a key in use without a stored credential, a narrow frame and right to left. Opening a card and the add button are `interactions.json` and behavior steps.

## Needs from other units

- `integration-catalog-card`: `IntegrationCatalogCard` with React's props and a `testID` on the card's press target.
- `provider-accounts`, `provider-api-key-form`, `provider-o-auth-methods`: their components with React's props.
