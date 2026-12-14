# Account page registration

## packages/nsh/harness/Harness.tsx

```tsx
import { AccountPageFixture, accountPageFixtures } from "./fixtures/account-page";
  ["account-page", AccountPageFixture],
  ...accountPageFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { AccountPageFixture, accountPageFixtures } from "./account-page";
  ["account-page", AccountPageFixture],
  ...accountPageFixtures,
```

## packages/nsh/ui-units.json

```json
    "components/sections/account/AccountPage.tsx": {
      "module": "src/ui/account-page.tsx",
      "exports": {
        "AccountPage": "AccountPage"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "user-3",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_user_3 from "./user-3.svg";
  "user-3": icon_user_3,
```

## packages/nsh/DOCUMENTATION.md

```md
| Account page | `sections/account/AccountPage.tsx` | `src/ui/account-page.tsx`: account availability and rows, browser sign-in flow, sign-out confirmation, storage approvals and settings navigation | Account status, avatar and device flows are supplied by the owning account provider. |
```

## Lifted props

- `status`, `loadFailed` and `actions` bridge the account store and its refresh, sign-in, cancellation and sign-out operations. Without the status or failure flag the initial account page is empty.
- `avatarSource` supplies the resolved image from `useAccountAvatar`, including any runtime asset handling. The default shows the user icon.
- `phone` supplies the runtime's phone capability. NSH defaults to its mobile OS flag. `phoneNotifications` supplies the phone's notification controls when signed in; that component has no registered unit.
- `storage` supplies `useAccountStorage` to `account-storage-section`; this page leaves the storage membership and pending approvals there.
- `devicesUrl` supplies the canonical website URL, defaulting to `/account/#devices`. `openExternal` handles external links; the default restricts these to HTTP and HTTPS.

## Dependencies and controls

- `account-storage-section` owns invitations, approvals and their controls. The Account test checks that they remain visible and that the machine link takes the user to Machines. The page does not perform machine reads.
- `device-flow-code` exposes the browser and Cancel actions at `<flow-id>-open` and `<flow-id>-cancel`. Cancel stays disabled while cancellation runs.
- Manage account, Manage devices, Sign in, Add account, Delete account, Sign out and the Machines link are named buttons; press, Enter and Space activate them. The current sign-in or sign-out operation disables the account mutations. Sign out prompts for the selected email and only the confirmation action sends the account ID. The dialog restores focus on dismissal.
- `jev-access-note` supplies `SettingsInlineLink`; the machines link forwards its test ID and press callback. `settings-page-layout` and `settings-section` supply the settings surfaces.
- The native avatar load has no browser referrer policy because avatar bytes or their resolved source come from the account provider.
