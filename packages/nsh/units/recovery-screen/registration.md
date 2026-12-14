# recovery-screen registration

The screen fills its window, so each state is its own fixture unit: one `RecoveryScreenFixture` under every state id, picking its state from `host.params.unit` in NSH and from the page's `unit` query parameter in React.

## packages/nsh/harness/Harness.tsx

```
import { RecoveryScreenFixture } from "./fixtures/recovery-screen";
  ["recovery-screen", RecoveryScreenFixture],
  ["recovery-screen-remote-unreachable", RecoveryScreenFixture],
  ["recovery-screen-remote-incompatible", RecoveryScreenFixture],
  ["recovery-screen-remote-wrong-service", RecoveryScreenFixture],
  ["recovery-screen-remote-missing", RecoveryScreenFixture],
  ["recovery-screen-missing-default-host", RecoveryScreenFixture],
  ["recovery-screen-retrying", RecoveryScreenFixture],
  ["recovery-screen-no-local", RecoveryScreenFixture],
  ["recovery-screen-remote-form", RecoveryScreenFixture],
  ["recovery-screen-remote-form-wrong-service", RecoveryScreenFixture],
  ["recovery-screen-remote-form-no-local", RecoveryScreenFixture],
  ["recovery-screen-narrow", RecoveryScreenFixture],
  ["recovery-screen-rtl", RecoveryScreenFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { RecoveryScreenFixture } from "./recovery-screen";
  ["recovery-screen", RecoveryScreenFixture],
  ["recovery-screen-remote-unreachable", RecoveryScreenFixture],
  ["recovery-screen-remote-incompatible", RecoveryScreenFixture],
  ["recovery-screen-remote-wrong-service", RecoveryScreenFixture],
  ["recovery-screen-remote-missing", RecoveryScreenFixture],
  ["recovery-screen-missing-default-host", RecoveryScreenFixture],
  ["recovery-screen-retrying", RecoveryScreenFixture],
  ["recovery-screen-no-local", RecoveryScreenFixture],
  ["recovery-screen-remote-form", RecoveryScreenFixture],
  ["recovery-screen-remote-form-wrong-service", RecoveryScreenFixture],
  ["recovery-screen-remote-form-no-local", RecoveryScreenFixture],
  ["recovery-screen-narrow", RecoveryScreenFixture],
  ["recovery-screen-rtl", RecoveryScreenFixture],
```

## packages/nsh/ui-units.json

```json
    "components/onboarding/RecoveryScreen.tsx": {
      "module": "src/ui/recovery-screen.tsx",
      "exports": {
        "RecoveryScreen": "RecoveryScreen"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Recovery screen | `onboarding/RecoveryScreen.tsx`, `desktopRecoveryRouting.ts` (shared) | `src/ui/recovery-screen.tsx` on `desktop-connection-recovery` and `remote-connection-form`: retry (desktop restart, else config reload and the owner's retry), use local (local setup, or saving local as the default and restarting / reloading), use remote (the remote form, prefilled unless the host is the wrong service), updating an incompatible server and its outcomes | The desktop shell, its host list, server update and restart, the config reload and the window reload are not admitted (`lib/desktop`, `lib/desktopHosts`, `lib/runtime-fetch`, `window.location`): lifted props |
```

## Lifted props

- `isDesktopShell?: boolean` — `isDesktopShell()` (`lib/desktop`). Absent: a browser.
- `restartDesktopApp?: () => Promise<boolean>` — `restartDesktopApp` (`lib/desktop`). Absent: no restart (reported as not restarted).
- `desktopHosts?: { desktopHostsGet, desktopHostsSet, desktopHostUpdateServer, waitForDesktopHostUpdated, normalizeHostUrl }` — `lib/desktopHosts`. Absent: no first-choice saving and no server update offer.
- `reloadConfig?: () => Promise<void>` — `runtimeFetch('/api/config/reload', { method: 'POST' })`. Absent: nothing is reloaded before `onRetry`.
- `reloadWindow?: () => void` — `window.location.reload()`. Absent: nothing.

## Needs from other units

- `desktop-connection-recovery` (not written yet): `DesktopConnectionRecovery` with React's props and `testID`.
- `remote-connection-form` (not written yet): `RemoteConnectionForm` with React's props and `testID`.
