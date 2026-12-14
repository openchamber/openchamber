# install-skill-dialog registration

## packages/nsh/harness/Harness.tsx

```
import { installSkillFixtures } from "./fixtures/install-skill-dialog";
  ...installSkillFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { installSkillFixtures } from "./install-skill-dialog";
  ...installSkillFixtures,
```

## packages/nsh/src/ui/icons/names.json

```
  "user-3",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_user_3 from "./user-3.svg";
  "user-3": icon_user_3,
```

## packages/nsh/ui-units.json

```json
    "components/sections/skills/catalog/InstallSkillDialog.tsx": {
      "module": "src/ui/install-skill-dialog.tsx",
      "exports": {
        "InstallSkillDialog": "InstallSkillDialog"
      }
    },
```

(`node tools/icons.mjs` writes `user-3.svg`, which is committed.)

## packages/nsh/DOCUMENTATION.md

```md
| InstallSkillDialog | `components/sections/skills/catalog/InstallSkillDialog.tsx` | `src/ui/install-skill-dialog.tsx` | The caller supplies the catalog actions, busy state, sidebar-ordered projects, active project and resolved settings checkout. Native `Select` owns both pickers. The install-conflicts port and the select differences below are pending. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `installSkills`, `loadSource`, `isInstalling` | The settings skills catalog store (`components/sections/skills/catalog/settingsCatalogStore`, not shared); absent: Install does nothing, nothing reloads, not busy |
| `settingsDirectory` | `SettingsDirectoryContext` of `hooks/useSettingsDirectory`, passed as `{ checkout }` with `checkout = hasSettingsCheckout(directory) ? directory : null`; absent: no settings directory, project scope shows the project picker or its empty message |
| `projects` | `useProjectsInSidebarOrder(useProjectsStore.projects, open)` of `components/session/sidebar/list/useProjectsInSidebarOrder`; absent: no projects |
| `activeProjectId` | `useProjectsStore.activeProjectId`; absent: use the first project in sidebar order when a project is needed |

## Needs from other units

- `install-conflicts-dialog` (not merged into this base): `InstallConflictsDialog` with `open`, `onOpenChange`, `conflicts`, `onConfirm`. Its fixture-facing popup identifier also needs to match `install-skill-dialog-conflicts-popup` for a layout comparison of the nested prompt.
- `select`: Destination hides the checkmark and uses 8 px end padding in React. Native `Select` owns its indicator and row padding. It also lacks Ctrl+N / Ctrl+P navigation and a row focus API to support those shortcuts in the caller. The hotkeys case records the React interaction; the behavior test asserts the shared arrow, Enter and Escape paths.

## Fixture notes

The fixture mounts one modal per registered state. The base capture uses a 640 × 480 frame. The narrow state uses 320 × 480; capture it at that viewport so both footer breakpoints agree. The RTL state loads Arabic in both renderers.

The React fixture sets the actual catalog store through `CatalogStoreContext`, sets the projects and sidebar order in their stores, and supplies the raw `SettingsDirectoryContext` value, including a node settings route without a checkout. Destination changes, project choices and install responses go through the real component in both fixtures. An observer tags portal content as it appears so the interaction steps can find the same ids on both sides. Backdrop dismissal is checked with a press in its corner, outside the dialog.

No React tests refer to `InstallSkillDialog`. The NSH tests cover its requests and refresh arguments, result messages, and conflict retry.
