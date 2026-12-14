# machines-section registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MachineAccessFieldFixture } from "./fixtures/machines-section";
```

```tsx
  ["machines-section", MachineAccessFieldFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MachineAccessFieldFixture } from "./machines-section";
```

```ts
  ["machines-section", MachineAccessFieldFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/machines/MachinesSection.tsx": {
      "module": "src/ui/machines-section.tsx",
      "exports": {
        "MachineAccessField": "MachineAccessField",
        "ThisComputerSection": "ThisComputerSection",
        "MachinesSection": "MachinesSection"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| MachineAccessField, ThisComputerSection, MachinesSection | `components/sections/machines/MachinesSection.tsx` | `src/ui/machines-section.tsx`: the account hub switch, local settings and the machine list, including policy, loading, diagnostic, empty, account-only and joined desktop/hub rows, and the add and account setup dialogs | The host runs the policy, settings, account, machine list and desktop-window services and supplies their results. The component uses the shared window/hub join and retains the account row matching and add/setup transitions. Container-query selection is supplied as `wide`; live status messages use polite announcements. |
```

## Lifted props

- `policy`: enterprise policy store's known status and `remoteMachines`. Unknown is hidden; known policy-off shows its explanation in the machine list.
- `accountsAvailable`, `accounts`: OpenChamber account store status and account summaries.
- `access`, `agentSlots`, `autoLocal`: return values of `useMachineAccess`, `useAgentSlots` and `useAutoIncludesLocal`.
- `machineList`: the `useMachineList` result plus `hubOff` and `failureText`, derived by the host from `MachineRequestError` and `machineRequestErrorText`. The host also owns `useRefreshStaleWindows`.
- `accountLists`, `accountKeys`, `accountSource`, `accountWindowFor`: values from `useAccountMachineLists`, `useAccountStorage`, `useAccountMachineSource`, and `useAccountWindows`.
- `wide`: whether the settings content reaches the React container's `@3xl` breakpoint.

## Needs from other units

The listed dependencies supply their React props and their own data, keyboard, focus and dialog contracts. `SettingsSection` needs `contentClass`, `testID`, `headerAction` and `settingsItem`; `SettingsCheckboxRow` needs `footer`, `testID` and its labeled, disabled checkbox; `SettingsInlineLink` needs `onPress` and `testID`.

## Fixture coverage

The React fixture configures the real stores and serves fixture responses to the React hooks. The native fixture supplies the same data via the lifted props. The behavior test checks exposed policy text, disabled/loading settings, exact save values, the diagnostic, account row joins and the Add dialog. There are no adjacent `MachinesSection*.test.tsx` files in React.

The current fixtures do not yet reproduce the account setup dialog, an added or renewed machine, or pending saves in both runtimes. The brief's second pass must cover those paths.
