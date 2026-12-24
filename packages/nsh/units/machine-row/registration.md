# machine-row registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MachineRowFixture } from "./fixtures/machine-row";
```

```tsx
  ["machine-row", MachineRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MachineRowFixture } from "./machine-row";
```

```ts
  ["machine-row", MachineRowFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/machines/MachineRow.tsx": {
      "module": "src/ui/machine-row.tsx",
      "exports": {
        "MachineRow": "MachineRow"
      }
    },
```

## packages/nsh/src/ui/icons/names.json, packages/nsh/src/ui/icons/index.ts

No lines: `server`, `more` and `folder` are already registered.

## packages/nsh/DOCUMENTATION.md

```md
| Machine row | `sections/machines/MachineRow.tsx` | `src/ui/machine-row.tsx`: the Machines page tile (`bg-oc-tile`) with the reach dot and its label, the default mark, the satellite summary pill, route words or window addresses, the error line and its diagnostic, the removal, SSH and update lines, the actions menu (open or add a project, each saved window's actions, account window, rename, Auto, agent slots, retry, open in a tab, account items, remove), the offline and revoked notices with Pair again or Check again, the slot meter, the project chips, and the rename, slots and remove dialogs with busy and runtime-switch guards | Everything from modules outside `shared-modules.json` is a prop (Lifted props in `units/machine-row/registration.md`). The Auto checkbox item shows only its label: NSH's `DropdownMenuCheckboxItem` takes no children, so the second line (`settings.machines.autoInfo`) is missing. The rename field caps its text at 80 characters on change (React's `maxLength`); `required` is the disabled Save. The slot meter's bar is a width, not React's `scaleX` transform. Satellite tones are the `status-*` tokens of React's `var()` classes |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `isMobile?: boolean` | `useDeviceInfo().isMobile` of `lib/device`. Absent: `false` (the `xs` actions button) |
| `localProjects?: MachineLocalProject[]` | The registered local projects (`useProjectsStore` projects whose `locationOf` of `lib/locations/location` is local), each with `getProjectLabel(project, null)` of `sessionProjectListActions` as `displayLabel`. Absent: none |
| `nodeProjects?: MachineNodeProject[]` | `useNodesStore` (`lib/locations/nodes-store`) `nodes.get(hub.id).projects`; absent means no node, as `node === undefined` |
| `checkouts?: MachineCheckout[]` | `checkoutByDirectory`: the node's checkouts matched to a local project by `matchSidebarHubProject` (`session/sidebar/list/machineProjects`), each with `machinePathOf(directory)` of `lib/locations/location`. Absent: none |
| `hubDetails?: { compactText: string; title: string } \| null` | `machineDetails(hub, t)` of `machines/machine-row-text`. Absent: the window addresses |
| `notice?: MachineNotice` | `machineNotice(machine)` of `machines/machine-row-text`. Absent: none |
| `projects?: Machine["projects"]` | `visibleProjects(hub)` of `machines/machine-row-text`. Absent: none |
| `canOpenHere?: boolean` | `browserCanOpen(openUrl, location.hostname)` of `machines/machine-row-text`. Absent: `false` (the item is shown disabled) |
| `machineError?: { text: string \| null; diagnostic?: string }` | `machineErrorText(t, machine.errorCode, machine.error)` of `machines/machine-error`. Absent: its fallback, the machine's raw `error` without a diagnostic |
| `requestErrorText?: (failure: Error) => MachineErrorText` | `machineRequestErrorText(t, failure, 'settings.machines.requestFailed')` of `machines/machine-error`. Absent: the `requestFailed` text |
| `machineUpdate?: (hub, onMachineChange) => { state, request }` | `useMachineUpdate(hub)` and `useRequestMachineUpdate(onMachineChange)` of `hooks/useMachineUpdate`. A function the row calls once, so its checks live as long as the row and a new result redraws only the row. Absent: no update line or button |
| `retryMachine?`, `removeMachine?`, `updateMachine?` | The same functions of `lib/locations/nodes-api` (they fetch). Absent: the request fails and the row shows the request error toast |
| `revealMachineCheckout?: (project: { id: string }, checkout: string) => void` | `revealMachineCheckout` of `hooks/useMachineCheckoutNavigation`. Absent: nothing |
| `openMachineWorkDialog?: (request: MachineWorkRequest) => void` | `openMachineWorkDialog` of `machine-work/machineWorkDialogState`. Absent: nothing |
| `openExternalUrl?: (url: string) => void` | `openExternalUrl` of `lib/url`. Absent: nothing |

`activeProjectId` is read from `useProjectsStore` (admitted) through `select`.

## Needs from other units

- `dropdown-menu`: `DropdownMenuCheckboxItem` with children, for the Auto item's second line.
- `settings-section` (`./settings-section`, not written yet): `SETTINGS_NUMBER_INPUT_CLASS`.
- `satellite-projects` (`./satellite-projects`): `SatelliteProjects` with `machine` and `onChange`.
- `machine-update-action` (`./machine-update-action`): `MachineUpdateStatus` with `machine`; `MachineUpdateAction` with `machine`, `variant`, `className`, `updateState` and `requestUpdate`.
- `machine-account-facts` (`./machine-account-facts`): `MachineAccountMenuItems` with `account` (items inside the NSH dropdown menu), `MachineAccountNotice` with `account`, `pending`, `onSetUp`, and the `MachineAccount` type.

## Fixture notes

Both fixtures register one local project (`/Users/me/app`, label `app`): React through `useProjectsStore`, NSH through `localProjects`, so a hub with no projects offers "Add a project to …" in its menu on both sides. `machine-row-checkout` is a machine with its own id (`abcdefabcdef`) whose node, in React's `useNodesStore`, has a checkout of that project; NSH gets the same node projects and checkout through `nodeProjects` and `checkouts`. The other states keep the id `0123456789ab`, which has no node.

