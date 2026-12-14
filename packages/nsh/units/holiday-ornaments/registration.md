# Holiday ornaments

## packages/nsh/harness/Harness.tsx

```tsx
import { HolidayOrnamentIconFixture } from "./fixtures/holiday-ornaments";

  ["holiday-ornaments", HolidayOrnamentIconFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { HolidayOrnamentIconFixture } from "./holiday-ornaments";

  ["holiday-ornaments", HolidayOrnamentIconFixture],
```

## packages/nsh/ui-units.json

```json
    "components/ui/holidayOrnaments.tsx": {
      "module": "src/ui/holiday-ornaments.tsx",
      "exports": {
        "HolidayOrnamentIcon": "HolidayOrnamentIcon"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Holiday ornaments | `packages/ui/src/components/ui/holidayOrnaments.tsx` | `src/ui/holiday-ornaments.tsx` draws all 26 ornaments from the React-derived artwork shared with the native fireworks. | The browser's SVG elements are drawn on a native canvas. The fireworks overlay owns animation; the artwork has no text or controls. |
```

## Lifted props

None.

## Needs from other units

None. The port uses the existing native fireworks path data and painter. The
React artwork carries its own fixed colors; the clover's outline reads the
`surface-background` theme token.
