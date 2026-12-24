# packages/nsh/harness/Harness.tsx

```tsx
import { ProjectEditDialogFixture } from "./fixtures/project-edit-dialog";
import { projectEditDialogStates } from "../src/ui/project-edit-dialog.states";
  ["project-edit-dialog", ProjectEditDialogFixture],
  ...projectEditDialogStates.map(({ id }) => [id, ProjectEditDialogFixture] as const),
```

# packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProjectEditDialogFixture } from "./project-edit-dialog";
import { projectEditDialogStates } from "../../../src/ui/project-edit-dialog.states";
  ["project-edit-dialog", ProjectEditDialogFixture],
  ...projectEditDialogStates.map(({ id }) => [id, ProjectEditDialogFixture] as const),
```

# packages/nsh/ui-units.json

```json
    "components/layout/ProjectEditDialog.tsx": {
      "module": "src/ui/project-edit-dialog.tsx",
      "exports": {
        "ProjectEditDialog": "ProjectEditDialog"
      }
    },
```

# packages/nsh/DOCUMENTATION.md

```markdown
| Project edit dialog | `layout/ProjectEditDialog.tsx` | `src/ui/project-edit-dialog.tsx`: controls the dialog and its selected tab, passes identity saves through, opens the worktrees page for the current project | Uses the native dialog's transition and focus trap. The project settings panel owns the name field, autosave, appearance picker, and tab content. No colocated React tests |
```

## Lifted props

None. The Worktrees destination uses the admitted `stores/useUIStore.ts`
action. The dialog's phone layout reads the native platform idiom.

## Needs from other units

- `project-settings-panel`: `autoFocusName` should focus the name field when
  the dialog mounts. React's shared dialog picks the first enabled text
  field; NSH's shared dialog can only pick the first focusable control.
- `project-settings-panel`: forward the optional `testID` to the panel and
  derive `-header-name`, `-tabs-general`, `-tabs-actions`, `-tabs-worktrees`,
  `-tabs-environment` and `-worktrees-manage-open` from it. These are the
  controls the dialog's fixture drives. The manage button stays absent
  when `onOpenWorktrees` is unset. Keep React's loading view while project
  setup is pending.
- The NSH app shell still needs a Worktrees page that consumes
  `worktreesPageProjectId`. The fixture verifies the dialog closes and
  hands off the right project ID; it does not open the Worktrees page.

## Verification

Each fixture mounts one modal. Select the starting state by its registered
unit alias, or `host.params.state` in NSH and `?state=` or a hash in React.
Use a 390×660 viewport for `project-edit-dialog-narrow`. Other states use a
1280×800 viewport. The RTL fixture loads the Arabic catalog before opening.

The React fixture holds API reads pending so that capture needs no running
server. It tags the real dialog, panel, and buttons after React mounts them.
The portable backdrop script cannot specify a click position; the behavior
test presses the backdrop at (8, 8) outside the popup. The close button has no
disabled state in React. Its visually hidden React label is tested as the
native accessibility name.
