# Finished worktrees settings registration

## packages/nsh/harness/Harness.tsx

```tsx
import { FinishedWorktreesSettingsFixture } from "./fixtures/finished-worktrees-settings";
import { finishedWorktreesSettingsStates } from "../src/ui/finished-worktrees-settings.states";
  ["finished-worktrees-settings", FinishedWorktreesSettingsFixture],
  ...finishedWorktreesSettingsStates.map(({ id }) => [id, FinishedWorktreesSettingsFixture] as const),
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { FinishedWorktreesSettingsFixture } from "./finished-worktrees-settings";
import { finishedWorktreesSettingsStates } from "../../../src/ui/finished-worktrees-settings.states";
  ["finished-worktrees-settings", FinishedWorktreesSettingsFixture],
  ...finishedWorktreesSettingsStates.map(({ id }) => [id, FinishedWorktreesSettingsFixture] as const),
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/FinishedWorktreesSettings.tsx": {
      "module": "src/ui/finished-worktrees-settings.tsx",
      "exports": {
        "FinishedWorktreesSettings": "FinishedWorktreesSettings"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Finished worktrees settings | `sections/openchamber/FinishedWorktreesSettings.tsx` | `src/ui/finished-worktrees-settings.tsx`: both archive preferences read and write the shared UI store; the section, checkbox rows and info hint use the Settings primitives | The native accessibility API has no `tooltip` role. The parent controls section availability; the React component has no direct unit test. |
```

## Lifted props

None. `@/stores/useUIStore` is already admitted. The port uses its two preference selectors and setters.

## Needs from other units

`settings-section` owns the native `SettingsSection` and `SettingsCheckboxRow` exports. The two fixtures match their control IDs using the section and row `settingsItem` values. The section and rows use the anchor as their `testID`. Each nested checkbox uses `<anchor>-checkbox`, and the section's info trigger and popup use `<anchor>-info-trigger` and `<anchor>-info-content`.

The info trigger is a named button with expanded state. It opens on keyboard focus, 600 ms after hover, and on touch. Activation toggles it, and Escape or an outside press dismisses it. NSH's base tooltip does not open on macOS keyboard focus or handle Escape on its own.

The row is a named toggle button. Tab reaches the row and then the nested checkbox. Space and Enter activate the row; Space activates the checkbox and Enter leaves it alone. Pressing the nested checkbox calls the setting action once. The React checkbox has no independent accessible name here because neither row passes `ariaLabel`. Neither preference is ever disabled.

## Capture states

Both fixtures register each state ID as a fixture alias. Each alias starts with a fresh view of the same singleton store, so its checked state can differ without changing the others. The bare unit alias shows the base frame for `react.light.layout.json` and `react.dark.layout.json`. Capture the other state aliases separately, then play `interactions.json` from each listed `from` alias. The tooltip opens through the real control, including in the narrow and translated RTL frames.
