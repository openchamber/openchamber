# project-actions-dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ProjectActionsDialogFixture } from "./fixtures/project-actions-dialog";
  ["project-actions-dialog", ProjectActionsDialogFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProjectActionsDialogFixture } from "./project-actions-dialog";
  ["project-actions-dialog", ProjectActionsDialogFixture],
```

## packages/nsh/src/ui/icons/names.json

Every icon `lib/projectActions.ts` can resolve an action to that the base lacked, plus `scan-2` and `settings-3`.

```json
  "android",
  "apple",
  "box-3",
  "brush",
  "bug",
  "code",
  "computer",
  "delete-bin-2",
  "download-cloud-2",
  "flask",
  "hammer",
  "lock",
  "loop-left",
  "npmjs",
  "rocket",
  "shield-check",
  "smartphone",
  "sparkling-2",
  "speed-up",
  "test-tube",
  "timer",
  "tools",
  "ubuntu",
  "upload-cloud-2",
  "windows",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_android from "./android.svg";
import icon_apple from "./apple.svg";
import icon_box_3 from "./box-3.svg";
import icon_brush from "./brush.svg";
import icon_bug from "./bug.svg";
import icon_code from "./code.svg";
import icon_computer from "./computer.svg";
import icon_delete_bin_2 from "./delete-bin-2.svg";
import icon_download_cloud_2 from "./download-cloud-2.svg";
import icon_flask from "./flask.svg";
import icon_hammer from "./hammer.svg";
import icon_lock from "./lock.svg";
import icon_loop_left from "./loop-left.svg";
import icon_npmjs from "./npmjs.svg";
import icon_rocket from "./rocket.svg";
import icon_shield_check from "./shield-check.svg";
import icon_smartphone from "./smartphone.svg";
import icon_sparkling_2 from "./sparkling-2.svg";
import icon_speed_up from "./speed-up.svg";
import icon_test_tube from "./test-tube.svg";
import icon_timer from "./timer.svg";
import icon_tools from "./tools.svg";
import icon_ubuntu from "./ubuntu.svg";
import icon_upload_cloud_2 from "./upload-cloud-2.svg";
import icon_windows from "./windows.svg";
  "android": icon_android,
  "apple": icon_apple,
  "box-3": icon_box_3,
  "brush": icon_brush,
  "bug": icon_bug,
  "code": icon_code,
  "computer": icon_computer,
  "delete-bin-2": icon_delete_bin_2,
  "download-cloud-2": icon_download_cloud_2,
  "flask": icon_flask,
  "hammer": icon_hammer,
  "lock": icon_lock,
  "loop-left": icon_loop_left,
  "npmjs": icon_npmjs,
  "rocket": icon_rocket,
  "shield-check": icon_shield_check,
  "smartphone": icon_smartphone,
  "sparkling-2": icon_sparkling_2,
  "speed-up": icon_speed_up,
  "test-tube": icon_test_tube,
  "timer": icon_timer,
  "tools": icon_tools,
  "ubuntu": icon_ubuntu,
  "upload-cloud-2": icon_upload_cloud_2,
  "windows": icon_windows,
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/layout/ProjectActionsDialog.tsx": {
      "module": "src/ui/project-actions-dialog.tsx",
      "exports": {
        "ProjectActionsDialog": "ProjectActionsDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ProjectActionsDialog | `components/layout/ProjectActionsDialog.tsx` → `src/ui/project-actions-dialog.tsx` | The open state is `useUIStore`'s through the state binding. cmdk is the landed `Command`: the highlighted value is set once on open with its ref (`highlight(shown.id)`) instead of a controlled `value`; items carry the run or stop name as their label (React's `aria-label`) and the action's name as a keyword; the two `CommandGroup`s without headings are one list. Without a project the search field stays and the list's empty text is the no-project message (React shows it as a padded `typography-meta` block). The visually hidden header is the dialog's `accessibilityLabel` and `accessibilityDescription`. `pt-[12vh]` is `pt-[96px]` at the 800 pt window. |
```

## Lifted props

- `runner?: ProjectActionsRunner | null`: `./projectActionsRunnerContext` (`useProjectActions()`), whose `observe` the dialog calls while open as `useObserveProjectActionRuns` does. Absent: the no-project message.

## Needs from other units

- `project-action-run-indicator`: `ProjectActionRunIndicator` (`run`, `showIdle`, `className`) and `ProjectActionAgentBadge` (`run`).
- `command`: a controlled highlighted `value`, per-item accessibility labels apart from the displayed label, and headless groups.

## React fixture

Two states, both open at once because the open flag is `useUIStore`'s: `project-actions-dialog-no-project` (a runner without a project, mounted first so the second dialog holds the focus) and `project-actions-dialog`, the dialog on a runner with a running, a stopping, a shared and the auto-discover action, highlighted on the shown action. Both fixtures mount them in the same order. The fixture sets `useUIStore`'s open flag, provides the runner through `ProjectActionsRunnerContext`, moves the dialog portals under the fixture root and tags each dialog (the one without cmdk items is the no-project one) and its rows by their cmdk `data-value`.
