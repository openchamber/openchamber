# Remote instances page registration

### packages/nsh/harness/Harness.tsx

```tsx
import { RemoteInstancesPageFixture } from "./fixtures/remote-instances-page";
  ["remote-instances-page", RemoteInstancesPageFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```tsx
import { RemoteInstancesPageFixture } from "./remote-instances-page";
  ["remote-instances-page", RemoteInstancesPageFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/remote-instances/RemoteInstancesPage.tsx": {
      "module": "src/ui/remote-instances-page.tsx",
      "exports": { "RemoteInstancesPage": "RemoteInstancesPage" }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| remote-instances-page | `components/sections/remote-instances/RemoteInstancesPage.tsx` | `src/ui/remote-instances-page.tsx` | Composes the machines list, local settings, connected devices, desktop add/edit forms, and SSH editor. Secrets use the masked native field. The desktop adapter owns host checks, SSH, pairing, persistence, confirmations and enterprise policy. Rename-only relay edits preserve the whole existing host. The page does not open a listener or implement a transport. |
```

## Lifted props

- `isDesktopShell`, `runtimeKey`, and `remoteMachines`: desktop shell, runtime switch, and enterprise-policy state. Absent values do not expose desktop management or remote machine registration.
- `hosts.windows`: the list and window actions from `desktopWindowControls`, including resolved direct/relay probe status. It takes the two edit callbacks used by this page. `hosts.rename`, `saveAddress`, and `importLink` carry the desktop host mutation and the existing URL validation, header confirmation and pairing flow. The native page does not normalize or redeem credentials on its own.
- `ssh`: import candidates, fuzzy search results, create and select operations, editor values and actions, log state and actions, pattern dialog and confirmation. The adapter owns SSH validation, retries and auto-recovery, command execution, storage and the host bridge. Disabling connection actions and selecting a remedy use the result from that adapter.
- `machines`, `thisComputer`, and `devices`: machine list, local settings, enterprise-filtered `useDeviceClientAuth`, client refresh, and pairing dialog state. Without a device adapter there are no device controls. `confirmHeaders` is the existing header confirmation rendered by the host.

## Controls and outstanding coverage

- Add Machine, Edit Connection, SSH setup, connection actions, and the nested dialogs use named buttons and native disabled states; the connection method chooser owns selection focus. Save submits the form, Cancel closes it, Escape dismisses a dialog when it is not busy. Relay edit uses only the name field; other connection credentials remain masked.
- The paired fixtures cover direct, empty, web, policy-blocked, relay rename, narrow, translated, RTL and the idle/ready/error SSH summary. Working SSH advanced settings models, all device states, host add/error interactions and dialog focus coverage still need paired integration cases.
- The relay rename assertions from `RemoteInstancesPage.test.tsx` verify both with and without a learned LAN address. Its two direct-to-relay probe tests still need counterpart coverage through the eventual native desktop adapter; the current fixture exercises the direct results only. The fixture never uses a real relay credential or endpoint.
