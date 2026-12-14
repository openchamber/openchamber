# project-action-editor-dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ProjectActionEditorDialogFixture } from "./fixtures/project-action-editor-dialog";
```

```tsx
  ["project-action-editor-dialog", ProjectActionEditorDialogFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProjectActionEditorDialogFixture } from "./project-action-editor-dialog";
```

```ts
  ["project-action-editor-dialog", ProjectActionEditorDialogFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/projects/ProjectActionEditorDialog.tsx": {
      "module": "src/ui/project-action-editor-dialog.tsx",
      "exports": {
        "ProjectActionEditorDialog": "ProjectActionEditorDialog"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

Every icon of `PROJECT_ACTION_ICONS` (`lib/projectActions.ts`) the names list did not have yet, each in its sorted place; then `node tools/icons.mjs` (the SVG files are committed):

```json
  "android apple box-3 brush bug code computer delete-bin-2 download-cloud-2 flask hammer lock loop-left npmjs rocket shield-check smartphone sparkling-2 speed-up test-tube timer tools ubuntu upload-cloud-2 windows",
```

## packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`:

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

## packages/nsh/DOCUMENTATION.md

```md
| ProjectActionEditorDialog | `components/sections/projects/ProjectActionEditorDialog.tsx` | `src/ui/project-action-editor-dialog.tsx`: the new / edit project action dialog: icon picker menu (every `PROJECT_ACTION_ICONS` icon, the chosen one pressed), name, command (left to right), saved-in chips with the team hint or why team is unavailable, run-in chips, platform chips (All, or a subset; all three collapse to All), open-URL checkbox with the URL field and its variables line, the desktop SSH forward select, delete (for everyone when shared), cancel and save (trimmed; closes only when the save or delete reports success) | Two columns are a row of two `flex-1` columns instead of a CSS grid. `useDeviceInfo`, `isDesktopShell` and `useDesktopSshStore` are lifted props. The fixture shows one dialog per page, the state chosen by `host.params.state` (NSH) and `?state=` (React); the default is the new action. The phone layout and the SSH forward select are NSH-only states (`-mobile`, `-desktop-ssh`): the reference page cannot make React see a phone or the desktop shell |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `isMobile?: boolean` | `useDeviceInfo().isMobile` (`lib/device`) |
| `isDesktopShellApp?: boolean` | `isDesktopShell()` (`lib/desktop`) |
| `desktopSshInstances?` | `useDesktopSshStore.instances` (`stores/useDesktopSshStore`) |
| `onLoadDesktopSsh?: () => Promise<void>` | `useDesktopSshStore.load`, called when the dialog opens in the desktop app |

## Needs from other units

- `settings-section` (`src/ui/settings-section.tsx`, not written yet): `SettingsStackedField` (`label`, `description`, `descriptionPlacement`, `info`, `controlClassName`, children), `SettingsChipGroup` (`value`, `onChange`, `options` with `disabled`, `aria-label`, and a `testID`), `SettingsCheckboxRow` (`checked`, `onChange`, `label`, `info`, and a `testID`) and `SETTINGS_HELPER_CLASS` as NSH classes. The unit passes React's prop names (including `aria-label`) plus `testID`.
- `dialog` (`src/ui/dialog/dialog.tsx`): `DialogTitle` takes a string child; fine here.
