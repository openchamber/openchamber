# header-project-controls registration

## packages/nsh/harness/Harness.tsx

```
import { HeaderProjectControlsFixture } from "./fixtures/header-project-controls";
  ["header-project-controls", HeaderProjectControlsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { HeaderProjectControlsFixture } from "./header-project-controls";
  ["header-project-controls", HeaderProjectControlsFixture],
```

## packages/nsh/src/ui/icons/names.json

```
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

```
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

The SVG files are committed. Register these names before verification so `resolveProjectActionIconName` can draw every configured symbol. The unit narrows the shared resolver's broader icon type against the native registry and uses React's `play` fallback for an unknown name.

## packages/nsh/ui-units.json

```json
    "components/layout/HeaderProjectControls.tsx": {
      "module": "src/ui/header-project-controls.tsx",
      "exports": {
        "HeaderProjectAction": "HeaderProjectAction",
        "HeaderProjectControls": "HeaderProjectControls"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| HeaderProjectAction, HeaderProjectControls | `components/layout/HeaderProjectControls.tsx` | `src/ui/header-project-controls.tsx` | The host supplies project scope, the runner, the run's preview URL and agent origin, and the formatted shortcut override. Preview presses use the run's directory through `useUIStore`. Observation follows the runner's `observe` callback for the lifetime of the action. The shared native menu owns placement, scrolling and dismissal. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `runner` | `useProjectActions()` of `components/layout/projectActionsRunnerContext` (the `ProjectActionsRunner` context); absent: nothing drawn |
| `runStartedByAgentByActionId` | `useRunStartedByAgent(run)` of `components/layout/useRunStartedByAgent` (`useTerminalStore`), keyed by action ID for the tooltip and the menu rows. Missing entries have no badge or agent line. |
| `previewUrl` | The shown run's terminal tab `previewUrl` in `useTerminalStore`. Missing or empty hides the preview button. |
| `allActionsShortcut` | `formatShortcutForDisplay(getEffectiveShortcutCombo("open_project_actions", shortcutOverrides), "")` of `lib/shortcuts`. Omit for React's platform default, pass `""` for an unassigned shortcut. |
| `HeaderProjectControls.projectActionsContext` | `useProjectActionsContext()` of `hooks/useProjectActionsContext`; absent: nothing drawn |

## Control behavior

| Control | React behavior covered by the fixture |
|---|---|
| Action | Button, named for Run, Stop, or the supplied auto-discovery action. Tab focus shows the hint, and Enter, Space or a primary press toggles the shown action once. Loading and stopping disable the button without disabling the surrounding context menu. |
| Preview | Button named `projectActions.actions.openPreview`, only present with a run and preview URL. The preview precedes the action in focus order. Hover or keyboard focus shows the hint; activation opens the preview in the run directory. |
| Context menu | Right-click or Shift+F10 opens the menu. The menu owns focus, arrow navigation and Ctrl+N/P; Home and End reach either end. Escape cancels and returns focus to the opener. Pointer opening is tested headless because the interaction format has no secondary-press step. |
| Add and action rows | Enabled menu items. Add calls settings. An action row takes the full action name, with any visible badge in its accessible name; activation selects the complete action before toggling it, then closes the menu. |

## React test mapping

The React tests run the real runner and terminal store. NSH leaves command construction, trust, persistence, terminal execution and preview discovery with the lifted runner. The NSH tests check the outputs of that boundary and the action values that cross it.

| React test | NSH assertion at the header boundary |
|---|---|
| First default and auto-discovery last | The idle button is `Run Dev server`; menu order ends with the auto-discovery action. |
| Auto-discovery default without configured actions | The `auto` button uses the runner's name directly and passes the complete auto action to `toggle`. |
| Auto-discovery skips untrusted shared actions; worktree discovery uses project setup | Auto-discovery passes the same full action to `select` and `toggle`. Choosing a shared row preserves its `source`, `command` and `runIn`. The header sends no command or trust decision of its own. |
| Selected action survives remount | Selecting auto-discovery updates the name, and removing and restoring the project scope preserves the supplied selection. |
| Adopting a saved URL action does not open a different URL | A running action without a supplied preview URL has no Preview button. A supplied preview makes the button available without opening the URL on mount. |
| Second run keeps the tab with fresh output; stale rerun adopts the server run | The button follows the supplied run through idle, running and idle again and delegates the same full action on each activation. Tab IDs, execution IDs and output are runner-owned. |
| Parent action manual URL opens from the worktree | The full shared action passed to the runner retains `runIn: "parent"` and its configured `openUrl`. The Preview button forwards exactly the displayed run's directory and URL. |
| Run, stop and rerun clean up old subscriptions once | The `lifecycle` action alternates Run and Stop with one `toggle` per activation and no observer restart for a run update. |
| Run in the current worktree; run in the parent and reveal from the worktree; reveal uses the live host; both terminal-setting-off tests | Default and parent actions cross the callback boundary intact. A run update changes the button name without the header choosing a terminal, execution directory or reveal target. The explicit preview press uses the supplied worktree run directory. |
| Announced localhost preview only; no preview falls back to terminal | The waiting auto action has the Stop name without a Preview button. Pressing a supplied preview forwards only its directory and URL. The runner owns announcement and timeout handling. |
| Unmount cancels preview timeouts; stop observing directories no longer watched | Removing project scope calls the runner's observation cleanup once, keeps the separate action observed and starts observing the scoped action when it remounts. Timer and directory management stay in the runner. |
| Manual action URL does not open a second output-derived URL | Selecting the shared action preserves its single configured URL at the runner boundary. The header calls `openContextPreview` only on an explicit preview press. |

## Needs from other units

- `project-action-run-indicator` is not in this checkout. `ProjectActionRunIndicator` takes `run`, `large` and `className`; `ProjectActionAgentBadge` needs the lifted `startedByAgent` boolean along with `run` to draw the same badge as React.
- `open-in-app-button` is not in this checkout. The header passes the resolved `directory` and `buttonClassName`. The current fixtures cover the browser default where this button is hidden; the child unit owns the desktop app list, launch and copy-path behavior.
- `context-menu` makes its wrapper a tab stop and restores focus to its trigger. React's wrapper is not a tab stop. The native primitive needs a way to use the action button as its sole focus target while preserving the wrapper's right-click region for disabled buttons. The action itself supports keyboard activation and Shift+F10 today. Native placement, long-press presentation and scrolling use the shared menu rather than independently replacing it in the header.
- Native tooltip hover detection and touch behavior come from `tooltip`. Its long-press hint uses platform idiom; matching React's touch/pen input on hybrid devices needs that seam in the shared tooltip.
