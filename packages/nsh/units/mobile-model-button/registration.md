# Mobile model button registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MobileModelButtonFixture } from "./fixtures/mobile-model-button";
  ["mobile-model-button", MobileModelButtonFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { MobileModelButtonFixture } from "./mobile-model-button";
  ["mobile-model-button", MobileModelButtonFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/MobileModelButton.tsx": {
      "module": "src/ui/mobile-model-button.tsx",
      "exports": {
        "MobileModelButton": "MobileModelButton"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Mobile model button | `chat/MobileModelButton.tsx` | `src/ui/mobile-model-button.tsx`: active or controlled model, Auto, and the catalog and Space warnings | NSH has no cancellation hook for pointer focus, which the React button suppresses on mouse and touch down. The browser's `title` becomes a native desktop hover hint. The picker belongs to the caller. |
```

## Lifted props

- `columnDirectory` supplies the directory from `components/chat/chatColumnSession.ts` for an explicitly controlled model. When omitted, catalog validation uses the active directory, as when React has no column directory.
- `modelUnavailable` can supply the result of `components/chat/agentAvailability.ts`. When omitted, the admitted config store's `selectIsModelMissingFromCatalog` computes it.
- `refusedBySpace` supplies the refusal from `lib/spaces/space-model-offer.ts` for the selected provider in the active target or controlled column. When omitted, the button assumes no known refusal.

## Needs from other units

- `ProviderLogo` accepts custom and uploaded logos and guest logos via props. Store-driven resolution when only `providerId` is passed belongs to that unit or its host integration.

## Fixture coverage

An unresolved Space offer keeps the selected model's provider icon and ordinary name in both fixtures. The fixtures also distinguish a settled refusal from a catalog miss and assert that the refusal takes precedence when both apply. Layout assertions require each named button in both runtimes.
