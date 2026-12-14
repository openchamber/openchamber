## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileAccountSheetsFixture } from "./fixtures/mobile-account-sheets";
  ["mobile-account-sheets", MobileAccountSheetsFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MobileAccountSheetsFixture } from "./mobile-account-sheets";
  ["mobile-account-sheets", MobileAccountSheetsFixture],
```

## `packages/nsh/ui-units.json`

```json
    "apps/MobileAccountSheets.tsx": {
      "module": "src/ui/mobile-account-sheets.tsx",
      "exports": {
        "MobileAccountSheets": "MobileAccountSheets"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Mobile account sheets | `apps/MobileAccountSheets.tsx` | `src/ui/mobile-account-sheets.tsx` | The composition has no controls or state of its own. Account key storage and notification permission are supplied to the child units by their host. No colocated React tests. |
```

## Lifted props

- `keysSheet` forwards the keys sheet's props to `MobileAccountKeysSheet`. The fixture supplies `prompt` and `cancelAccountKeysPrompt` from the contract of `@/lib/account/accountKeysPrompt`.
- `notificationsAsk` forwards the notification sheet's props to `MobileNotificationsAsk`. The fixture supplies `ask`, `setNotificationsAsk`, `declinePhoneNotificationsAsk` and `turnOnPhoneNotifications` from the contract of `@/lib/account/phoneNotifications`.
- Both groups are optional. The composition still mounts both children in React order. Their default inputs leave both prompts closed.

## Needs from other units

- `mobile-account-keys-sheet`: accept `prompt`, `cancelAccountKeysPrompt` and `testID`. Pass `testID` to the dialog. The composition cases hold account key storage at its default checking state. The key setup, enrolment and storage result controls belong to the child units.
- `mobile-notifications-ask`: accept `ask`, `setNotificationsAsk`, `declinePhoneNotificationsAsk`, `turnOnPhoneNotifications` and `testID`. Pass `testID` to the dialog and use `${testID}-not-now` and `${testID}-turn-on` for the two footer buttons when `testID` is set.
- `mobile-overlay-panel`: the close control comes from the shared panel. When both sheets are open, the panel's unscoped internal test IDs occur in both. The stacking case targets the dialogs by their distinct IDs and dismisses them with Escape.

## Controls

The composition adds no focus target. Each sheet keeps its own dialog label and Close button. The notification sheet also names its footer buttons Not now and Turn on. The buttons use their normal pointer and keyboard activation. A pending permission request disables Turn on, and a blocked request removes it. Escape dismisses the topmost sheet first.

The sheets size to the viewport. For a narrow layout comparison, run the stacking cases at 320 px on both runtimes. The headless behavior test already opens those cases at that width.
