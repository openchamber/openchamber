# Phone device requests registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { PhoneDeviceRequestsFixture } from "./fixtures/phone-device-requests";
  ["phone-device-requests", PhoneDeviceRequestsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { PhoneDeviceRequestsFixture } from "./phone-device-requests";
  ["phone-device-requests", PhoneDeviceRequestsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/account/storage/PhoneDeviceRequests.tsx": {
      "module": "src/ui/phone-device-requests.tsx",
      "exports": {
        "PhoneDeviceRequests": "PhoneDeviceRequests"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Phone device requests | `sections/account/storage/PhoneDeviceRequests.tsx` | `src/ui/phone-device-requests.tsx` | Storage reads and enrolment effects come from the host through `keys`, `busy`, and `requestActions`. `EnrolmentRequest` owns the row controls and their local state. React has no colocated tests for this unit. |
```

## Lifted props

| Prop | React owner | Omitted |
|---|---|---|
| `keys` | `@/hooks/useAccountStorage`, `useAccountStorage(true).keys` | No requests render, as while storage has no snapshot. The first ready account with pending requests supplies the list. |
| `busy` | `@/hooks/useEnrolmentFlows`, `useEnrolmentFlows(storage, keys).busy` | No action is in flight. |
| `requestActions` | `@/hooks/useEnrolmentFlows`, `useEnrolmentFlows(storage, keys).requestActions` | Approval returns `null`, other actions do nothing, and the scanner is unavailable, as with no backend. The caller binds these callbacks to the first eligible account. |

## Needs from other units

`enrolment-request` supplies the React `EnrolmentRequest` export and action types. The list uses the row's `testID` for stable identity in comparisons. The interaction fixture uses that ID with the suffixes `code`, `approve`, `scan`, `match`, `deny`, `match-none`, `choice-<code>`, `waiting`, and `error` for the corresponding controls and status text.

The code field is a textbox named by its device-specific label. Return submits a valid code. Tab skips disabled buttons and Space activates the focused button. Button names match their visible labels, including the grouped match codes. Disabled buttons do not activate. These behaviors belong to each enrolment row and the list forwards its request, busy state and callbacks.

## Reference fixture

The fixture drives the real React hooks with a fixture phone host and a cancelled QR scan. Each mounted component reads its own synthetic account snapshot. The refresh request stays pending to keep those snapshots separate. The loading and empty cases both draw nothing. For the busy case the fixture starts a real match action and holds its result. A wrong approval code and a successful match start enter their states through the real row controls.
