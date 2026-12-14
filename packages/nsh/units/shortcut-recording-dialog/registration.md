# Shortcut recording dialog

## `packages/nsh/harness/Harness.tsx`

```tsx
import { shortcutRecordingFixtures } from "./fixtures/shortcut-recording-dialog";
  ...shortcutRecordingFixtures,
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { shortcutRecordingFixtures } from "./shortcut-recording-dialog";
  ...shortcutRecordingFixtures,
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/openchamber/ShortcutRecordingDialog.tsx": {
      "module": "src/ui/shortcut-recording-dialog.tsx",
      "exports": {
        "ShortcutRecordingDialog": "ShortcutRecordingDialog"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Shortcut recording dialog | `sections/openchamber/ShortcutRecordingDialog.tsx` | `src/ui/shortcut-recording-dialog.tsx`: recorder focus, modifier preview, two-chord timer, conflict messages, Confirm and Cancel | The shortcut catalog and browser shortcut policy come from the caller until `lib/shortcuts` is admitted. NSH hardware key events have no IME composition flag and may omit the physical key code. |
```

## Lifted props

These optional props are the seam for `@/lib/shortcuts`. The dialog still owns when a conflict appears, blocks a save, or replaces another shortcut.

| Prop | Value when omitted |
|---|---|
| `shortcutToken` | NSH's logical key and physical code form the recorded token. A platform that reports no physical code uses the logical key. |
| `formatShortcutForDisplay` | NSH key labels with the recorder's keycap separators. |
| `getShortcutBindingConflicts` | No catalog conflicts. The Settings caller must supply the catalog lookup to detect existing and protected bindings. |
| `isShortcutAvailable` | Reads Overview availability from the shared UI store for an Overview conflict. Other replacements returned by the caller are treated as available. |
| `isMenuAcceleratorCombo` | Checks for one chord with a non-Shift modifier and a key NSH's keymap supports. |
| `isRiskyBrowserShortcut` | No browser warning. The caller must supply the browser policy to show it. |

NSH's `platform.os` replaces `@/lib/utils`'s `isMacOS()`. The existing shared UI store supplies `overviewFeatureAvailable`; it needs no lifted prop.

## Fixture states

Starting states are registered as individual fixtures because a modal takes the overlay of its window. The base is 640 × 420. Use 360 × 420 for `shortcut-recording-dialog-narrow` and `shortcut-recording-dialog-rtl`. The RTL fixture loads Arabic on both sides. `interactions.json` records the state changes on top of those starting states and is also the input to the NSH behavior tests.

The React catalog does not emit `contextual-prefix`, so there is no React fixture for that warning. The modifier-held preview is covered by the recording-state test; the comparison step format can press and release a key, but cannot keep it held during a capture.

The differential scenarios exercise a valid native menu accelerator and a single-chord browser warning. The warning leaves Confirm enabled.
