# theme-appearance-picker registration

## packages/nsh/harness/Harness.tsx

```
import { ThemeAppearancePickerFixture } from "./fixtures/theme-appearance-picker";
  ["theme-appearance-picker", ThemeAppearancePickerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { ThemeAppearancePickerFixture } from "./theme-appearance-picker";
  ["theme-appearance-picker", ThemeAppearancePickerFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "download",
  "loader",
  "moon",
  "sun",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_download from "./download.svg";
import icon_loader from "./loader.svg";
import icon_moon from "./moon.svg";
import icon_sun from "./sun.svg";
  "download": icon_download,
  "loader": icon_loader,
  "moon": icon_moon,
  "sun": icon_sun,
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/ThemeAppearancePicker.tsx": {
      "module": "src/ui/theme-appearance-picker.tsx",
      "exports": {
        "ThemeAppearancePicker": "ThemeAppearancePicker"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ThemeAppearancePicker | `components/sections/openchamber/ThemeAppearancePicker.tsx` | `src/ui/theme-appearance-picker.tsx` | Uses the theme bridge for preferences and the picker dependencies for import, previews, settings sections and chips. Native file-drop events replace the DOM drag handlers. The scroll mask follows NSH scroll geometry. The list opens with the selected row centred on a row boundary clear of the fade, as React's `revealSelected` does, and scrolls to it again only when a resize hides it. |
```

## Lifted props

- `themeSystem`: `useThemeSystem()` result. Without an override the picker uses the admitted `ThemeSystemContext`, supplied by the theme bridge.
- `isMobile`: the result of `useDeviceInfo().isMobile`; absent uses the desktop layout.
- `variantTab` and `onVariantTabChange`: the chosen variant and setter from `useThemeVariantTabStore`; absent keeps the same automatic initial variant and tracks changes within the picker.
- `exportTheme`: `saveFile(await downloadThemePackage(themeId))`. The error toast handles both a failed save and an unavailable host exporter.
- `isThemePackageFile`: the host's package classifier from `lib/theme/themePackage`, applied to the dropped filename.
- `importThemeFile`: the import action passed to `ThemeImportButton` for non-package files.

## Needs from other units

- `settings-section`: `SettingsSection` with `settingsItem`, `info` and `headerAction`; `SettingsChipGroup` with rich option labels and an accessible group name.
- `settings-cards`: `SettingsCardSearch` with its `-input` test ID.
- `theme-schematic`: `ThemeSchematic` with `theme`, `splitWith`, `layout` and width classes.
- `theme-import-button`: `ThemeImportButton` with the installer, loading state, file classifier and native import action.
- `use-theme-package-installer`: `useThemePackageInstaller` with `install`, `busy` and `dialog`.

The React module has no dedicated test file. The reference mounts it with the actual theme, runtime, and language providers. Search results, previews and pending deletion are reached through the interactions file. Native drag enter has no matching step in the fixture runner. The phone layout and import dialogs depend on the device and installer fixtures. Runtime comparison is pending.

