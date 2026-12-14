# settings-sortable-visibility-list registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SettingsSortableVisibilityListFixture } from "./fixtures/settings-sortable-visibility-list";
```

```tsx
  ["settings-sortable-visibility-list", SettingsSortableVisibilityListFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SettingsSortableVisibilityListFixture } from "./settings-sortable-visibility-list";
```

```ts
  ["settings-sortable-visibility-list", SettingsSortableVisibilityListFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/shared/SettingsSortableVisibilityList.tsx": {
      "module": "src/ui/settings-sortable-visibility-list.tsx",
      "exports": {
        "SettingsSortableVisibilityList": "SettingsSortableVisibilityList"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "draggable",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_draggable from "./draggable.svg";
```

```ts
  "draggable": icon_draggable,
```

### packages/nsh/DOCUMENTATION.md

```md
| Settings sortable visibility list | `sections/shared/SettingsSortableVisibilityList.tsx` | `src/ui/settings-sortable-visibility-list.tsx`: rows with a drag handle and a `SettingsCheckboxRow` (`./settings-section`); a pan on the handle (mouse after 8 pt, touch after 200 ms within 6 pt) moves the row, the rows it passes make room, the drop calls `onReorder` with the new order; Space or Enter on the focused handle picks the row up, the arrows move it, Space, Enter or Tab drops it, Escape cancels; every step announces React's position text | dnd-kit itself: its collision detection is closest center over the rows' laid-out boxes, the same as `closestCenter`; its hidden live region and instructions element are `announce()` and the handle's `accessibilityHint`; the moving rows' 200 ms transition is a class transition on the rows that make room |
```

## Lifted props

None.

## Needs from other units

- button: an `accessibilityHint` prop (React gives the handle `aria-describedby` with the drag instructions). Meanwhile the hint sits on the view around the handle.
