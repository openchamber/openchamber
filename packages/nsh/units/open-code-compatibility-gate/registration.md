# open-code-compatibility-gate registration

### packages/nsh/harness/Harness.tsx

```tsx
import { OpenCodeCompatibilityGateFixture } from "./fixtures/open-code-compatibility-gate";
  ["open-code-compatibility-gate", OpenCodeCompatibilityGateFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { OpenCodeCompatibilityGateFixture } from "./open-code-compatibility-gate";
  ["open-code-compatibility-gate", OpenCodeCompatibilityGateFixture],
```

### packages/nsh/ui-units.json

```json
    "components/update/OpenCodeCompatibilityGate.tsx": {
      "module": "src/ui/open-code-compatibility-gate.tsx",
      "exports": {
        "OpenCodeCompatibilityGate": "OpenCodeCompatibilityGate"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "arrow-right",
  "download",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_right from "./arrow-right.svg";
import icon_download from "./download.svg";
  "arrow-right": icon_arrow_right,
  "download": icon_download,
```

### packages/nsh/DOCUMENTATION.md

```md
| OpenCode compatibility gate | `update/OpenCodeCompatibilityGate.tsx` | `src/ui/open-code-compatibility-gate.tsx`: children stay mounted while checks are pending or compatible, and the recovery screen replaces them on a confirmed incompatibility. It shows the minimum and binary, blocks requests to the former runtime from updating the next one, and exposes installation, recheck, the guide and desktop machine-switching. | The host supplies the authoritative checks, recovery, and restart/bootstrap callbacks. NSH uses the shared runtime-switch adapter for invalidation. |
```

## Lifted props

- `host.takeCompatibilityCheck` and `host.runCompatibilityCheck` return the results of `openCodeCompatibilityCheck.ts`. Prefetch consumption, retry after authentication fails, and the local desktop readiness shortcut remain there. Null means no HTTP verdict is required; an unavailable or failed read preserves the last authoritative visible state.
- `host.recoverOpenCode` returns the result of `lib/opencode/compatibility.ts`. Reconnecting to v1 yields the new incompatible detail. Reconnecting to a supported CLI resolves only after its restart succeeds. Install resolves after the host reports success. The component never chooses or invokes an installer itself.
- `host.reload` restarts renderer bootstrap after successful recovery. `host.dismissInitialLoading` removes the host's initial loading view when the gate replaces the app. When there is no compatibility host, children render as before the browser has a verdict.
- `showDesktopSwitcher` lets a wrapper model the host's desktop availability. By default the `DesktopHostSwitcherInline` unit makes that decision itself.

## Needs from other units

- `desktop-host-switcher-inline`: use the existing `DesktopHostSwitcherInline` API. A `testID` on its button supports keyboard and accessibility comparisons.
- The compatibility and recovery modules remain browser/host-owned. Their tests of HTTP request sequencing and desktop readiness are represented in the fixture as host outcomes; their platform I/O needs its own verification when the native host integration lands.

## Runtime ownership

- Web and hosted mobile use the existing React compatibility endpoint. Capacitor checks only once connected to a runtime. VS Code additionally rechecks on its existing extension connection event. Electron keeps the native readiness shortcut and existing rollback policy. This port changes none of those entry points.
- The Native Shell gate uses its caller's trusted check/recovery adapter. Disabled gating or an unavailable adapter renders the original connection/bootstrap flow. Install and reconnect are explicit user actions, and both stay disabled until the outstanding action settles. Completion from a previous runtime cannot reload the current one.

## Controls

- Install and Check again are buttons. Enter, Space and press activate them; pending work replaces the action label with a polite progress announcement and disables both buttons. Failures remain visible in an alert and allow another attempt.
- The guide is a link, takes keyboard focus, and opens the original external guide. The older bundled build links to OpenChamber releases; other installation types open the OpenCode download guide.
- The desktop machine switcher stays available in recovery and uses the shared dialog. The recovery body can drag the native window; interactive rows opt out.
