# changes-tree-rows registration

### packages/nsh/harness/Harness.tsx

```ts
import { ChangesTreeFileRowFixture } from "./fixtures/changes-tree-rows";
  ["changes-tree-rows", ChangesTreeFileRowFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ChangesTreeFileRowFixture } from "./changes-tree-rows";
  ["changes-tree-rows", ChangesTreeFileRowFixture],
```

### packages/nsh/src/ui/icons/names.json

```json
  "arrow-go-back",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_go_back from "./arrow-go-back.svg";
  "arrow-go-back": icon_arrow_go_back,
```

### packages/nsh/ui-units.json

```json
    "components/views/git/ChangesTreeRows.tsx": {
      "module": "src/ui/changes-tree-rows.tsx",
      "exports": {
        "ChangesTreeFileRow": "ChangesTreeFileRow",
        "ChangesTreeDirectoryRow": "ChangesTreeDirectoryRow"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| changes-tree-rows | `components/views/git/ChangesTreeRows.tsx` | `src/ui/changes-tree-rows.tsx` | The row height is 26 pt. The absolute action lane fades in at the row's end over the pane color, with the row's selection or hover fill. The lane's fill reaches 32 pt before it and fades in over its first 24 pt (React's `::after` mask); while the tree scrolls sideways the owner passes `laneEndInset`, so the lane stays at the scroller's visible end as React's sticky lane does. Lane buttons use `rowTooltip`; the visible rows expose the full path as an accessibility hint. No React test mounts these rows. |
```

## Lifted props

- `ChangesTreeFileRow.changedPathName` is an optional override. Absent, the row shows the basename as React does.
- `laneEndInset` (both rows) stands for CSS `position: sticky; inset-inline-end: 0` on `.oc-file-tree-row-end` inside the tree's horizontal scroller: the distance from the row's inline end to the scroller's visible inline end, which the scroll owner reads from its content width and inline offset. Absent, it is 0: the row fits, which is what React shows without sideways scroll.
- `layoutDirection` (both rows) gives the fade's direction; absent, the app's `direction()`. The fixtures pass the frame's direction.
- The fixtures' `scrolled` and `scrolled-rtl` states put a 360 pt row in a 200 pt frame that clips sideways (React: `overflow-x: hidden`, which sticky follows), with a reverting lane so it is visible without hover.

The native row uses `accessibilityState.current` for `aria-current` and captures Space on the file row so staging does not also open the diff. The behavior test checks both Space and Enter. Layout checks require row, action and collapsed-count entries from the React fixture.

## Needs from other units

- file-tree-row-parts: `FileTreeIndentGuides` (`depth`), `FileTreeChevron` (`expanded`), `FileTreeStatusLetter` (`code`, `color` as React's `var(--…)` string, `label`), `FileTreeRowEnd` (`className`, children).
- file-type-icon: `FileTypeIcon` (`filePath`, `className`).
- file-reviewed-button: `FileReviewedButton` (`reviewed`, `onToggle`, `compact`, `rowTooltip`).
- changes-panel (the tree's scroll owner): pass `laneEndInset` from its horizontal scroll (content width minus visible width minus inline offset) once its tree scrolls sideways.
