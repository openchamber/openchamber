# desktop-app-settings: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { DesktopAppSettingsFixture } from "./fixtures/desktop-app-settings";
```

```tsx
  ["desktop-app-settings", DesktopAppSettingsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { DesktopAppSettingsFixture } from "./desktop-app-settings";
```

```ts
  ["desktop-app-settings", DesktopAppSettingsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/openchamber/DesktopAppSettings.tsx": {
      "module": "src/ui/desktop-app-settings.tsx",
      "exports": {
        "DesktopAppSettings": "DesktopAppSettings",
        "DesktopQuickAccessSettings": "DesktopQuickAccessSettings"
      }
    },
```

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| desktop-app-settings | `components/sections/openchamber/DesktopAppSettings.tsx` | `src/ui/desktop-app-settings.tsx` | The dock badge and shortcut overrides are the admitted `useUIStore`; the saved menu-bar and native-frame settings are read with the admitted `loadDesktopSettings`, and a replaced shortcut is written with `updateDesktopSettings`. The Electron bridge (`lib/desktop.ts`), the server service, the restart drafts store, the Quake mode hook and the shortcut helpers are lifted (below). Each toggle is optimistic and rolls back with React's error messages; the menu-bar and native-frame drafts publish to the restart drafts as React's effect does and clear on unmount. `DesktopAppSettings` wraps its two sections in one column `View` with the `testID`; the settings section is `<testID>-section`. `oc-tile-inset` is `bg-tile-inset`; `<kbd>` is a `View` with a `Text`; `!font-normal` is `font-normal`. |
```

## Lifted props

| Prop | On | Stands for (packages/ui module) | Absent |
|---|---|---|---|
| `desktop.isShell`, `isLocalOrigin`, `platform` | both | `isDesktopShell()`, `isDesktopLocalOriginActive()`, `window.__OPENCHAMBER_PLATFORM__` (`lib/desktop.ts`) | not a desktop shell: nothing is drawn |
| `desktop.get/setLaunchAtLogin`, `get/setMinimizeToTray`, `get/setKeepAwake`, `get/setMiniChatGlobalShortcut`, `restart` | both | `getDesktopLaunchAtLogin` … `setDesktopMiniChatGlobalShortcut`, `restartDesktopApp` (same) | unsupported |
| `serverService` | `DesktopAppSettings` | `isDesktopServerServiceActive()` (`lib/desktopServerService.ts`) with `useDesktopServerService` (`hooks/useDesktopServerService.ts`); present means the server section is shown | no server section |
| `restartDrafts.setDraft`, `networkBlocked`, `save` | `DesktopAppSettings` | `useDesktopRestartDrafts` `setDraft`, `blocked.network`, `saveDesktopRestartDrafts` (`components/sections/openchamber/desktopRestartDrafts.ts`) | drafts are not shared; saving fails |
| `quake(onError)` | `DesktopQuickAccessSettings` | `useDesktopQuakeMode(isLocalDesktop, setError)` (`components/sections/openchamber/useDesktopQuakeMode.ts`), returned as an accessor | Quake mode unsupported |
| `shortcuts.format`, `miniChatAction`, `unassigned` | `DesktopQuickAccessSettings` | `formatShortcutForDisplay`, `getCustomizableShortcutActions().find(mini_chat_global)`, `UNASSIGNED_SHORTCUT` (`lib/shortcuts`) | the raw combo; no recorder action; an empty override |

## Needs from other units

- Not written yet, used with React's names and props (`contentClassName` as `contentClass`, plus `testID` on `SettingsSection`, `SettingsCheckboxRow`, `SettingsFieldRow`): `settings-section` (`SettingsSection`, `SettingsCheckboxRow`, `SettingsFieldRow`, `SETTINGS_HELPER_CLASS`, `SETTINGS_OPTION_STACK_CLASS`), `desktop-server-settings` (`DesktopServerSection`), `desktop-quake-mode-settings` (`DesktopQuakeModeSettings`), `shortcut-recording-dialog` (`ShortcutRecordingDialog`).
