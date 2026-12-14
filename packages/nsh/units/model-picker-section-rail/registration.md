# model-picker-section-rail registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ModelPickerSectionRailFixture } from "./fixtures/model-picker-section-rail";
  ["model-picker-section-rail", ModelPickerSectionRailFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ModelPickerSectionRailFixture } from "./model-picker-section-rail";
  ["model-picker-section-rail", ModelPickerSectionRailFixture],
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/model-picker/ModelPickerSectionRail.tsx": {
      "module": "src/ui/model-picker-section-rail.tsx",
      "exports": {
        "ModelPickerSectionRail": "ModelPickerSectionRail"
      }
    },
```

## packages/nsh/src/ui/icons/names.json, packages/nsh/src/ui/icons/index.ts

No lines: `star-fill` and `time` are already registered.

## packages/nsh/DOCUMENTATION.md

```md
| ModelPickerSectionRail | `components/model-picker/ModelPickerSectionRail.tsx` | `src/ui/model-picker-section-rail.tsx`: the model picker's start rail, a navigation landmark of section buttons (favorites star, recent clock, provider logos with a four-letter sub-label when providers share a first word), the active section filled and scrolled into view, a separator between pinned and provider sections, and drag to reorder providers | `@dnd-kit` is not ported: the drag is a `PanResponder` on each provider button with dnd-kit's activation (8 pt with a mouse; 200 ms hold within 6 pt on touch), its vertical clamp to the provider group, `closestCenter` for the drop target and `verticalListSortingStrategy`'s sibling shift, without the 250 ms sort transition; the displacement adds the move that activated the drag, since NSH's grant resets `gesture.dy`. A focused rail button binds Enter and Space itself (`forFocus`, `overFocused`, newer than the list's binding) while it has the focus, so inside `ModelPickerList` they jump as React's native button does instead of reaching the list's Enter, which selects the highlighted model. dnd-kit's `aria-roledescription="sortable"`, its screen-reader instructions and announcer have no NSH counterpart, and its `aria-disabled` on provider buttons when reordering is off is left out, since those buttons still jump. `aria-current` is `accessibilityState.current`; `title` is the view's tooltip; the hidden scrollbar is `Scroll`'s `scrollbar={false}`; `scrollIntoView({ block: "nearest" })` is `reveal({ vertical: "nearest" })`; `onMouseDown` `preventDefault` (keep focus in the search field) is NSH's default, where a press does not move keyboard focus. `data-model-picker-rail*` attributes (DOM hooks) are not ported; the React fixture tags by them. The `group/rail` named group is a plain `group`. The global `:focus-visible` hover fill is `focus-visible:bg-interactive-hover` on inactive buttons. No React test covers this module |
```

## Lifted props

None. `useModelPickerSectionRail` is not admitted, but the rail takes its results (`sections`, `activeSectionKey`, `onJump`) as React's own props, and `model-picker-list` already computes them; only its `ModelPickerRailSection` type is imported (`import type`, no runtime edge).

## Needs from importers

None. `model-picker-list` passes every prop React's caller passes. It passes no `testID`, so the rail and its buttons carry none in the app.

## Behaviour test fixture

`host.params.integration=model-picker-list` makes this unit's harness fixture render `model-picker-list`'s own fixture (with its `state` param), for the test of the rail inside the list. It needs no registration of `model-picker-list`.

## Needs from other units

None.
