## packages/nsh/harness/Harness.tsx

```tsx
import { StatusRowContainerFixture } from "./fixtures/status-row-container";
  ["status-row-container", StatusRowContainerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { StatusRowContainerFixture } from "./status-row-container";
  ["status-row-container", StatusRowContainerFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/StatusRowContainer.tsx": {
      "module": "src/ui/status-row-container.tsx",
      "exports": {
        "StatusRowContainer": "StatusRowContainer"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Status row container | `packages/ui/src/components/chat/StatusRowContainer.tsx` | `src/ui/status-row-container.tsx`: resolves the active model name and forwards the status and background action to `StatusRow` | The host provides live assistant status and the background request with its error handling. A host shortcut registry can replace the native default binding. |
```

## Lifted props

| Prop | React module | Default |
|---|---|---|
| `activeModel` | `hooks/useAssistantStatus.ts`, `activeModel` | No provider or model label. The admitted `lib/modelDisplay.ts` still resolves a supplied model from the config catalog or humanizes its ID when the catalog has no entry. |
| `working` | `hooks/useAssistantStatus.ts`, fields read from `working` | Idle, with no row or background action. |
| `backgroundWork` | `hooks/useBackgroundSessionWork.ts`, returned callback | No background action. The host owns the request for the selected session and the failure toast with `chat.statusRow.background.failed`. |
| `registerBackgroundSessionWork` | `hooks/useKeybind.ts`, registration of `background_session_work` | NSH binds `mod+shift+b` while the background action is available. Hosts with a shortcut dispatcher register the named action there to honor overrides and ordering. The handler returns `false` while unavailable, so the dispatcher can try the next handler. |

## Needs from other units

`StatusRow` is imported from `./status-row`. The fixture and interaction steps use its test ID on the outer row, `${testID}-background` on its background button and `${testID}-background-tooltip` on that button's tooltip. The row and button own focus, Enter and Space activation, the 750 ms hover delay, tooltip dismissal and touch handling. The container does not draw its own button or tooltip.

## React tests

There are no colocated tests. The empty/idle guard in `components/chat/__tests__/issue-2903-subagent-status-line-only.test.tsx` is covered at the container boundary: a busy session with no messages shows a status, and the idle session shows no status.
