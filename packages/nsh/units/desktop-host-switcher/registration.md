# desktop-host-switcher registration

### packages/nsh/harness/Harness.tsx

```tsx
import { DesktopHostSwitcherDialogFixture } from "./fixtures/desktop-host-switcher";
  ["desktop-host-switcher", DesktopHostSwitcherDialogFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { DesktopHostSwitcherDialogFixture } from "./desktop-host-switcher";
  ["desktop-host-switcher", DesktopHostSwitcherDialogFixture],
```

### packages/nsh/ui-units.json

```json
    "components/desktop/DesktopHostSwitcher.tsx": {
      "module": "src/ui/desktop-host-switcher.tsx",
      "exports": {
        "DesktopHostSwitcherDialog": "DesktopHostSwitcherDialog"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "plug-2",
  "star",
  "star-fill",
```

### packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`; the three `.svg` files are committed.

```ts
import icon_plug_2 from "./plug-2.svg";
import icon_star from "./star.svg";
import icon_star_fill from "./star-fill.svg";
  "plug-2": icon_plug_2,
  "star": icon_star,
  "star-fill": icon_star_fill,
```

### packages/nsh/DOCUMENTATION.md

```md
| Desktop host switcher | `desktop/DesktopHostSwitcher.tsx` | `src/ui/desktop-host-switcher.tsx`: `DesktopHostSwitcherDialog` as a dialog or `embedded`: the current and default machine, refresh, a row per machine with its status dot, status line (latency, via relay, SSH phase), Current and SSH badges, its address, the machine update action, Connect for an idle or failed SSH machine, set as default (disabled for a blocked machine), open in a new window (disabled while blocked, a spinner while opening), the edit panel, Add machine or the policy note, the error line, and the SSH/check connecting dialog with Switch to local and Retry; the row status falls back to Connected for the active machine while the runtime is connected | The hosts, their probe and SSH state and every action (`lib/desktopHosts`, `desktopCurrentHost`, `desktopHostStatus`, `desktopSsh`, `desktopRelayRestore`, `relay/*`, `runtime-switch` switching, `useHostSwitcherRechecks`, `useHostMachines`, `desktopWindowOpens`, toasts) are the host's: lifted props; `onHostSwitched` is the host's to call after a switch; the fixture shows the embedded panel only (the non-embedded dialog would cover the page); the Local row's address in the React fixture follows the bridge's local origin. React never sets `editingId` (no control starts an edit), so the edit panel is unreachable there and is not a fixture state |
```

## Lifted props

All stand for the desktop modules the React dialog drives itself, none admitted (`lib/desktop.ts`, `lib/desktopHosts.ts`, `lib/desktopCurrentHost.ts`, `lib/desktopHostStatus.ts`, `lib/desktopHostWake.ts`, `lib/desktopRelayRestore.ts`, `lib/relay/runtime-tunnel.ts`, `lib/relay/tunnel-client.ts`, `lib/desktopSsh.ts`, `components/desktop/desktopSshConnection.ts`, `components/desktop/useHostMachines.ts`, `components/desktop/desktopWindowOpens.ts`, `components/desktop/useOpenRemoteInstancesSettings.ts`, `hooks/useHostSwitcherRechecks.ts`):

- `hosts?: DesktopHostSwitcherRow[]`: the machines with Local first (`withLocalDesktopHost`), each with its redacted label and address (`redactSensitiveUrl`), `relayOnly`, SSH flag and phase, probe status, pending probe, latency, via relay, active (`resolveCurrentDesktopHost`), default, opening a window, and its machine for the update action (`machineOfHost`).
- `currentLabel`, `defaultLabel`: the current and default machine's redacted labels.
- `desktopAvailable` (`isDesktopShell()`, absent: true), `isLoading`, `isProbing`, `isSaving`, `switchingHostId`, `sshWindowConnectPending`, `remoteBlocked`, `error`, `editing`, `switchModal`, `hasLocalOrigin`.
- `onRefresh` (`probeDesktopHosts`), `onSwitch` (`handleSwitch`), `onConnectSsh` (`connectSshHostInPlace`), `onSetDefault`, `onOpenInNewWindow`, `onAddMachine` (`useOpenRemoteInstancesSettings`), `onEditChange`, `onCancelEdit`, `onCommitEdit`, `onSwitchToLocal`, `onRetrySwitch`, `onCancelSwitch`, `onSwitchModalClose`.

## Needs from other units

- `machine-update-action`: `MachineUpdateAction` with React's props (`machine`, `variant`), imported from `./machine-update-action`.

## Fixture

The React fixture answers the desktop bridge for the whole page, so every frame shows the same ten machines: Local (current and default), connected, unreachable, auth required (a long Ukrainian label), update recommended, incompatible, wrong service, and SSH machines idle, ready and failed. Frames differ by width and direction. The NSH fixture keeps the switching machine and the switch dialog in signals, as React's dialog does: pressing Switch on the unreachable machine opens the check dialog with React's unreachable message, Retry and Switch to Local (`interactions.json`), and Connect on an idle SSH machine shows its spinner (React keeps polling the idle phase until its timeout). The React tagger names the open switch dialog after the first state, which is where every interaction that opens it starts.

States the one-bridge page cannot show beside the others, so not in the fixtures: loading (the hosts read pending), the load error line, the policy note (`remoteMachinesBlocked`), a probe still running (Checking, which also keeps Refresh disabled), a relay-only machine, and the opening-a-window spinner.
