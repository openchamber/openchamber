# mobile-files-surface registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MobileFilesSurfaceFixture, MobileFilesSurfaceNoDirectoryFixture, MobileFilesSurfacePreparingFixture, MobileFilesSurfaceTranslatedFixture } from "./fixtures/mobile-files-surface";
```

```tsx
  ["mobile-files-surface", MobileFilesSurfaceFixture],
  ["mobile-files-surface-no-directory", MobileFilesSurfaceNoDirectoryFixture],
  ["mobile-files-surface-preparing", MobileFilesSurfacePreparingFixture],
  ["mobile-files-surface-arabic", MobileFilesSurfaceTranslatedFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileFilesSurfaceFixture, MobileFilesSurfaceNoDirectoryFixture, MobileFilesSurfacePreparingFixture, MobileFilesSurfaceTranslatedFixture } from "./mobile-files-surface";
```

```ts
  ["mobile-files-surface", MobileFilesSurfaceFixture],
  ["mobile-files-surface-no-directory", MobileFilesSurfaceNoDirectoryFixture],
  ["mobile-files-surface-preparing", MobileFilesSurfacePreparingFixture],
  ["mobile-files-surface-arabic", MobileFilesSurfaceTranslatedFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/MobileFilesSurface.tsx": {
      "module": "src/ui/mobile-files-surface.tsx",
      "exports": {
        "MobileFilesSurface": "MobileFilesSurface"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "arrow-left",
  "folder-3-fill",
  "folder-open-fill",
  "link",
  "upload-2",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_left from "./arrow-left.svg";
import icon_folder_3_fill from "./folder-3-fill.svg";
import icon_folder_open_fill from "./folder-open-fill.svg";
import icon_link from "./link.svg";
import icon_upload_2 from "./upload-2.svg";
```

```ts
  "arrow-left": icon_arrow_left,
  "folder-3-fill": icon_folder_3_fill,
  "folder-open-fill": icon_folder_open_fill,
  "link": icon_link,
  "upload-2": icon_upload_2,
```

## packages/nsh/DOCUMENTATION.md

```md
| Mobile files surface | `apps/MobileFilesSurface.tsx` (with `apps/mobileFilesList.ts`, shared) | `src/ui/mobile-files-surface.tsx`: the space-preparing screen, the root's browser (folders first, sizes, the parent row, refresh, upload, close), search after a 250 ms pause with paths relative to the root, the file route with its header and `FilesView`, the row menu (copy path, guest file actions), a background relist on file-tree changes up to 1000 entries, the pending file focus from `useUIStore` | `React.Suspense` around the lazy editor (NSH has no lazy chunks: `FilesView` is mounted directly, so no loading state shows first); `touch-action` and focus outlines (no CSS counterparts); `dir="auto"` on the size and path (NSH picks a paragraph's direction from its text). Rows sort with `localeCompare` as React does, which QuickJS orders by code point: the fixture's names are lowercase so both orders agree |
```

## Lifted props

- `draftSpace?: DraftSpaceTarget | null` stands for `lib/locations/useDraftRemoteTarget`. Absent, no draft space.
- `effectiveDirectory?: string | null` stands for `hooks/useEffectiveDirectory`. Absent, no project: the surface says to select one.
- `files?: Pick<FilesAPI, "listDirectory" | "search">` stands for `hooks/useRuntimeAPIs` (`files`). Absent, nothing is listed or searched.
- `showGitignored?: boolean` stands for `lib/filesViewShowGitignored`. Absent, gitignored files are hidden.
- `setSelectedPath?: (root, path, options?) => void` stands for `stores/useFilesViewTabsStore` (`setSelectedPath`).
- `subscribeFileTreeChanges?: ({ root, active, whileInactive, onChanges }) => () => void` stands for `components/views/files/useFileTreeChanges` (`useFileTreeChanges`); its `AUTO_RELIST_MAX_ENTRIES` (1000) is a constant of the unit, since the module is not admitted. Absent, no background relist.
- `fileActions?: GuestActionEntry[]` stands for `hooks/useGuestSurfaces` (`useGuestActions`) filtered by `lib/guests/actions` (`guestActionsWhere(…, 'file')`). Absent, no guest actions in the row menu.
- `runGuestAction?: (entry, context) => void` stands for `lib/guests/run-action`.
- `copyTextToClipboard?: (text) => Promise<{ ok: boolean }>` stands for `lib/clipboard`. Absent, NSH's `Clipboard.writeText` (a refused write counts as failed).

## Needs from other units

- `use-file-tree-upload`: `useFileTreeUpload({ root, refreshDirectory })` returning `canUpload`, `uploadingDirectory`, `pickFiles(directory)` and `uploadElements` as React does; the unit reads the fields inside JSX, so getters stay reactive.
- `mobile-row-menu`: `MobileRowMenu` with `menu` (an element) and children.
- `file-type-icon`: `FileTypeIcon` with `filePath` and `class`.
- `guest-rail-icon`: `GuestIcon` with `icon`, `iconSrc`, `class`.
- `files-view`: `FilesView` with `visible`.
- `mobile-sheet-list`: `MobileSheetSearch` forwards `inputTestID` to its real input and leaves its existing root `testID` in place.

## Behavior coverage

- There is no direct React test of the surface. The `mobileFilesList.test.ts` cases cover scroll-memory ownership and stay with that admitted module. The surface cases assert the list/search directory and query, result limit, selected path, close, and row-menu copy path.
- The empty project and preparing-space fixtures use the real directory/draft stores on the React side. A separate locale fixture uses the Arabic catalog, and the listed fixture covers narrow dimensions, pending/error results, and the file route.
- The search field precedes refresh, upload (when available), close (when supplied), then visible row buttons in keyboard order. Enter and Space activate buttons, and rows include the displayed metadata in their accessible name. `MobileRowMenu` owns the context-menu gestures (secondary click, long press and keyboard) and suppression of row activation when opening its menu.
