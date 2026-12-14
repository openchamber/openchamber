# model-picker-list registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ModelPickerListFixture } from "./fixtures/model-picker-list";
```

```tsx
  ["model-picker-list", ModelPickerListFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ModelPickerListFixture } from "./model-picker-list";
```

```ts
  ["model-picker-list", ModelPickerListFixture],
```

## packages/nsh/ui-units.json

```json
    "components/model-picker/ModelPickerList.tsx": {
      "module": "src/ui/model-picker-list.tsx",
      "exports": {
        "ModelPickerCardBody": "ModelPickerCardBody",
        "ModelPickerList": "ModelPickerList"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "key",
  "openchamber",
  "star",
  "star-fill",
  "time",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_key from "./key.svg";
import icon_openchamber from "./openchamber.svg";
import icon_star from "./star.svg";
import icon_star_fill from "./star-fill.svg";
import icon_time from "./time.svg";
```

```ts
  "key": icon_key,
  "openchamber": icon_openchamber,
  "star": icon_star,
  "star-fill": icon_star_fill,
  "time": icon_time,
```

The SVG files themselves (`src/ui/icons/{key,openchamber,star,star-fill,time}.svg`, written by `node tools/icons.mjs`) are committed.

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| ModelPickerList (`components/model-picker/ModelPickerList.tsx`) | `src/ui/model-picker-list.tsx` | Rows are NSH's `List` (no `@tanstack/react-virtual`); its height is the rows' measured heights (React's `measuredRowHeights`) capped at `maxHeightStyle.maxHeight`, else 400 pt, since `maxHeightClassName`'s `min(400px, 100dvh - 12rem)` has no NSH counterpart. Reorder of favorites and provider headers is a native pan (`PanResponder`), not `@dnd-kit`: the row follows the pointer and the drop slot is the distance moved over the row height; there is no drag overlay. `useModelPickerSectionRail` (not admitted) is ported in place: the stuck section and the rail's active section come from the first viewable row (`onViewableItemsChange`), not from virtual item offsets. A jump's section stays marked on the rail until the wheel, a touch drag or the keyboard moves the list, as React's; clearing it on any scroll lost it to the jump's own scroll. A row is revealed as React's `align: 'auto'` (`model-picker-rows.ts`): the list moves only when the row is out of view, so opening on a model that is in view leaves its section header showing. Rows are not grouped under `role="group"` (a flat `List` has no wrapper per section); each option's `accessibilityLabel` is React's `aria-labelledby` text. The search field's `role="combobox"`, `aria-controls` and `aria-activedescendant` are not set: the `Input` unit does not forward them. Keys are bound with `keymap` while focus is inside the picker: Up, Down, Ctrl+N/P, Enter, Escape, and Left/Right only when `onVariantKey` or `onActiveKeyDown` is given (then Left/Right no longer move the caret); other keys do not reach `onActiveKeyDown`, so Tab-based agent cycling is not ported. `onActiveKeyDown` and `onVariantKey` get a `ModelPickerKeyEvent` (key, modifiers, `preventDefault`) instead of a React event. The details card is the row's native tooltip, opened 450 ms after the highlight lands, on the right with React's 20 pt offset (44 pt more on the rail's side in RTL); it goes to the left when the right has no room, and stays hidden when neither side has 320 pt. The highlight is `bg-interactive-selection` without `.oc-selected`'s chat-background underlay. The favorite star hides with `pointer-coarse:`, not `(hover: none)`. The sticky caption shows once the list scrolls past 1 pt, with a solid `bg-surface-elevated` instead of the fade mask. The list fades its edges over 12 pt from the rows' height and scroll offset (`fadeMask`, React's `scrollShadowSize={12}`), the top one only while no caption is pinned. The desktop picker (`overlayScrollbar`) draws its scrollbar as an overlay thumb beside the list, shown while scrolling or hovering, as React's `ScrollableOverlay`. "In … · Out …" and "x{count}" stay literal, as in React. |
```

## Lifted props

- `sectionsState?: ModelPickerSectionsState`: `{ collapsedSections, toggleSection, setSectionCollapsed }`. Absent: packages/ui's persisted `stores/useModelPickerSectionsStore.ts`, as React reads it.

`useConfigStore` (admitted) gives `getModelMetadata` as in React. `formatCompactNumber` (`lib/numberFormat.ts`, not admitted) and the USD format are `src/lib/i18n/intl`'s `NumberFormat` with React's options, as the port's number rule requires.

## Needs from other units

- `model-picker-section-rail`: `ModelPickerSectionRail` with React's props (`sections`, `activeSectionKey`, `ariaLabel`, `onJump`, `onReorderProvider`).
- `input`: forward `role`, `accessibilityControls` and `accessibilityActiveDescendant` to the native field, so the search field can be React's combobox pointing at the highlighted option.
- `tooltip`: `TooltipContent` cannot be anchored to a view other than its owner's, so the card cannot follow a row recycled by the `List`; it is attached to the highlighted row instead.
