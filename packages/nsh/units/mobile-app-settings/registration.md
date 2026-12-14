# Mobile app settings registration

## packages/nsh/harness/Harness.tsx

```tsx
import { mobileAppSettingsFixtures } from "./fixtures/mobile-app-settings";
  ...mobileAppSettingsFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { mobileAppSettingsFixtures } from "./mobile-app-settings";
  ...mobileAppSettingsFixtures,
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/MobileAppSettings.tsx": {
      "module": "src/ui/mobile-app-settings.tsx",
      "exports": {
        "MobileAppSettings": "MobileAppSettings"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Mobile app settings | `components/sections/openchamber/MobileAppSettings.tsx` | `src/ui/mobile-app-settings.tsx`: device-local screen-awake choices and their info hint | The host supplies the wake capability. The section edits the preference; the host applies it to the device. |
```

## Lifted props

- `canKeepScreenAwake?: boolean` carries the result of `canKeepScreenAwake()` from `@/lib/platform`. Omission hides the section, as on web, Electron, VS Code, and hosted mobile. Capacitor iOS and Capacitor Android with wake-lock support provide `true`. A Native Shell host can provide `true` when it can honor the setting.

The admitted `@/stores/useUIStore` supplies the selected value and the setter. `infoDefaultOpen` seeds the fixture's open hint without making it stay open.

## Needs from other units

- `settings-section` (W5) supplies `SettingsSection`, `SettingsFieldRow`, and `SettingsChipGroup`. The port uses `testID` on each primitive and on each `SettingsChipGroup` option. `SettingsFieldRow` forwards `infoTriggerTestID`, `infoTestID`, and `infoDefaultOpen` to its info hint so the real trigger and popup can be tested.
- The info button is named by `settings.common.infoAria` and exposes its expanded state. Hover and keyboard-visible focus open it. Click, tap, Enter, and Space toggle it; Escape and an outside press close it. The chips are individually tabbable buttons in a named group. Enter and Space activate the focused chip; arrow keys leave focus and selection in place. All 3 chips remain enabled, including the selected chip. Unsupported devices have no controls.

## Fixture entries

Both registries expose `mobile-app-settings`, `mobile-app-settings-selected-working`, `mobile-app-settings-selected-always`, `mobile-app-settings-unavailable`, and `mobile-app-settings-rtl`. The base captures the default and narrow frames. The remaining entries seed the same real store in separate mounts, since React has one setting per document. The Arabic entry opens the real info hint for the long translated text.
