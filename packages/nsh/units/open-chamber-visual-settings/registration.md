# open-chamber-visual-settings registration

## packages/nsh/harness/Harness.tsx

```tsx
import { OpenChamberVisualSettingsFixture } from "./fixtures/open-chamber-visual-settings";
  ["open-chamber-visual-settings", OpenChamberVisualSettingsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { OpenChamberVisualSettingsFixture } from "./open-chamber-visual-settings";
  ["open-chamber-visual-settings", OpenChamberVisualSettingsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/OpenChamberVisualSettings.tsx": {
      "module": "src/ui/open-chamber-visual-settings.tsx",
      "exports": {
        "OpenChamberVisualSettings": "OpenChamberVisualSettings"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Appearance settings | `sections/openchamber/OpenChamberVisualSettings.tsx` | `src/ui/open-chamber-visual-settings.tsx`: theme, font and density controls, localization, activity indicators and platform-dependent sections | The host supplies platform capabilities and device settings writes. Browser installation and Electron window controls are only shown when the host provides that capability. |
```

## Lifted props

| Prop | React source |
|---|---|
| `isMobile`, `isVSCode` | `useDeviceInfo` and `isVSCodeRuntime` |
| `showWindowControlsPosition` | `usesFramelessElectronChrome` or the host's matching window-controls capability |
| `showPwaInstallName`, `showPwaOrientation`, `showMobileKeyboardMode` | The combined web/desktop/VS Code checks, `usePwaDetection().browserTab`, and `supportsMobileKeyboardResizeContent` |
| `webFontsBlocked` | `useEnterpriseMode`; the existing setting is retained and the picker displays the same effective font as React |
| `animatedActivity` | `useSessionDisplayStore.animatedActivityIndicators` and `setAnimatedActivityIndicators` |
| `pwaAppName`, `defaultPwaAppName`, `pwaOrientation` | The resolved settings read and normalized display values |
| `saveSettings`, `applyInstallName`, `applyOrientation` | `updateDesktopSettings` and the platform callbacks that update the installed web app's manifest after saving. Locale selection uses the native locale runtime first, and writes only for that same runtime. |

No new icon names. Electron, web, VS Code and mobile availability remains supplied by the host. NSH defaults to native availability, so browser install rows and Electron-specific controls do not appear unless the host explicitly implements them.

## Keyboard and accessibility

- The select trigger is labelled by the setting and uses the shared native select for focus, arrow navigation, Enter, Escape and disabled options. A blocked web font cannot change the preference.
- Reset buttons are named for the individual setting and disabled when its current value already equals the default. The shared numeric stepper owns input validation, stepping and focus.
- The installed app name is a labelled input with a 64-character boundary. Enter and leaving the field commit the normalized name. Reset restores the supplied default and persists the empty override.
- The activity and scrollbar controls expose their labelled checkbox state. The window-control and font-weight chips expose their group label and selected state.

## Needs from other units

`settings-section` supplies `SettingsSection`, `SettingsTwoColumn`, `SettingsStackedField`, `SettingsCheckboxRow`, `SettingsFieldRow`, `SettingsChipGroup` and their shared class constants. The session activity section and checkbox expose their `testID`. `theme-appearance-picker` supplies the Theme appearance picker as a child with its existing contract.

## Fixture notes

The React fixture mounts the real settings component and seeds the stores, the theme context, and the response to the settings route. Its fixture controls exercise browser, installed web app, mobile, frameless desktop and VS Code conditions via their actual runtime readers. NSH receives the corresponding capability values. The original test's isolated Session activity section is present in both fixtures.
