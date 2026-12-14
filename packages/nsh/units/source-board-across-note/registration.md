# Registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SourceBoardAcrossNoteFixture } from "./fixtures/source-board-across-note";
  ["source-board-across-note", SourceBoardAcrossNoteFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SourceBoardAcrossNoteFixture } from "./source-board-across-note";
  ["source-board-across-note", SourceBoardAcrossNoteFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sourceBoard/SourceBoardAcrossNote.tsx": {
      "module": "src/ui/source-board-across-note.tsx",
      "exports": {
        "SourceBoardAcrossNote": "SourceBoardAcrossNote"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Source board across note | `sourceBoard/SourceBoardAcrossNote.tsx` | `src/ui/source-board-across-note.tsx`: exclusion count, dropdown and all six reason codes | The provider registry is not admitted to NSH. The caller supplies its display labels; unknown providers use the React fallback. |
```

## Lifted props

`providerLabels?: ReadonlyMap<string, string>` carries the display labels from `@/lib/source-control/providers/registry` (`useSourceControlProviders`). A missing entry uses the admitted `unknownProviderDescriptor`, so the provider ID remains visible. With no requested provider, the translation receives an empty provider name.

## Needs from other units

`DropdownMenu` does not expose the popup's test ID or accessible name separately from the trigger. Both fixtures tag the label, rows and text cells inside the popup. The popup uses the shared menu's accessibility and styling.

## Fixtures

Both fixtures switch to Arabic and render the same frames and provider labels. The React fixture activates the real trigger to show the initial open state and tags the real popup contents. The interaction scripts exercise the same trigger after that initial state is dismissed. The component has no disabled or loading state and the reason rows are informational. There are no React tests for this module.

The verification batch generates `react.light.layout.json` and `react.dark.layout.json` before running the layout assertions or snapshots.
