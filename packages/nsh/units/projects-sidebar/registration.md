# projects-sidebar registration

### packages/nsh/harness/Harness.tsx

```ts
import { ProjectsSidebarFixture } from "./fixtures/projects-sidebar";
  ["projects-sidebar", ProjectsSidebarFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProjectsSidebarFixture } from "./projects-sidebar";
  ["projects-sidebar", ProjectsSidebarFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/projects/ProjectsSidebar.tsx": {
      "module": "src/ui/projects-sidebar.tsx",
      "exports": {
        "ProjectsSidebar": "ProjectsSidebar"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| projects-sidebar | `components/sections/projects/ProjectsSidebar.tsx` | `src/ui/projects-sidebar.tsx` | The selection lives in `useUIStore.settingsProjectsSelectedId` through the state binding, and the first project is selected when none (or a gone one) is, as in React. The projects come from `useProjectsStore` unless the owner passes them in sidebar order. The title is a `header` text. Not ported: the project icon image and the coloured project icon (`ProjectIconImage`, `PROJECT_ICON_MAP`, `resolveProjectColor` of `lib/projectMeta`, not admitted): they are the owner's `renderProjectIcon`; the default is the folder icon. React has no tests of this component. |
```

## Lifted props

- `projects`: `useProjectsInSidebarOrder(useProjectsStore((state) => state.projects))` (`components/session/sidebar/list/useProjectsInSidebarOrder`, not admitted). Absent, the store's order.
- `vscode`: `isVSCodeRuntime()` (`lib/desktop`): hides Add project.
- `onAddProject`: `sessionEvents.requestDirectoryDialog()` (`lib/sessionEvents`).
- `renderProjectIcon`: the project's icon from `lib/projectMeta` (icon map, colour, image with `useThemeSystem`'s variant and foreground).

## Needs from other units

- settings-sidebar-layout: `SettingsSidebarLayout` (`variant`, `header`, children).
- settings-sidebar-item: `SettingsSidebarItem` (`title`, `icon`, `selected`, `onSelect`, `testID`).
- settings-section: `SETTINGS_SECTION_TITLE_CLASS` as an NSH class string.
