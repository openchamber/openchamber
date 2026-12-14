## `packages/nsh/harness/Harness.tsx`

```tsx
import { ThemeSchematicFixture } from "./fixtures/theme-schematic";

  ["theme-schematic", ThemeSchematicFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ThemeSchematicFixture } from "./theme-schematic";

  ["theme-schematic", ThemeSchematicFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/openchamber/ThemeSchematic.tsx": {
      "module": "src/ui/theme-schematic.tsx",
      "exports": {
        "ThemeSchematic": "ThemeSchematic"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Theme schematic | `sections/openchamber/ThemeSchematic.tsx` | `src/ui/theme-schematic.tsx`: decorative desktop and phone previews drawn on Canvas, with a diagonal clip for the second theme | Individual SVG elements have no native nodes. The preview has no text or controls, and no standalone React tests. |
```

## Lifted props

None. `theme` and `splitWith` are the original React props. Their tokens supply the drawing colors independently of the active app theme.

## Needs from other units

None.

Both fixtures cover single and split themes on phone and desktop, plus a light base with a dark split. Layout assertions require both each frame and its drawing. The native behavior checks cover the frame dimensions, resolved color tokens and fallbacks, and decorative accessibility.
