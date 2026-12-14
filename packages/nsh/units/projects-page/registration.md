# Projects page registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ProjectsPageFixture, projectsPageFixtures } from "./fixtures/projects-page";
  ["projects-page", ProjectsPageFixture],
  ...projectsPageFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProjectsPageFixture, projectsPageFixtures } from "./projects-page";
  ["projects-page", ProjectsPageFixture],
  ...projectsPageFixtures,
```

## packages/nsh/ui-units.json

```json
    "components/sections/projects/ProjectsPage.tsx": {
      "module": "src/ui/projects-page.tsx",
      "exports": {
        "ProjectsPage": "ProjectsPage"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Projects page | `sections/projects/ProjectsPage.tsx` | `src/ui/projects-page.tsx`: current project and fallback selection, identity save, close confirmation, worktree navigation | Settings layout and project tabs are composed from their units. The selected tab and scoped setup result can be supplied by the settings caller. |
```

## Lifted props

- `tab` and `onTabChange` bridge the settings caller's tab store. The local fallback keeps the last tab while revisiting the page and starts on General.
- `isMobile` supplies the device hook's mobile flag; by default the page reads the NSH UI store's mobile mode.
- `setupState` supplies the selected project's live `useProjectSetup` result. Its write functions retain the project path originally passed to them, so completing a save after switching projects cannot overwrite the next project's commands.

## Dependencies and controls

- `settings-page-layout` supplies header, save indicator and empty-page layout. `project-settings-panel` owns the tabs, identity form, and other project controls. Its `testID` prefix is used for `-close`, `-open-worktrees` and `-setup-<index>`.
- Close project is a button which opens a named confirmation dialog. Press, Enter and Space activate it. Cancel or Escape dismisses without calling the store. The destructive action closes exactly the project named by the dialog. The confirmation unit manages keyboard focus.
- Manage worktrees is a button on the Worktrees tab on desktop. Press or keyboard activation closes Settings and opens worktrees for that project. The mobile page omits the action.
- The delayed-write fixture uses real React fetch reads and writes, and the matching native fixture supplies the per-project setup result. The behavior test checks both project paths and command arrays across the delayed save and subsequent switches.
