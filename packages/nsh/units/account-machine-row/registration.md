# account-machine-row registration

### packages/nsh/harness/Harness.tsx

```tsx
import { AccountMachineRowFixture } from "./fixtures/account-machine-row";
```

```tsx
  ["account-machine-row", AccountMachineRowFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { AccountMachineRowFixture } from "./account-machine-row";
```

```ts
  ["account-machine-row", AccountMachineRowFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/machines/AccountMachineRow.tsx": {
      "module": "src/ui/account-machine-row.tsx",
      "exports": {
        "AccountMachineRow": "AccountMachineRow"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Account machine row | `sections/machines/AccountMachineRow.tsx` | `src/ui/account-machine-row.tsx`: an account machine that is not connected yet, as an `oc-tile` card: name with a spinner while connecting, the state line with its error, the window notice, connect (outline, disabled with a spinner while busy) for a machine with a server that can be connected, the actions menu (switch window, the account facts) when there is a window action or an account, and the account notice; nothing for a connected machine or one that is not a server | `useDeviceInfo().isMobile` (`lib/device`, not shared) is the `isMobile` prop: the menu trigger is the icon size on phones. The `title` tooltips of the name and state line (the full text when truncated) have no NSH counterpart |
```

## Lifted props

- `isMobile?: boolean`: `useDeviceInfo().isMobile` (`lib/device.ts`).
- `accountWindow` is `{ state, open, disabled }` as React's `AccountWindowAction` (`useAccountWindows.ts`); its `state` is the landed `account-window-notice` unit's type.

## Needs from other units

- `machine-account-facts` (`./machine-account-facts`): `MachineAccountMenuItems` (`account`) as dropdown items, `MachineAccountNotice` (`account`), and the `MachineAccount` type.
