# keyboard-shortcuts-settings registration

## packages/nsh/harness/Harness.tsx

```tsx
import { KeyboardShortcutsSettingsFixture } from "./fixtures/keyboard-shortcuts-settings";
```

```tsx
  ["keyboard-shortcuts-settings", KeyboardShortcutsSettingsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { KeyboardShortcutsSettingsFixture } from "./keyboard-shortcuts-settings";
```

```ts
  ["keyboard-shortcuts-settings", KeyboardShortcutsSettingsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/KeyboardShortcutsSettings.tsx": {
      "module": "src/ui/keyboard-shortcuts-settings.tsx",
      "exports": {
        "KeyboardShortcutsSettings": "KeyboardShortcutsSettings"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "keyboard",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_keyboard from "./keyboard.svg";
```

```ts
  "keyboard": icon_keyboard,
```

## packages/nsh/DOCUMENTATION.md

```md
| Keyboard shortcuts settings | `sections/openchamber/KeyboardShortcutsSettings.tsx` | `src/ui/keyboard-shortcuts-settings.tsx`: search by label, id and binding; Find by key (a focused capture view records up to two chords through the recording dialog's `updateShortcutRecordingState`, Escape clears, shortcuts suspended while it records); the All / Assigned / Unassigned chips; Reset all behind the confirm dialog; per category the action rows with binding, Edit, Reset or Clear; the recording dialog; the desktop global shortcuts read for the recorder | `@xl:max-w-[30.25rem]` is always applied (no container queries); the search field's padding moves to the text (`inputClass`) and the field is disabled instead of read-only while recording, since a focused native input reports no keys; `title` on Find by key; the rows' `data-settings-item` search anchors except the first section's. The fixture's `lib/shortcuts` is `harness/fixtures/keyboard-shortcuts-catalog.ts`, a snapshot of `config.ts`'s entries, with non-Mac labels: React on macOS shows ⌘ and ⇧ there |
```

## Lifted props

- `shortcuts?: KeyboardShortcutsModule` stands for `lib/shortcuts` (`formatShortcutForDisplay`, `getCustomizableShortcutActions`, `getEffectiveShortcutBinding`, `isShortcutAvailable`, `isSingleChordShortcut`, `normalizeCombo`, `shortcutMatchesRecordedCombo`, `shortcutRegistry.suspend`, `UNASSIGNED_SHORTCUT`). Absent, no actions are listed and the page says nothing matches.
- `desktop?: KeyboardShortcutsDesktop` stands for `lib/desktop` (`getDesktopMiniChatGlobalShortcut`, `getDesktopQuakeMode`, `setDesktopMiniChatGlobalShortcut`, `setDesktopQuakeModeShortcut`). Absent, no desktop global shortcuts, as React off the desktop.
- `updateDesktopSettings?` defaults to `@/lib/persistence`'s (admitted); the prop lets a fixture see what is persisted.
- `lib/settings/search` (`shortcutSearchItemId`) is not used: its value only names a DOM search anchor.

## Needs from other units

- `settings-section`: `SettingsSection` (`title`, `settingsItem`, `testID`, children), `SettingsFieldRow` (`label`, `controlClass`, `testID`, children), `SettingsChipGroup` (`value`, `onChange`, `options`, `accessibilityLabel`, `testID`).
- `shortcut-recording-dialog`: `ShortcutRecordingDialog` (`action`, `overrides`, `maxChords`, `onSave`, `onOpenChange`) and `updateShortcutRecordingState` with React's signature.
- `confirm-dialog`: `useConfirmDialog(strings, testID)` as landed.

## Fixture notes

Escape in the search field clears a typed query, as React's `onKeyDown` does: the unit binds Escape only while the field has focus, holds text and is not recording, since the ported `Input` has no key handler. The React fixture tags the recording badge (`-recording`) as the NSH unit does.

The React fixture's wrapper carries `SettingsPageLayout`'s rule that the page's first section has no top padding. Without it React draws 40 px above the first heading that the live page does not have. The NSH unit wraps its sections in one view, so `first:pt-0` gives the same result.

An action's name has a 16.1875 px line instead of the shared label's 1.2 (16.2 px), because Chrome rounds a line down to 1/64 px. Over the whole list of rows the difference adds up to more than a pixel. Its `py-[3px] -my-[3px]` is React's `oc-truncate`: room for the tails of letters without a taller row. `SettingsFieldRow` still clips them in the view around a custom label.

`keyboard-shortcuts-catalog.ts` needs a new entry whenever `lib/shortcuts/config.ts` gains a customizable action. A missing one shortens the list by a row and fails the height tests.
