# Account storage section

## packages/nsh/harness/Harness.tsx

```tsx
import { AccountStorageSectionFixture } from "./fixtures/account-storage-section";
  ["account-storage-section", AccountStorageSectionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { AccountStorageSectionFixture } from "./account-storage-section";
  ["account-storage-section", AccountStorageSectionFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/account/storage/AccountStorageSection.tsx": {
      "module": "src/ui/account-storage-section.tsx",
      "exports": {
        "AccountStorageSection": "AccountStorageSection"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| `components/sections/account/storage/AccountStorageSection.tsx` | `src/ui/account-storage-section.tsx` | Host supplies account storage, enrolment, pending links, and sign-out. The React fixture uses fake server responses; the phone backend is outside the fixture. |
```

## Lifted props

- `storage` is the result of `hooks/useAccountStorage.ts`. It includes the backend, which stays in `lib/account/storage.ts` until the host can provide it.
- `storageDraft` is the result of `useAccountStorageDraft` from `hooks/useAccountStorage.ts`. With no host draft the unit keeps the kit it receives from a setup or rotation action locally.
- `enrolmentFlows` is the result of `hooks/useEnrolmentFlows.ts`; the host supplies scan support, enrolment requests, link handling and operation feedback.
- `pendingLink` is the result of `hooks/usePendingAccountLink.ts`.
- `failureMessage` is the localized error text from `failureText` in `hooks/useEnrolmentFlows.ts`.
- `onSignOut` delegates to `accountActions.signOut` in `stores/useOpenChamberAccountStore.ts`.

## Needs from other units

- `settings-section` supplies `SettingsSection` with `title`, `info`, `settingsItem`, and children.
- `account-export-section`, `join-storage`, `link-prompt`, `plan-conflict-dialog`, `ready-storage`, and `recovery-kit-panel` supply the same exported component names and props as the React modules.
