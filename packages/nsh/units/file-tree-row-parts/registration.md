# File tree row parts registration

## packages/nsh/harness/Harness.tsx

```tsx
import { FileTreeRowPartsFixture } from "./fixtures/file-tree-row-parts";
  ["file-tree-row-parts", FileTreeRowPartsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { FileTreeRowPartsFixture } from "./file-tree-row-parts";
  ["file-tree-row-parts", FileTreeRowPartsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/files/FileTreeRowParts.tsx": {
      "module": "src/ui/file-tree-row-parts.tsx",
      "exports": {
        "FileTreeIndentGuides": "FileTreeIndentGuides",
        "FileTreeChevron": "FileTreeChevron",
        "FileTreeStatusLetter": "FileTreeStatusLetter",
        "FileTreeFileMarkers": "FileTreeFileMarkers",
        "FileTreeRowEnd": "FileTreeRowEnd",
        "FileTreeFolderBadge": "FileTreeFolderBadge"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| File tree row parts | `packages/ui/src/components/views/files/FileTreeRowParts.tsx` | `src/ui/file-tree-row-parts.tsx`: guides, chevron, status letter, open-file markers, sticky end lane and folder badge | The browser's scroll timeline and inherited row paint become optional inputs to the end lane. The status letter uses a native hover hint in place of the browser's `title` bubble. |
```

## Lifted props

No values come from unadmitted modules. The shared `components/views/files/fileTreeRow.ts` module supplies the indent and status types.

The end lane takes `rowFill`, `rowFocusFill`, `rowRing`, `paneFill`, and `fadeWidth` from its enclosing row and scroller. In React, `packages/ui/src/index.css` reads the corresponding inherited colors and drives the last 16 px of the fade from the scrolling element. If these props are omitted, the lane uses the theme background, transparent row paint and the full 16 pt fade. The lane sticks to the row's logical end, and the mask and shadows follow the app direction, as in React.

## Interactions

The status title appears on desktop pointer hover. Chromium paints its native `title` outside the DOM, so the layout lane can identify the hovered letter but cannot capture the title bubble. The behavior test checks the actual native hint text and dismissal. All six exports are display parts. Row presses, focus and disclosure keys belong to the enclosing tree row. There are no React tests of this module.
