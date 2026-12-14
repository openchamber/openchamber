# extension-folders-field registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ExtensionFoldersFieldFixture } from "./fixtures/extension-folders-field";
  ["extension-folders-field", ExtensionFoldersFieldFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ExtensionFoldersFieldFixture } from "./extension-folders-field";
  ["extension-folders-field", ExtensionFoldersFieldFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/extensions/ExtensionFoldersField.tsx": {
      "module": "src/ui/extension-folders-field.tsx",
      "exports": {
        "ExtensionFoldersSection": "ExtensionFoldersSection",
        "ExtensionInstallFolders": "ExtensionInstallFolders"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ExtensionFoldersSection, ExtensionInstallFolders | `components/sections/extensions/ExtensionFoldersField.tsx` | `src/ui/extension-folders-field.tsx` | Saving, the catalog reload, the native folder picker and the home-relative path display are lifted props (their modules are not shared). `space-y-*` becomes a column with the same gap. The input's `dir="ltr"` is not ported: NSH's `Input` has no direction prop. A path's `title` becomes a row tooltip. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `formatPath` (both exports) | `formatPathForDisplay(path, homeDirectory)` of `lib/utils` with `useDirectoryStore`'s `homeDirectory`; absent: the path as given |
| `canRequestNativeDirectoryAccess` (both) | `canRequestNativeDirectoryAccess()` of `lib/desktop`; absent: `false`, no browse button (as React in a browser) |
| `requestDirectoryAccess` (both) | `requestDirectoryAccess("")` of `lib/desktop`, resolving `{ success, path }` |
| `ExtensionFoldersSection.setGuestFolders` | `setGuestFolders(id, folders)` of `lib/guests/install`; absent: the save fails and the failure toast shows |
| `ExtensionFoldersSection.reloadGuestCatalog` | `reloadGuestCatalog()` of `lib/guests/load-catalog` |

## Needs from other units

- `settings-section` (not written yet): imported as `SETTINGS_CONTROL_CLUSTER_CLASS`, `SETTINGS_HELPER_CLASS`, `SettingsSection` (`title`, `info`, `children`, `testID`) and `SettingsStackedField` (`label`, `info`, `controlClassName`, `children`, `testID`), React's names; the helper and cluster constants are used as NSH class strings.
- `input`: no `dir` prop for React's `dir="ltr"` on the path field.

## Fixture notes

The React fixture sets `useDirectoryStore`'s `homeDirectory` to `/Users/dev`; the NSH fixture passes `formatPath` with the same result (`extensionFoldersDisplay` in the states file). The browse button cannot be shown by the React reference (a browser has no native directory access), so no state shows it.
