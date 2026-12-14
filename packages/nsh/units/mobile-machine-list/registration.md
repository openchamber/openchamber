# mobile-machine-list registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MobileMachinesFixture } from "./fixtures/mobile-machine-list";
  ["mobile-machine-list", MobileMachinesFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileMachinesFixture } from "./mobile-machine-list";
  ["mobile-machine-list", MobileMachinesFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/MobileMachineList.tsx": {
      "module": "src/ui/mobile-machine-list.tsx",
      "exports": {
        "MobileMachines": "MobileMachines"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "macbook",
  "user",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_macbook from "./macbook.svg";
import icon_user from "./user.svg";
  "macbook": icon_macbook,
  "user": icon_user,
```

## packages/nsh/DOCUMENTATION.md

```md
| Phone machine list | `apps/MobileMachineList.tsx` | `src/ui/mobile-machine-list.tsx`: phone machine discovery, account sign-in states and connection actions | The phone host supplies account status, the existing account and hub connection actors, browser opening and welcome link routing. |
```

## Lifted props

| Prop | React source and default |
|---|---|
| `accountStatus`, `subscribeAccountStatus` | `useOpenChamberAccountStore` and `useAccountStatusOnMount`; absent status has no account rows. |
| `accountLists` | `useAccountMachineLists` results for signed-in accounts; absent lists have no rows. |
| `accountConnect` | `useAccountMachineConnect(connector, reload)` result. The host owns checking the account, asking for approval and connecting. The React `connector` parameter remains part of the public props; the host uses it when building this actor. |
| `hubMachines` | Result of `useMachineList` when hub actions are available; absent lists have no hub rows. |
| `signIn` | `accountActions.startSignIn`, `accountActions.cancelSignIn`, and `openExternalUrl`. Browser URL validation and routing remain in the host. |
| `subscribeWelcomeLinks` | `routeAccountLinksToWelcome` from `useWelcomeAccountLinks`; it registers a native reveal callback only in welcome mode. |
| `hasPhoneDeviceRequests` | Whether the `PhoneDeviceRequests` reader has pending requests. The wrapper has no padding when that child would return null. |

## Keyboard and accessibility

Machine and account rows are buttons named by their displayed title and hint. Enter and Space activate the same actions as a tap. A row without a route has no activation. Machine rows become disabled together while connecting or when the parent is busy; account settings and sign-in keep their separate disabled conditions. The account surface owns Escape, its close control and focus restoration. In the waiting flow, Open browser and Cancel retain the names provided by `DeviceFlowCode`.

## Needs from other units

- `mobile-sheet-list`: its current `MobileSheetRow` takes a single string label and string `meta`. This port uses a two-line machine-specific row with an inline busy icon and wrapping warning; it still uses the shared mobile section. A rich-label slot and icon-valued `meta` would allow the row to reuse the shared control.
- `device-flow-code`: fixture prefix `<testID>-open` and `<testID>-cancel` for its actual controls.
- `account-page`, `mobile-fullscreen-surface` and `phone-device-requests` mount the corresponding real surfaces. The fixture seeds account status and machine discovery; a pending device request needs the storage fixture from `phone-device-requests`.
