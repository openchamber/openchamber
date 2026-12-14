# sidebar-header registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SidebarHeaderFixture } from "./fixtures/sidebar-header";
```

```tsx
  ["sidebar-header", SidebarHeaderFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SidebarHeaderFixture } from "./sidebar-header";
```

```ts
  ["sidebar-header", SidebarHeaderFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/shell/SidebarHeader.tsx": {
      "module": "src/ui/sidebar-header.tsx",
      "exports": {
        "SidebarHeader": "SidebarHeader"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

Sorted in with the others; the SVG files are committed (`node tools/icons.mjs` writes them).

```json
  "arrow-up-down",
  "check-double",
  "folder-open",
  "list-check-2",
  "time",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_up_down from "./arrow-up-down.svg";
import icon_check_double from "./check-double.svg";
import icon_folder_open from "./folder-open.svg";
import icon_list_check_2 from "./list-check-2.svg";
import icon_time from "./time.svg";
```

```ts
  "arrow-up-down": icon_arrow_up_down,
  "check-double": icon_check_double,
  "folder-open": icon_folder_open,
  "list-check-2": icon_list_check_2,
  "time": icon_time,
```

## packages/nsh/DOCUMENTATION.md

```md
| Sidebar header | `session/sidebar/shell/SidebarHeader.tsx` | `src/ui/sidebar-header.tsx`: the session search field (quiet, with the search status mark and Search in menu once there is a query or a scope), Customize sections, the display menu (selection mode, grouping, project sort, project display, detailed rows, subagent sessions, worktree names, collapse and expand all, mark all as read, separated as React's sections, each choice saved through `updateDesktopSettings`), Save search as a section, and the search-only header with its match count | The display store, the sections UI store, the unread state and the on-demand sections manager are props (Lifted props in `units/sidebar-header/registration.md`). The submenu triggers show only their label: NSH's `DropdownMenuSub` takes a string, so React's icon and current value beside it are missing. `listControlsSlot` is a slot object (`show(controls)`) instead of a DOM element for a portal |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `sessionDisplay?: SessionDisplay` | `useSessionDisplayStore` (not in shared-modules.json): `sections`, `detailedZoneRows`, `showSubagentSessions`, `worktreeNameByBranch`, `projectSortOrder`, `resolveSidebarGrouping(state)` as `sidebarGrouping`, `projectDisplayMode` and their setters. Absent: the store's defaults (`project`, `manual`, `all`, subagents shown, plain rows) and setters that do nothing; the choice is still saved through `updateDesktopSettings` |
| `sectionsManagerOpen?: boolean` | `useSidebarSectionsUiStore(state => state.managerOpen)` of `sidebar/sections/sectionActions`. Absent: closed |
| `openSectionsManager?`, `closeSectionsManager?` | The same functions of `sectionActions`. Absent: the Customize press does nothing |
| `sectionsManager?: JSX.Element` | `useOnDemandComponent(..., loadSectionsManager)`: the `SidebarSectionsManager` the owner renders while the manager is open. Absent: nothing is shown |
| `canAddSidebarSection?: (sections) => boolean` | `canAddSidebarSection` of `sectionActions`. Absent: `true`, React's answer for the store's default sections (no custom section yet), so Save search is offered for a query |
| `editSection?: (section, isNew) => void` | `editSection` of `sectionActions` |
| `hasUnreadSession?: boolean` | `useHasUnreadSession()` of `sync/session-unread`. Absent: Mark all as read is disabled |
| `markAllSessionsViewed?: () => void` | `markAllSessionsViewed` of `sync/notification-store` |

`useSessionMultiSelectStore` (admitted) is read through `select` and toggled through `getState().toggleMode()`.

## Needs from other units

- `dropdown-menu`: `DropdownMenuSub` with a trigger that takes children (icon, label and the current value), as React's `DropdownMenuSubTrigger`.
- `session-search-input` (`./session-search-input`): `SessionSearchInput` with `inputRef` (`{ current: InputRef | null }`), `value`, `onSearch`, `onClose`, `placeholder`, `label`, `clearLabel`, `quiet` and `trailing`.
- `search-in-menu` (`./search-in-menu`): `SearchInMenu` with `scope`, `onChange` and `actions` (dropdown items).
- `search-status-mark` (`./search-status-mark`): `SearchStatusMark` with `status` and `scope`.

## Fix pass

- States added on both sides: `no-project-display`, `search-error` (`searchStatus` `error`), `titles-scope` (scope other than everything with no query) and `id-lookup` (a `ses_` query, where Save as section is never offered).
- The React fixture tags the open display menu's items with the id of the header whose trigger is expanded, so every state's menu is comparable, not only the base one.
- Not reached: time grouping, single-project mode and selection mode come from React's global `useSessionDisplayStore` and `useSessionMultiSelectStore`, shared by every header on the page.
