# project-actions-tab registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ProjectActionsTabFixture } from "./fixtures/project-actions-tab";
```

```tsx
  ["project-actions-tab", ProjectActionsTabFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProjectActionsTabFixture } from "./project-actions-tab";
```

```ts
  ["project-actions-tab", ProjectActionsTabFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/projects/ProjectActionsTab.tsx": {
      "module": "src/ui/project-actions-tab.tsx",
      "exports": {
        "ProjectActionsTab": "ProjectActionsTab"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

The project action icons (`PROJECT_ACTION_ICONS` in `lib/projectActions.ts`) that were not registered yet:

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

Written by `node tools/icons.mjs` from `names.json`; the lines it adds:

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
```

```ts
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

## packages/nsh/DOCUMENTATION.md

```md
| Project actions tab | `sections/projects/ProjectActionsTab.tsx` (the list and writes from the shared `projectSetupModel.ts`) | `src/ui/project-actions-tab.tsx`: the Actions section, an unreadable shared config's reason, one row per shared then personal action with its icon, name, command, hidden pill and scope chip, the row menu as a dropdown and a context menu (hide or show for me, delete for everyone after a confirmation, delete a personal action), a press that opens the editor, New action; a failed write toasts and every write reloads; a setup still loading or failed shows `ProjectSetupUnavailable` | The platforms label, which React shows only in an `@xl` container (container queries are unknown to NSH, and React's fixture has no container either); `divide-y` is a top border on every row after the first; an action icon NSH has no SVG for draws `play` |
```

## Lifted props

None: `setupState` is React's own prop.

## Needs from other units

- `settings-section`: `SettingsSection` with `title`, `info`, `settingsItem`, `testID`.
- `settings-cards`: `SettingsCardPill` with `tone` and string children.
- `project-settings-bits`: `ProjectScopeChip` with `source`, `ProjectSetupUnavailable` with `setupState`.
- `project-action-editor-dialog`: `ProjectActionEditorDialog` and `ProjectActionEditorTarget` with React's props.
