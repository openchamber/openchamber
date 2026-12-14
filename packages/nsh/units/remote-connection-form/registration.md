# Remote connection form registration

## packages/nsh/harness/Harness.tsx

```
import { RemoteConnectionFormFixture } from "./fixtures/remote-connection-form";
  ["remote-connection-form", RemoteConnectionFormFixture],
  ["remote-connection-form-empty", RemoteConnectionFormFixture],
  ["remote-connection-form-ready", RemoteConnectionFormFixture],
  ["remote-connection-form-narrow", RemoteConnectionFormFixture],
  ["remote-connection-form-rtl", RemoteConnectionFormFixture],
  ["remote-connection-form-invalid", RemoteConnectionFormFixture],
  ["remote-connection-form-testing", RemoteConnectionFormFixture],
  ["remote-connection-form-ok", RemoteConnectionFormFixture],
  ["remote-connection-form-auth", RemoteConnectionFormFixture],
  ["remote-connection-form-update-recommended", RemoteConnectionFormFixture],
  ["remote-connection-form-wrong-service", RemoteConnectionFormFixture],
  ["remote-connection-form-unreachable", RemoteConnectionFormFixture],
  ["remote-connection-form-incompatible", RemoteConnectionFormFixture],
  ["remote-connection-form-failed", RemoteConnectionFormFixture],
  ["remote-connection-form-saving", RemoteConnectionFormFixture],
  ["remote-connection-form-save-error", RemoteConnectionFormFixture],
  ["remote-connection-form-picker", RemoteConnectionFormFixture],
  ["remote-connection-form-picker-empty", RemoteConnectionFormFixture],
  ["remote-connection-form-picker-error", RemoteConnectionFormFixture],
  ["remote-connection-form-picker-loading", RemoteConnectionFormFixture],
  ["remote-connection-form-without-writer", RemoteConnectionFormFixture],
  ["remote-connection-form-import-blank", RemoteConnectionFormFixture],
  ["remote-connection-form-import-invalid", RemoteConnectionFormFixture],
  ["remote-connection-form-import-ready", RemoteConnectionFormFixture],
  ["remote-connection-form-import-headers", RemoteConnectionFormFixture],
  ["remote-connection-form-import-testing", RemoteConnectionFormFixture],
  ["remote-connection-form-import-failed", RemoteConnectionFormFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { RemoteConnectionFormFixture } from "./remote-connection-form";
  ["remote-connection-form", RemoteConnectionFormFixture],
  ["remote-connection-form-empty", RemoteConnectionFormFixture],
  ["remote-connection-form-ready", RemoteConnectionFormFixture],
  ["remote-connection-form-narrow", RemoteConnectionFormFixture],
  ["remote-connection-form-rtl", RemoteConnectionFormFixture],
  ["remote-connection-form-invalid", RemoteConnectionFormFixture],
  ["remote-connection-form-testing", RemoteConnectionFormFixture],
  ["remote-connection-form-ok", RemoteConnectionFormFixture],
  ["remote-connection-form-auth", RemoteConnectionFormFixture],
  ["remote-connection-form-update-recommended", RemoteConnectionFormFixture],
  ["remote-connection-form-wrong-service", RemoteConnectionFormFixture],
  ["remote-connection-form-unreachable", RemoteConnectionFormFixture],
  ["remote-connection-form-incompatible", RemoteConnectionFormFixture],
  ["remote-connection-form-failed", RemoteConnectionFormFixture],
  ["remote-connection-form-saving", RemoteConnectionFormFixture],
  ["remote-connection-form-save-error", RemoteConnectionFormFixture],
  ["remote-connection-form-picker", RemoteConnectionFormFixture],
  ["remote-connection-form-picker-empty", RemoteConnectionFormFixture],
  ["remote-connection-form-picker-error", RemoteConnectionFormFixture],
  ["remote-connection-form-picker-loading", RemoteConnectionFormFixture],
  ["remote-connection-form-without-writer", RemoteConnectionFormFixture],
  ["remote-connection-form-import-blank", RemoteConnectionFormFixture],
  ["remote-connection-form-import-invalid", RemoteConnectionFormFixture],
  ["remote-connection-form-import-ready", RemoteConnectionFormFixture],
  ["remote-connection-form-import-headers", RemoteConnectionFormFixture],
  ["remote-connection-form-import-testing", RemoteConnectionFormFixture],
  ["remote-connection-form-import-failed", RemoteConnectionFormFixture],
```

## packages/nsh/ui-units.json

```
    "components/onboarding/RemoteConnectionForm.tsx": {
      "module": "src/ui/remote-connection-form.tsx",
      "exports": {
        "RemoteConnectionForm": "RemoteConnectionForm"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Remote connection form | `components/onboarding/RemoteConnectionForm.tsx` | `src/ui/remote-connection-form.tsx` provides the server picker, connection probe, recovery actions, and approved Connect Link import. | The host supplies address resolution, probing, persistence, link redemption and restart. |
```

## Lifted props

- `resolveDesktopHostUrl` supplies the real resolver's validated saved address and optional redemption destination. An absent resolver leaves the address actions disabled. `desktopHostProbe` supplies `HostProbeResult` and defaults to unreachable.
- `desktopHostsGet` supplies the represented instance list and the latest list before an update. `desktopHostsSet` persists the resulting host list and selected ID. When either binding is absent, mutations show the localized save error without announcing success, redeeming a pairing link, or restarting.
- `importDesktopHostPairing`, `isDesktopShell`, `restartDesktopApp`, and `navigateToRedeemUrl` run the same host operations as React. Headers still pass through the admitted parser and masked consent dialog before redemption; the displayed address remains separate from what is persisted.
- `initialView`, `initialConnectLink`, and `initialFeedback` seed the form state. The React fixture reaches the same branches via the actual controls and mocked desktop/network boundaries; both fixtures use matching locale parameters.

## Needs from other units

- `input/input` needs to forward the URL keyboard type, expose focus from the visible caption, and expose a separate direct editable ID if a native driver requires it. This unit uses the shared input and its accessible name.

## React test mapping

No colocated React test. The native tests assert layout boxes for every fixture state, the exact validated probe URL, selected host and callback routes, blocked/busy disabled behavior, keyboard and pointer recovery, and the host's permission to persist before announcing a connection. The Connect Link tests check masked consent and that cancellation cannot reach the import or save binding.
