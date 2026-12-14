# server-unavailable-screen registration

### packages/nsh/harness/Harness.tsx

```ts
import { ServerUnavailableScreenFixture } from "./fixtures/server-unavailable-screen";
  ["server-unavailable-screen", ServerUnavailableScreenFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ServerUnavailableScreenFixture } from "./server-unavailable-screen";
  ["server-unavailable-screen", ServerUnavailableScreenFixture],
```

### packages/nsh/ui-units.json

```json
    "components/connection/ServerUnavailableScreen.tsx": {
      "module": "src/ui/server-unavailable-screen.tsx",
      "exports": {
        "ServerUnavailableScreen": "ServerUnavailableScreen"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| server-unavailable-screen | `components/connection/ServerUnavailableScreen.tsx` | `src/ui/server-unavailable-screen.tsx` | Gives an initial connection failure its full-window surface, and an interrupted working session a non-modal notice at the composer or bottom safe area. The warm disclosure stays open across a change of failure kind and the notice does not focus itself. Restart, retry, copy logs and the native server-list action keep their runtime conditions. |
```

## Lifted props

- `unavailable`, `checking`, and `checkServerAvailability`: the availability owner's state and health check. Absent, no outage is shown. Error and recovery publication remain with that owner.
- `warm`, `noticeHost`: whether the connection has been reached and the composer's native notice placement. Without a host, a warm notice is placed at the bottom safe area. Without a reached server, `warmOnly` suppresses the notice.
- `restartAction`, `vsCode`, `remoteDesktop`, `nativeMobile`: the results of runtime identity checks and `restartActionFor`. Without an explicit action, OpenCode outage and VS Code offer Restart OpenCode. The VS Code path calls the supplied settings API.
- `runRestart`, `buildDiagnosticLog`, `leaveForServerList`: the unadmitted native restart, diagnostic-log builder and server disconnection actions. The host's server-list action must suppress reconnect until a manual connection. Log text is copied through `Clipboard` and remains local.

## Needs from other units

- `session-auth-gate`: `AuthShell` for the full cold failure surface.
- `desktop-host-switcher-inline`: the existing desktop action for the cold remote case and the open warm remote disclosure.
- The disclosure has a named button, expanded state, and keyboard Enter/Space activation. Its warm form does not move focus. The cold alertdialog is named by the outage title and described by the recovery text; Escape cannot dismiss it. The fixture tests restart routing, refusal to leave when only OpenCode is down, current-runtime recovery and the draft's preserved value and input focus.
