# useModelPickerSectionRail for NSH

Port of `packages/ui/src/components/model-picker/useModelPickerSectionRail.ts` to `src/ported/components/model-picker/useModelPickerSectionRail.ts`. Both exports keep their names. `useModelPickerSectionRail` is React's code unchanged and runs under `useHook` (`src/state/hooks`); `ModelPickerRailSection` is unchanged.

## What was replaced

| React | NSH |
|---|---|
| `pickRowTooltipPlacement(row: Element \| null, hasStartRail)` reads `row.getBoundingClientRect()` | `row: RowTooltipAnchor \| null`, `{ left, right, rightToLeft }`: the row's left and right edges in window coordinates. Take them from `ViewRef.measure()` (`pagePosition.x`, plus `bounds.width` for the right edge) or from `onLayout` of a row placed in a full-width list. |
| `isRightToLeft(row)` (`lib/i18n/runtime`, the element's computed direction) | `row.rightToLeft`. The caller passes `direction() === "rtl"` from `src/lib/i18n`, or the row's own direction where it differs. |
| `window.innerWidth` | A third parameter, `viewportWidth`, defaulting to `windowSize().width` from `nsh`. |

The 320 px tooltip width, the 20 px row offset and the 44 px rail extra are React's numbers.

## Not ported

Nothing. The section list, the top-section search over virtual items, sticky and active keys, the pinned jump and `clearPinned` are React's logic.

## Who should import it

- `model-picker-list` (`components/model-picker/ModelPickerList.tsx`): `useModelPickerSectionRail` and `pickRowTooltipPlacement`.
- `model-picker-section-rail` (`components/model-picker/ModelPickerSectionRail.tsx`): the `ModelPickerRailSection` type.

## Tests

packages/ui has no test of this module. `tests/ported/components/model-picker/useModelPickerSectionRail.test.ts` covers: tooltip placement on the right, then the left, then none; the start rail's extra room on its own side in LTR and RTL; sections from headers with row and provider; the stuck and active section from the first row on screen; the first header when nothing is on screen, unless unselected models are included; a jump expanding a collapsed section, scrolling to its header and selecting its first model; the pin lasting for the same query and clearing on a new query or `clearPinned`; and no sections without the rail.
