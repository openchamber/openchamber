# sidebar-sections-manager registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SidebarSectionsManagerFixture } from "./fixtures/sidebar-sections-manager";
```

```tsx
  ["sidebar-sections-manager", SidebarSectionsManagerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SidebarSectionsManagerFixture } from "./sidebar-sections-manager";
```

```ts
  ["sidebar-sections-manager", SidebarSectionsManagerFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/sections/SidebarSectionsManager.tsx": {
      "module": "src/ui/sidebar-sections-manager.tsx",
      "exports": {
        "SidebarSectionsManager": "SidebarSectionsManager"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "edit",
```

## packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`; `edit.svg` is committed.

```ts
import icon_edit from "./edit.svg";
```

```ts
  "edit": icon_edit,
```

## packages/nsh/DOCUMENTATION.md

```md
| SidebarSectionsManager | `components/session/sidebar/sections/SidebarSectionsManager.tsx` | `src/ui/sidebar-sections-manager.tsx`: the sidebar sections panel beside the sidebar: the section list (drag to reorder, show switches, also-in-work / also-in-projects chips with tooltips, edit and delete for custom sections, New with templates, batch size, pin lists), the pages list (drag to reorder, show switches, back) and the section editor (name, time / project grouping, condition tiles with value chips and add menus, a text condition typed as phrases, add-condition menu with submenus per category, also-in-projects and hide-when-empty switches, match count, cancel, create / save) | The popover is an `Overlay` anchored to the `anchor` view on the inline-end side, then the other side, then under it aligned to its start when the window has no room beside it (a phone, where the sidebar fills the width; Base UI's flip does the same, so the panel opens below Search there). The side is chosen from the anchor's measured box, and the panel waits for that measurement before it shows. The panel's icon buttons keep their 24 pt layout box on a touch pointer (a `-m-1.5` margin absorbs the 36 pt touch floor), so the Pages header and the rows are as tall as React's; React's `trigger` ref (outside presses on the sidebar's own button do not close it) has no counterpart, so a press on that button closes the panel before the button acts. Drag to reorder is a vertical pan per row that moves the row and drops it at the nearest row's center (the `@dnd-kit` sensors, auto scroll and the keep-in-list modifier are not ported). The editor's form submit is Return in the name field and the Create / Save button. Stores and actions are lifted props (see registration.md). The fixture shows one panel per page, chosen by `host.params.state` / `?state=` |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `ui?: { managerOpen, draft, draftIsNew, draftMatchCount, pagesListOpen }` (default closed) | `useSidebarSectionsUiStore` (`components/session/sidebar/sections/sectionActions`) |
| `actions?: SidebarSectionsActions` (default: nothing happens, adding disabled) | the functions of `sectionActions` (`canAddSidebarSection`, `closeSectionsManager`, `closeSidebarPagesList`, `commitSectionDraft`, `deleteSidebarPinList`, `deleteSidebarSection`, `discardSectionDraft`, `editSection`, `openSidebarPagesList`, `saveSidebarPageOrder`, `saveSidebarSections`, `setSidebarPageHidden`, `setSidebarSectionHidden`, `updateSectionDraft`) |
| `display?: SidebarDisplayState` | `useSessionDisplayStore`: `sections`, `pinLists`, `hiddenSections`, `hiddenPages`, `showChatsSection`, `showPinnedSection`, `showWorkSection`, `keepWorkInPlace`, `keepPinnedInPlace`, `pinnedInWork`, `sessionBatchSize` |
| `onDisplayChange?: ({ key, value }) => void` | the `useSessionDisplayStore` setters with their `updateDesktopSettings` (`lib/persistence`) writes, and `setPinnedInWork` (`lib/pinnedInWork`) |
| `sessionWorkEnabled?: boolean` | `useUIStore.sessionWorkEnabled` |
| `projects?: { id, path, label }[]` | `useProjectsInSidebarOrder(useProjectsStore.projects)` with React's label (`label` or the folder name or the path) |
| `foldersByProject?: Record<path, folder[]>` | `useSessionFoldersStore.foldersMap` keyed by `normalizePath(project.path)` |
| `arrangedPages?: { id, label, icon, iconSrc }[]` | `useArrangedSidebarPages(true)` (`components/session/sidebar/pages/useSidebarPages`) |
| `directoryName?: (path) => string` (default: the path) | `formatDirectoryName(path, null)` (`lib/utils`, not in `shared-modules.json`) for a project id whose project is gone |
| `anchor?: ViewRef \| null` | React's `anchor` ref (the sidebar column) |

## Needs from other units

- `settings-section` (`src/ui/settings-section.tsx`, not written yet): `SettingsChipGroup` (`value`, `options`, `onChange`, `aria-label`, `className`, and a `testID`).
- `guest-rail-icon` (`src/ui/guest-rail-icon.tsx`, not written yet): `GuestIcon` with `icon`, `iconSrc` and `class` for React's `className`.
- `input` (`src/ui/input/input.tsx`): a `maxLength`; the name field cuts the value to `SIDEBAR_SECTION_NAME_MAX` in `onChange` instead.
