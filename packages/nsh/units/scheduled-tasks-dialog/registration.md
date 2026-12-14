# Scheduled tasks dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ScheduledTasksDialogFixture, ScheduledTasksDialogNoScopesFixture, ScheduledTasksDialogTranslatedFixture } from "./fixtures/scheduled-tasks-dialog";
```

```tsx
  ["scheduled-tasks-dialog", ScheduledTasksDialogFixture],
  ["scheduled-tasks-dialog-no-scopes", ScheduledTasksDialogNoScopesFixture],
  ["scheduled-tasks-dialog-translated", ScheduledTasksDialogTranslatedFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { ScheduledTasksDialogFixture, ScheduledTasksDialogNoScopesFixture, ScheduledTasksDialogTranslatedFixture } from "./scheduled-tasks-dialog";
```

```tsx
  ["scheduled-tasks-dialog", ScheduledTasksDialogFixture],
  ["scheduled-tasks-dialog-no-scopes", ScheduledTasksDialogNoScopesFixture],
  ["scheduled-tasks-dialog-translated", ScheduledTasksDialogTranslatedFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/ScheduledTasksDialog.tsx": {
      "module": "src/ui/scheduled-tasks-dialog.tsx",
      "exports": {
        "ScheduledTasksDialog": "ScheduledTasksDialog",
        "ScheduledTasksView": "ScheduledTasksView"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Scheduled tasks | `session/ScheduledTasksDialog.tsx` | `src/ui/scheduled-tasks-dialog.tsx`: page and mobile task lists, scope selection, editor, scheduling state, run and navigation actions | Host operations and results of unadmitted formatting, project metadata and runner hooks are lifted; see `units/scheduled-tasks-dialog/registration.md`. |
```

## packages/nsh/src/ui/icons/names.json

```json
  "chat-1",
  "edit-2",
  "time",
  "timer",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_chat_1 from "./chat-1.svg";
import icon_edit_2 from "./edit-2.svg";
import icon_time from "./time.svg";
import icon_timer from "./timer.svg";

  "chat-1": icon_chat_1,
  "edit-2": icon_edit_2,
  "time": icon_time,
  "timer": icon_timer,
```

## Lifted props

| Prop | Source and default |
|---|---|
| `host` | Scheduled task CRUD and `runScheduledTaskNow` in `lib/scheduledTasksApi`; device execution errors are mapped by `busyOf`. `subscribeScheduledTaskRan` delivers the project from `lib/openchamberEvents`; `openSession` resolves the route (refresh and retry for missing sessions), and `openLoopFile` opens the selected file in its project. Without the host, loading and mutations report their usual failures. |
| `projects` | Ordered entries from `useProjectsInSidebarOrder`; defaults to the admitted project store. |
| `chatsAvailable` | Inverse of `isVSCodeRuntime`; defaults to the NSH app's availability. |
| `renderProjectIcon` | Resolved `PROJECT_ICON_MAP`, `resolveProjectColor` and `ProjectIconImage` output from `lib/projectMeta`; the caller supplies the themed icon or image with its fallback. Without a resolved icon, the neutral folder is shown. |
| `formatDirectoryName` | Project directory label, with home-directory shortening, from `lib/utils`; absent, the project's explicit label or path is shown. |
| `formatSchedule` | `formatSchedule` from `scheduledTaskSchedule`; supply the fully formatted label. |
| `agentColor` | Resolved agent foreground from `useAgentColors`; absent, the line inherits muted foreground. |
| `accountDevices` | Resolved account device map from `useAccountDevices`; absent, the runner has no account devices. |
| `confirmDelete` | Confirmation result from the host; the NSH confirmation dialog supplies a fallback. |

## Dependencies and controls

- `scheduled-task-editor-dialog` owns the editor dialog and its focus on open and close.
- `scheduled-task-runner` owns the runner text and Run here button, including the disabled state and accessible name.
- Page scopes are buttons named by the project or Chats. Enter, Space and press select the scope and leave focus on its button. A scope has no disabled state.
- On mobile the combobox is named by its selection. Press, Enter, Space and ArrowDown open the menu; arrow keys navigate options and Escape returns focus to the trigger. The no-project option is still selectable.
- The enabled checkbox is named Pause or Enable followed by the task name. Space and press toggle it; Enter does nothing. Pressing its visible label toggles the same value. The task's pending mutation disables both.
- New task, Run now, Edit, Delete and Open session are buttons. Enter, Space and press activate them. No selected project disables New task. A pending mutation disables Run now, Edit and Delete; Open session stays available. New and Edit open the editor except for loops, where Edit opens the file. Delete confirms before mutating.
