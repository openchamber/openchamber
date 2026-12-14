# Skills catalog rows

## packages/nsh/harness/Harness.tsx

```tsx
import { SkillsCatalogRowsFixture } from "./fixtures/skills-catalog-rows";
  ["skills-catalog-rows", SkillsCatalogRowsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SkillsCatalogRowsFixture } from "./skills-catalog-rows";
  ["skills-catalog-rows", SkillsCatalogRowsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/skills/catalog/SkillsCatalogRows.tsx": {
      "module": "src/ui/skills-catalog-rows.tsx",
      "exports": {
        "SkillsCatalogRows": "SkillsCatalogRows"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Skills catalog rows | `packages/ui/src/components/sections/skills/catalog/SkillsCatalogRows.tsx` | `src/ui/skills-catalog-rows.tsx`: keyed plain rows below 100 and a native parent-viewport list from 100 | Native `List` measures rows and chooses its own overscan. It does not expose the DOM row index or React's exact eight-row overscan. Outside a scroller, pass `hasScrollViewport={false}` for the estimated-height placeholder. |
```

## Lifted props

`hasScrollViewport?: boolean` replaces the React unit's `listRef.current.closest('.overlay-scrollbar-target')` lookup. The default uses the surrounding native `Scroll`, as the catalog page does in React. Pass `false` when rendering outside a scroller.

## Verification scope

The unit has no controls or keyboard handlers of its own. The virtual layout fixture gives the two visible rows content and uses blank, fixed-height rows beyond them so the layout comparison does not depend on overscan. React's final mounted row has no divider, which can shorten its estimated virtual content height by one point. The headless behavior fixture uses distinct IDs throughout and exercises the native parent scroller and threshold changes. The interaction script format has no scroll step.
