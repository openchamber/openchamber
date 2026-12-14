# settings-project-selector registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SettingsProjectSelectorFixture } from "./fixtures/settings-project-selector";
  ["settings-project-selector", SettingsProjectSelectorFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SettingsProjectSelectorFixture } from "./settings-project-selector";
  ["settings-project-selector", SettingsProjectSelectorFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/shared/SettingsProjectSelector.tsx": {
      "module": "src/ui/settings-project-selector.tsx",
      "exports": {
        "SettingsProjectSelector": "SettingsProjectSelector"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Settings project selector | `sections/shared/SettingsProjectSelector.tsx` | `src/ui/settings-project-selector.tsx`: Global or a checkout in sidebar order on the current machine, through a desktop select or a searchable mobile sheet | The host supplies the current Settings target, the ordered projects with their display metadata, and the Settings-only selection function. The selector does not change the active workspace project. |
```

## Lifted props

- `area`, `target` and `onSelectTarget` are `SettingsTargetAreaContext`, the result of `useSettingsTarget`, and `SettingsTargetSelection`. The default area is `opencode`. An empty target has no picker. A Global choice passes the current machine and null for the directory.
- `projectChoices` is the ordered local output of `useProjectsInSidebarOrder` filtered to local projects, or the deduplicated reported checkouts of the current node with `useNodesStore` names and `locationOf` path labels. Pass the original project icon, image, background and color through to `ProjectLabel`. `activeCheckout` is the resolved record for a selected directory outside that list; it retains the node label and the native machine path.
- `theme` is `useThemeSystem().currentTheme`; absent, the built-in theme for the current scheme is used.
- `isVSCode` is `isVSCodeRuntime()`. The picker is absent in VS Code, and also when no project target exists. Web and Electron use a select; hosted mobile and Capacitor use the sheet. Native Shell follows the shared mobile store.

## Needs from other units

- `draft-target-selectors`: `ProjectLabel` and `ProjectPickerSheet` take React's props. The picker also needs `testID` as a prefix for the dialog (`-sheet`), input (`-search`) and each row (`-item-<project id>`).

## Controls

- The desktop trigger is named Switch project and has the combo box role. Enter or Space opens it, arrows move through the options, and Escape returns focus to the trigger. Choosing a row changes the Settings target only. The selected project remains selected when dismissed with Escape.
- The mobile trigger is an expandable button. Activating it opens a dialog named Project with the search input; row activation selects and dismisses, and Escape dismisses without applying a choice. All 55 fixture projects remain searchable and selectable in sidebar order.
