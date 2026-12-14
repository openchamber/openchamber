## `packages/nsh/harness/Harness.tsx`

```tsx
import { ScheduledTaskRunnerLineFixture } from "./fixtures/scheduled-task-runner";
  ["scheduled-task-runner", ScheduledTaskRunnerLineFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ScheduledTaskRunnerLineFixture } from "./scheduled-task-runner";
  ["scheduled-task-runner", ScheduledTaskRunnerLineFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/session/ScheduledTaskRunner.tsx": {
      "module": "src/ui/scheduled-task-runner.tsx",
      "exports": {
        "ScheduledTaskRunnerLine": "ScheduledTaskRunnerLine",
        "RunHereButton": "RunHereButton"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Scheduled task runner | `packages/ui/src/components/session/ScheduledTaskRunner.tsx` | `src/ui/scheduled-task-runner.tsx`: remote device line and Run on this machine action | The caller supplies `otherRunnerOf`'s result because the account device module is not admitted. |
```

## Lifted props

`otherRunner?: { id: string; name: string | null } | null` on both exports carries the result of `otherRunnerOf(task, devices)` from `packages/ui/src/components/session/scheduledTaskDevice.ts`. The caller resolves it once for both components. An absent or null result hides both. A non-null result with a null name shows the translated unknown-device label and the same action.

`task` and `devices` retain React's prop names and types. Both are inputs to the caller's resolver. The Native Shell components render its result.

## Needs from other units

None. The existing Button supplies disabled behavior, the button role, and Enter, Space and Tab. The runner sets the icon-button padding and keyboard-visible focus fill. The existing server icon and theme tokens need no registration.

## Test coverage

There is no test file beside `ScheduledTaskRunner.tsx`. The fixture also covers `scheduledTaskDevice.test.ts`: a named remote device, an unlisted or unnamed device, and no runner when the current device owns the task, the task is enabled here, sync is off, the task has no runner, or the account is unavailable. The reference fixture uses React's resolver on those inputs. The native fixture supplies the corresponding outcomes and asserts the visible label, action, or absence. Loop-file tasks and blank device names get their own cases.

The action keeps focus when the keyboard activates it. Tab skips disabled actions. Hover takes the ghost fill; holding the button down adds no separate pressed color. The action has the translated visible name, and both server icons are decorative.
