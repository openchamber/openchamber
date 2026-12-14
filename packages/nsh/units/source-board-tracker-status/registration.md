# source-board-tracker-status registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SourceBoardTrackerStatusFixture } from "./fixtures/source-board-tracker-status";
  ["source-board-tracker-status", SourceBoardTrackerStatusFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SourceBoardTrackerStatusFixture } from "./source-board-tracker-status";
  ["source-board-tracker-status", SourceBoardTrackerStatusFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sourceBoard/SourceBoardTrackerStatus.tsx": {
      "module": "src/ui/source-board-tracker-status.tsx",
      "exports": {
        "SourceBoardTrackerStatus": "SourceBoardTrackerStatus"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "checkbox-blank-circle",
  "record-circle",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_checkbox_blank_circle from "./checkbox-blank-circle.svg";
import icon_record_circle from "./record-circle.svg";
  "checkbox-blank-circle": icon_checkbox_blank_circle,
  "record-circle": icon_record_circle,
```

## packages/nsh/DOCUMENTATION.md

```md
| Source board tracker status | `sourceBoard/SourceBoardTrackerStatus.tsx` | `src/ui/source-board-tracker-status.tsx`: scope-bound workflow reads and writes, ordered menu, status pill and busy state | The host supplies tracker methods and provider capability. Dropdown radio rows use the shared menu's label and checked state; the menu needs custom item content for the small category glyphs. |
```

## Lifted props

| Prop | React source |
|---|---|
| `tracker` | `useRuntimeAPIs().trackers.states` and `.updateState`; unavailable calls leave the pill read-only |
| `stateUpdate` | `useTrackerDescriptor(item.provider).capabilities.stateUpdate` |
| `compareNames` | Optional host collation for the React `localeCompare` tie-breaker; category and position ordering always precede it |

## Keyboard and focus

The editable pill is named "Status: {status}. Change it". Tab focuses it, the focus ring appears on keyboard focus, and Enter or Space opens the radio menu. The shared menu owns arrow and Ctrl+N/P movement, Escape, and focus return. Selecting the current state makes no write. The trigger has no activation while a write is pending. A read-only pill has no button semantics.

## Needs from other units

- `reference-preview`: `StatePill` with `icon`, `color`, `label` and `trailing`, including a translucent background derived from the supplied color.
- `dropdown-menu`: radio items currently take a string label only. A custom radio item child is needed to add the category glyph without losing the radio role or shared keyboard navigation. The pill itself already renders its state glyph and color.

## Fixture notes

Both fixtures supply the same shuffled workflow and the same read and write outcomes. The real React component reads them through `RuntimeAPIContext` and the seeded provider registry. The NSH behavior test asserts the three site-binding cases and the complete category/position/name order from the two React test files.
