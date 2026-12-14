# reference-filter-panel registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ReferenceFilterPanelFixture } from "./fixtures/reference-filter-panel";
```

```tsx
  ["reference-filter-panel", ReferenceFilterPanelFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReferenceFilterPanelFixture } from "./reference-filter-panel";
```

```ts
  ["reference-filter-panel", ReferenceFilterPanelFixture],
```

## packages/nsh/ui-units.json

```json
    "components/references/referenceFilterPanel.tsx": {
      "module": "src/ui/reference-filter-panel.tsx",
      "exports": {
        "ReferenceFilterPanel": "ReferenceFilterPanel"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Reference filter panel | `references/referenceFilterPanel.tsx` | `src/ui/reference-filter-panel.tsx`: full and icon triggers, radio groups, virtual saved-filter combobox and mobile list, local and provider label sections, and Clear all | Native hover tooltip for the browser `title`; see the remaining shared-control differences in `units/reference-filter-panel/registration.md`. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `providerLabelChoices` (`ReferenceFilterLabelChoices`) | The provider branch of `useLabelChoices` in `components/references/referenceFilterPanel.tsx`, backed by `useRepositoryLabelReader(true, directory)`. The caller supplies the current directory's loading, ready, error, or unsupported result. Omission hides the section as React does without a supported provider. An empty successful read supplies `{ status: "ready", items: [] }`. |
| `maxFilterLabels` (`number`, default 20) | `MAX_FILTER_LABELS` of `@/lib/source-control/repositoryFilterMemory` |

## Verification coverage

The React fixture uses the real panel, provider registry and runtime context. Its fake source-control API returns a bound repository and a pending, successful, failed, or unsupported label read. The NSH fixture supplies the resulting state as props. Both use the same state matrix and open surfaces through the same interactions.

| `referenceFilterPanel.searchable.test.tsx` | NSH assertion |
|---|---|
| Mobile All before names have loaded; desktop same | Each renders All as the only option and calls `onSelect("")`. |
| Mobile and desktop virtual windows | Each keeps All and Queue 1 visible and mounts fewer than 41 options. |
| Mobile and desktop search and choose | Only All and Queue 17 remain; choosing it calls `onSelect("f-17")` and closes. |
| Desktop search name and list/active option | The named, expanded combobox and listbox are present; All starts selected and keys follow the highlighted option while typing remains in the field. The headless accessibility dump does not expose the native control/active-descendant ref links. |
| Arrows and Ctrl+N/P beyond the initial window | The highlighted rows announce Queue 30 and Queue 29 respectively; Return calls `onSelect` with their exact IDs. |
| All and distinct whitespace-wrapped IDs by keyboard | All emits `""`; the third option emits `" f-1 "` without emitting `"f-1"`. |

## Needs from other units

- `action-toolbar`: export `PRESSED_CLASS`; the panel uses the same class string locally until it is exported.
- `reference-picker-row`: `ReferenceLabelChips` with React's `labels` and `max` props. The port imports the mapped unit, which is not present on this branch.
- `mobile-sheet-list`: `MobileSheetRow` needs children for the chips, JSX `meta` inside the button so its text contributes to the disclosure name, and an expanded state. `MobileSheetSearch` tags its wrapper; the editable child has no test ID.
- `dropdown-menu`: `DropdownMenuItem` needs an expanded state for the local label disclosure. `DropdownMenu` needs a popup positioner class slot for `positionerClassName`. The native menu needs to merge its expanded and popup states into the trigger's accessibility state so the desktop icon keeps its pressed state.
- `command`: the label list needs a slot ahead of the rows for the status and limit note, distinct search and list names, and a focusable search test ID. Until then the status and limit appear below the list.
- NSH accessibility represents popup presence as a boolean and has no `status` role. Loading, limit, and empty notices use polite live regions. Error uses the `alert` role.
- The native hover tooltip exposes the trigger title text. React uses the browser's title hint, which has no DOM node to tag for the layout comparison.
