# theme-import-button registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ThemeImportButtonFixture } from "./fixtures/theme-import-button";
```

```tsx
  ["theme-import-button", ThemeImportButtonFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ThemeImportButtonFixture } from "./theme-import-button";
```

```ts
  ["theme-import-button", ThemeImportButtonFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/ThemeImportButton.tsx": {
      "module": "src/ui/theme-import-button.tsx",
      "exports": {
        "ThemeImportButton": "ThemeImportButton"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

Sorted in; `loader.svg` is committed.

```json
  "loader",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_loader from "./loader.svg";
```

```ts
  "loader": icon_loader,
```

## packages/nsh/DOCUMENTATION.md

```md
| Theme import button | `sections/openchamber/ThemeImportButton.tsx` | `src/ui/theme-import-button.tsx`: Browse themes (icon only, the label on a wide page; Importing theme… with a spinner while busy), the theme catalog dialog, picking a file with NSH's `Picker` (`.json`, `.jsonc`, `.octheme`), installing a theme package or importing a VS Code theme, success and error toasts, and the runtime-switch guard that drops a pick from another server | The theme system, the VS Code theme import, and the package check are props (Lifted props in `units/theme-import-button/registration.md`). The runtime's `themeFiles.pick` and the hidden file input are one `Picker.pickFiles` |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `importThemeFile?: (file: ThemeFile) => Promise<ThemeImportResult>` | `importVSCodeTheme(text, name)` of `lib/theme/vscode/import` passed to `useThemeSystem().importTheme`, with the `MAX_THEME_IMPORT_BYTES` check of `lib/theme/importErrors`; a `ThemeImportError` is answered as `{ ok: false, code }`. Absent: every import fails as invalid |
| `customThemesLoading?: boolean` | `useThemeSystem().customThemesLoading` of `contexts/useThemeSystem`. Absent: `false` |
| `isThemePackageFile?: (name: string) => boolean` | `isThemePackageFile` of `lib/theme/themePackage`. Absent: no file is a package |

`installer` keeps React's prop, as `{ busy, install(file) }` (the `dialog` of `useThemePackageInstaller` is rendered by its owner).

## Needs from other units

- `theme-catalog-dialog` (`./theme-catalog-dialog`): `ThemeCatalogDialog` with `pickFile`, `fileBusy`, `onClose`.
