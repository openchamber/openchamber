# general-workspace-settings registration

## packages/nsh/harness/Harness.tsx

```tsx
import { GeneralWorkspaceSettingsFixture } from "./fixtures/general-workspace-settings";
```

```tsx
  ["general-workspace-settings", GeneralWorkspaceSettingsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { GeneralWorkspaceSettingsFixture } from "./general-workspace-settings";
```

```ts
  ["general-workspace-settings", GeneralWorkspaceSettingsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/GeneralWorkspaceSettings.tsx": {
      "module": "src/ui/general-workspace-settings.tsx",
      "exports": {
        "GeneralInterfaceSettings": "GeneralInterfaceSettings",
        "GeneralFilesAndTerminalSettings": "GeneralFilesAndTerminalSettings",
        "GeneralConnectionAndPrivacySettings": "GeneralConnectionAndPrivacySettings"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| General workspace settings | `sections/openchamber/GeneralWorkspaceSettings.tsx` (settings from the shared `useUIStore` and `useConfigStore` through the state binding, `parseVimMappings`, `isTerminalShell`, `railDockOf`, `updateDesktopSettings`) | `src/ui/general-workspace-settings.tsx`: `GeneralInterfaceSettings` (session tabs, layout animations, edge peek, browser panel links and live tab limit on the desktop shell, scrollbars, tracker links; the mobile tabs settings on a phone), `GeneralFilesAndTerminalSettings` (keymap, vim mappings with their invalid lines, tree side, rail position, auto save, move confirmation, dotfiles, file preview; the terminal shell list read from the runtime and refreshed on a runtime switch, login shell, close on exit, open on project action, quick keys), `GeneralConnectionAndPrivacySettings` (message transport with its description, usage reports off under enterprise mode or Do Not Track) | The runtime checks, the device, the hidden-files preference, the shell list, the shortcut labels, the enterprise policy and the file-preview window event are lifted props (see the unit's `registration.md`); `rows`, `spellCheck` and `dir` on the vim mappings (the text area is a left-to-right view) |
```

## Lifted props

| Component | Prop | Stands for |
|---|---|---|
| all | `isMobile`, `isVSCode`, `isDesktopShell` | `useDeviceInfo().isMobile` (`lib/device.ts`), `isVSCodeRuntime()`, `isDesktopShell()` (`lib/desktop.ts`) |
| `GeneralFilesAndTerminalSettings` | `directoryShowHidden`, `setDirectoryShowHidden` | `useDirectoryShowHidden()` and `setDirectoryShowHidden` (`lib/directoryShowHidden.ts`) |
| `GeneralFilesAndTerminalSettings` | `listShells` | `useRuntimeAPIs().terminal.listShells`; absent, no shells besides Automatic |
| `GeneralFilesAndTerminalSettings` | `shortcutLabels` | `formatShortcutForDisplay('ctrl')` and `('alt')` (`lib/shortcuts`, not admitted); absent, the key names `Ctrl` and `Alt` |
| `GeneralFilesAndTerminalSettings` | `onFileViewerPreviewChange` | the `openchamber:file-viewer-preview-mode-changed` window event React dispatches |
| `GeneralConnectionAndPrivacySettings` | `enterpriseMode`, `doNotTrack` | `useEnterpriseMode()` and `useEnterprisePolicyStore` `doNotTrack` |

## Needs from other units

- `settings-section`: `SettingsSection` (`title`, `settingsItem`, `contentClass`, `testID`), `SettingsFieldRow`, `SettingsStackedField` (`description`, `descriptionPlacement`, `class`), `SettingsCheckboxRow` (React's props plus `testID` and `class`), `SettingsChipGroup` (`accessibilityLabel`, `testID`), and the class constants this unit imports.
- `mobile-workspace-tabs-settings`: `MobileWorkspaceTabsSettings` without props.
