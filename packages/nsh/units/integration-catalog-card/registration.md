# Integration catalog card registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { IntegrationCatalogCardFixture } from "./fixtures/integration-catalog-card";
  ["integration-catalog-card", IntegrationCatalogCardFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { IntegrationCatalogCardFixture } from "./integration-catalog-card";
  ["integration-catalog-card", IntegrationCatalogCardFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/integrations/IntegrationCatalogCard.tsx": {
      "module": "src/ui/integration-catalog-card.tsx",
      "exports": {
        "IntegrationCatalogCard": "IntegrationCatalogCard"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Integration catalog card | `sections/integrations/IntegrationCatalogCard.tsx` | `src/ui/integration-catalog-card.tsx`: controlled disclosure, three status tones, and optional badges | NSH takes the enclosing width as a prop for the `@md` description breakpoint and stores the Settings anchor as `nativeID`. Web Settings search and its DOM anchor lookup are outside this unit. |
```

## Lifted props

- `containerWidth`: the CSS query container provided by `components/sections/shared/SettingsPageLayout.tsx`. When omitted, the card uses its own width.
- `accessibilityLabel`: the web button's implicit name can include arbitrary logo and badge content. The native override lets callers with text in those slots supply the full name. By default the native button uses the title, visible description, and status.

The card reads no store or runtime context.

## Needs from other units

The existing collapsible provides the expanded state, keyboard activation, and panel fade. Its trigger does not expose the panel relationship as `accessibilityControls`; React connects the trigger and panel with `aria-controls`.

The stock trigger's hover token matches React: its `hover:bg-interactive-hover` utility takes precedence over `.oc-tile-hover:hover` in the components layer.

Both fixtures update the status and the trigger's accessible name when the enabled slot action runs. The disabled action leaves its warning untouched.
