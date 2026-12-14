# desktop-quake-mode-settings registration

## packages/nsh/harness/Harness.tsx

```tsx
import { DesktopQuakeModeSettingsFixture } from "./fixtures/desktop-quake-mode-settings";
```

```tsx
  ["desktop-quake-mode-settings", DesktopQuakeModeSettingsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { DesktopQuakeModeSettingsFixture } from "./desktop-quake-mode-settings";
```

```ts
  ["desktop-quake-mode-settings", DesktopQuakeModeSettingsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/DesktopQuakeModeSettings.tsx": {
      "module": "src/ui/desktop-quake-mode-settings.tsx",
      "exports": {
        "DesktopQuakeModeSettings": "DesktopQuakeModeSettings"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Desktop Quake mode settings | `sections/openchamber/DesktopQuakeModeSettings.tsx` | `src/ui/desktop-quake-mode-settings.tsx`: the Quake mode switch, the shortcut row (combo or Unassigned, the not-registered warning, Edit opening the one-chord recording dialog, Reset to the default), the window height select showing the nearest option as a percentage, and the replaced mini chat or app shortcut released after saving; `DesktopQuakeModeSettings.test.tsx` ported | React's fragment is one root view (the React fixture tags React's wrapper `div` the same way); the height select is the landed option-based `Select`. Its states, both fixtures and `interactions.json` drive the same states; the fixture formats the combo as React does on the running platform; `!font-normal` on the two buttons is written `font-normal`, which the class list resolves in React's order |
```

## Lifted props

- `shortcuts?: QuakeShortcutsModule` stands for `lib/shortcuts` (`formatShortcutForDisplay`, `getCustomizableShortcutActions`, `UNASSIGNED_SHORTCUT`). Absent, the combo shows its raw value and the recording dialog has no `quake_mode_global` action to edit, which is what React draws when that lookup finds nothing.
- `shortcutOverrides?: Record<string, string>` stands for the `shortcutOverrides` field of `stores/useUIStore`; absent, `{}` (the store's initial value), so the recorder sees no overrides.
- `setShortcutOverride?: (actionId: string, combo: string) => void` stands for that store's action; absent, nothing is overridden.
- `updateDesktopSettings?: (changes: { shortcutOverrides: Record<string, string> }) => Promise<DesktopSettingsWriteResult>` stands for `lib/persistence`'s write of the replaced shortcut; absent, nothing is written (React writes only after a replacement was chosen in the dialog).

## React fixture

- `SelectPopups` moves the height list's portal under `#fixture`, and `tagParts` gives its rows `<state>-item-<value>` test ids (the ids the landed `Select` draws) for the state whose trigger is expanded, so `desktop-quake-mode-settings-height-open` can compare the open list on both sides.
- The recording dialog stays out of the fixture: it is a window-level layer in NSH and a body portal in React, so the interaction proves the press and the frame around it without comparing `shortcut-recording-dialog`'s popup.
- The NSH fixture stands in for `lib/shortcuts` and formats a combo as React does on the running platform (glyphs on macOS, words elsewhere), so both sides draw the same string on the macOS and the GTK stand.

## Needs from other units

- `settings-section`: `SettingsCheckboxRow` (`checked`, `onChange`, `disabled`, `label`, `info`, `ariaLabel`, `settingsItem`, `testID`), `SettingsFieldRow` (`label`, `info`, `description` as an element, `testID`, children), `SETTINGS_SELECT_ROW_TRIGGER_CLASS`.
- `shortcut-recording-dialog`: `ShortcutRecordingDialog` with `action`, `overrides`, `onSave`, `onOpenChange`, `maxChords`, `maxKeys`.

## Gaps

- The replaced-shortcut path of `handleRecorderSave` (release the mini chat combo, unassign any other action) runs only from the recording dialog's save, which belongs to `shortcut-recording-dialog`; the behavior test presses Edit and Cancel but not a recorded chord. `DesktopQuakeModeSettings.test.tsx` has no test of it either.
- No state carries translated text: every string this unit shows is a `t()` constant, so the fixture locale is the page's; the narrow frame wraps the longest string React shows (the not-registered warning) instead.
