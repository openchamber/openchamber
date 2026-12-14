# account-keys-panel registration

### packages/nsh/harness/Harness.tsx

```tsx
import { AccountKeysPanelFixture } from "./fixtures/account-keys-panel";
```

```tsx
  ["account-keys-panel", AccountKeysPanelFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { AccountKeysPanelFixture } from "./account-keys-panel";
```

```ts
  ["account-keys-panel", AccountKeysPanelFixture],
```

### packages/nsh/ui-units.json

```json
    "components/sections/account/AccountKeysPanel.tsx": {
      "module": "src/ui/account-keys-panel.tsx",
      "exports": {
        "AccountKeysPanel": "AccountKeysPanel"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Account keys panel | `sections/account/AccountKeysPanel.tsx` | `src/ui/account-keys-panel.tsx`: the panel for one account's keys: checking (with busy dots) while the storage has no entry or no backend, offline when it failed to load, the recovery kit while a draft and its kit are there, set up, join (`JoinStorage`), the enrolment code (`EnrolmentCodePanel`), and a problem line in the warning color; ready keys finish the prompt | Every value comes from modules that are not shared (the storage view, its draft kit, the enrolment flows, the account store's email, the prompt's cancel): they are props (registration.md). `useAccountKeysReady` is the one effect it is, written in place. Without `enrolmentFlows` the panel runs its own busy flag and reports a failure as the generic storage toast text, since `failureText` lives in `hooks/useEnrolmentFlows.ts` |
```

## Lifted props

- `storage?: AccountStorageView` (`backend`, `keys`, `loadFailed`, `reload`, `apply`): `useAccountStorage(true)` (`hooks/useAccountStorage.ts`). The backend needs only `beginSetup`, `startEnrolment`, `confirmDraft`, `confirmMatchSeen`, `cancelEnrolment`, `restore` (`AccountKeysBackend`). Absent, the panel says it is checking.
- `email?: string`: `useOpenChamberAccountStore`'s account email (`stores/useOpenChamberAccountStore.ts`).
- `kit?: string | null` and `onKitChange?: (kit) => void`: `useAccountStorageDraft(backend, keys)` (`hooks/useAccountStorage.ts`, which reads the draft's kit from the backend). Absent, the panel keeps the kit `beginSetup` returns.
- `enrolmentFlows?: { busy, run, canScan, scanToJoin }`: `useEnrolmentFlows(storage, keys)` (`hooks/useEnrolmentFlows.ts`).
- `failureText?: (error) => string`: `failureText(t, error)` (`hooks/useEnrolmentFlows.ts`).
- `cancelAccountKeysPrompt?: () => void`: `cancelAccountKeysPrompt` (`lib/account/accountKeysPrompt.ts`).

## Needs from other units

- `settings-section` (`./settings-section`): the `SETTINGS_HELPER_CLASS` export (React's `typography-meta text-muted-foreground`, here as NSH classes for a `Text`).
- `recovery-kit-panel` (`./recovery-kit-panel`): `RecoveryKitPanel` with `kit`, `kind`, `email`, `busy`, `error`, `onConfirm(check)`, `onCancel`, and `testID`.
- `join-storage` (`./join-storage`): `JoinStorage` (`keys`, `busy`, `canScan`, `onScan`, `onStartEnrolment`, `onRestore(text) => Promise<boolean>`) and `EnrolmentCodePanel` (`enrolment`, `busy`, `onMatchSeen`, `onCancel`), each with `testID`.

Both fixtures include rotating keys and a pending enrolment without a code. `case=load-failed` answers the storage read with failure instead of no accounts; `case=account-keys-panel-setup` isolates the setup control. Setup changes the fixture's draft and renders the recovery kit using a nonfunctional test value. The native assertions check the exact account argument and require a React layout entry for every rendered state. No React test mounts the panel.
