# theme-catalog-dialog registration

The dialog is modal and always open, so each state is its own fixture unit: one `ThemeCatalogDialogFixture` under every state id, picking its state from `host.params.unit` in NSH and from the page's `unit` query parameter in React. Steps past the search (a package, its variants, an import) are reached by the plays in `interactions.json`.

## packages/nsh/harness/Harness.tsx

```
import { ThemeCatalogDialogFixture } from "./fixtures/theme-catalog-dialog";
  ["theme-catalog-dialog", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-loading", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-empty", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-error", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-package-pending", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-package-error", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-unreadable", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-import-fail", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-file-busy", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-mobile", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-narrow", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-rtl", ThemeCatalogDialogFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { ThemeCatalogDialogFixture } from "./theme-catalog-dialog";
  ["theme-catalog-dialog", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-loading", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-empty", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-error", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-package-pending", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-package-error", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-unreadable", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-import-fail", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-file-busy", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-mobile", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-narrow", ThemeCatalogDialogFixture],
  ["theme-catalog-dialog-rtl", ThemeCatalogDialogFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "arrow-left",
  "file-upload",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_arrow_left from "./arrow-left.svg";
import icon_file_upload from "./file-upload.svg";
  "arrow-left": icon_arrow_left,
  "file-upload": icon_file_upload,
```

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/ThemeCatalogDialog.tsx": {
      "module": "src/ui/theme-catalog-dialog.tsx",
      "exports": {
        "ThemeCatalogDialog": "ThemeCatalogDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Theme catalog dialog | `sections/openchamber/ThemeCatalogDialog.tsx` | `src/ui/theme-catalog-dialog.tsx` on the ported dialog, mobile overlay panel, button, input, scrollable overlay, toast, `settings-info-hint` and `theme-schematic`: search with a 350 ms pause (none for an empty query), skeletons that blink on the shared clock, results, a package's variants with every readable one selected, select / deselect all, import without activating with a partial-failure line, back to search, choose a file, the phone panel; work stops when the runtime switches | The variant grid is rows of `flex-1` cards (NSH has no CSS grid). `oc-tile` / `oc-tile-inset` / `oc-tile-hover` are `bg-oc-tile`, `bg-tile-inset` and `hover:bg-foreground/[0.07]` (`/[0.055]` dark), the same `color-mix` with transparent. The search title is not rendered (React's is `sr-only`); the dialog is named by it. Remote extension icons load with NSH's `Image` (no `referrerPolicy`, no lazy loading). Fixture difference: the NSH fixture builds its variants from the built-in Catppuccin themes, because `lib/theme/vscode/import` (which turns React's stubbed package texts into themes) is not admitted; the schematics' colors differ, names and states match |
```

## Lifted props

- `searchThemeCatalog?: (query, signal) => Promise<ThemeExtension[]>`, `readThemePackage?: (extension, signal) => Promise<ThemeVariants>` — `lib/theme/vscode/catalog.ts` (not admitted: `runtimeFetch`, the VS Code importer). Absent: the catalog and every package fail with the catalog error.
- `importTheme?: (definition, { activate }) => Promise<Theme>` — `useThemeSystem().importTheme` (`contexts/useThemeSystem`, not admitted). Absent: every import fails (partial-failure line).
- `isMobileDevice?: boolean` — `useDeviceInfo().isMobile` (`lib/device`, not admitted). `useUIStore`'s `isMobile` is read through the state binding.

## Needs from other units

- `settings-info-hint` (W5, not written yet): `SettingsInfoHint` with its text as children.
- `theme-schematic` (not written yet): `ThemeSchematic` (`layout`, `theme`, `class`).

Both fixtures now unmount on close. The reference tags the footer and status line, and the native layout checks require all expected React entries. The native assertions check that import does not activate any theme, disabled file selection does not call its handler, and Escape closes the dialog. No React test mounts this component.
