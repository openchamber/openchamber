# Archive all dropdown

## Lifted props

None. The component uses the NSH translation runtime and has no store or runtime dependency. `defaultOpen` and `tooltipOpen` seed the fixture without changing the default closed state.

## Needs from other units

The shared dropdown would need a popup-specific test ID to include the menu surface in direct box comparisons. The trigger, both item rows and tooltip have individual IDs.

## Interaction contract

The icon is a button named by `vscodeLayout.actions.archiveAllAria`. Pointer and touch presses toggle the menu. Keyboard focus shows the focus fill and tooltip. Enter, Space and ArrowDown open at the first item; ArrowUp opens at the last. Arrows and Ctrl+N/P move the highlight. Escape closes the menu and returns keyboard focus to the trigger. A pointer press outside dismisses the menu.

The two items have the menuitem role and use the translated Archive all and Cancel labels. Archive calls `onArchiveAll` once when supplied. Cancel, Escape and pressing outside call nothing. Both items close the menu on selection, even without a callback. React has no disabled, loading, error or selected branch for this component and no colocated tests.

The React fixture seeds the narrow menu with a mouse-down on its real trigger and the RTL tooltip with a mouse move. Interactive steps dismiss the seeded menu before opening another instance. The German catalog exercises the longer translated tooltip text; the RTL frame sets direction independently of locale.

The interaction schema has no touch-hold step. The headless test covers the 600 ms hold and timed dismissal separately.

## packages/nsh/harness/Harness.tsx

```tsx
import { ArchiveAllDropdownFixture } from "./fixtures/archive-all-dropdown";
  ["archive-all-dropdown", ArchiveAllDropdownFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { ArchiveAllDropdownFixture } from "./archive-all-dropdown";
  ["archive-all-dropdown", ArchiveAllDropdownFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/ArchiveAllDropdown.tsx": {
      "module": "src/ui/archive-all-dropdown.tsx",
      "exports": {
        "ArchiveAllDropdown": "ArchiveAllDropdown"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Archive all dropdown | `session/ArchiveAllDropdown.tsx` | `src/ui/archive-all-dropdown.tsx`: archive and cancel menu with a delayed trigger tooltip | The shared native dropdown does not expose an ID for the popup surface. The fixture measures the two item rows and the tooltip. |
```
