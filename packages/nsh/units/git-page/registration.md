# git-page registration

## packages/nsh/harness/Harness.tsx

```tsx
import { GitPageFixture } from "./fixtures/git-page";
```

```tsx
  ["git-page", GitPageFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { GitPageFixture } from "./git-page";
```

```ts
  ["git-page", GitPageFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/git-identities/GitPage.tsx": {
      "module": "src/ui/git-page.tsx",
      "exports": {
        "GitPage": "GitPage"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "briefcase",
  "code",
  "graduation-cap",
  "heart",
  "home",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_briefcase from "./briefcase.svg";
import icon_code from "./code.svg";
import icon_graduation_cap from "./graduation-cap.svg";
import icon_heart from "./heart.svg";
import icon_home from "./home.svg";
```

```ts
  "briefcase": icon_briefcase,
  "code": icon_code,
  "graduation-cap": icon_graduation_cap,
  "heart": icon_heart,
  "home": icon_home,
```

The SVG files are committed.

## packages/nsh/DOCUMENTATION.md

```md
| Git page | `sections/git-identities/GitPage.tsx` | `src/ui/git-page.tsx`: the Git settings page: identities (the system identity first, read-only, then the profiles; icon or provider icon in the profile's color, the default badge, the email or why the profile cannot be used: incomplete, its CLI account not in use, its account gone), a row opens the editor, its more menu and its context menu set or unset the default and delete (after a confirmation dialog, with toasts), the empty state, the New button, then the Git settings | The identities store (`useGitIdentitiesStore`), the source control auth store (connected accounts, listed accounts, `refreshIdentityAccounts` with `useRuntimeAPIs().sourceControl`), the provider registry and `useDeviceInfo` are not shared: lifted props. Enter and Space on a focused row are the button's own press; `oc-truncate` is `truncate` |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `isMobile?: boolean` | `useDeviceInfo().isMobile` of `@/lib/device` |
| `identities?: { profiles, globalIdentity, defaultGitIdentityId }` | `useGitIdentitiesStore` of `@/stores/useGitIdentitiesStore` |
| `loadIdentities?: () => void` | its `loadProfiles`, `loadGlobalIdentity` and `loadDefaultGitIdentityId`, called once on mount |
| `refreshIdentityAccounts?: (accounts) => void` | `useSourceControlAuthStore.refreshIdentityAccounts(useRuntimeAPIs().sourceControl, accounts)`, called when the profiles change |
| `deleteProfile?: (id) => Promise<boolean>` | `useGitIdentitiesStore.deleteProfile` |
| `setDefaultGitIdentityId?: (id \| null) => Promise<boolean>` | `useGitIdentitiesStore.setDefaultGitIdentityId` |
| `connectedAccountIds?: (identity) => string[] \| null` | `useConnectedAccountIds()` of `@/stores/useSourceControlAuthStore` |
| `listedAccounts?: (account) => accounts \| null` | `useSourceControlAuthStore.entries[getSourceControlAuthKey(account)].status.accounts` |
| `descriptorOf?: (provider) => descriptor` | `useSourceControlDescriptorOf()` of `@/lib/source-control/providers/registry`; absent is `unknownProviderDescriptor` |
| `providerDescriptor?: (id) => descriptor \| undefined` | `useSourceControlProviderRegistry.byId.get(id)` |

## Needs from other units

- `settings-page-layout`: `SettingsPageLayout` with React's `title`, `showSaveStatus`, `namedBySidebar`, `class` for `className`, children.
- `settings-section`: `SettingsSection` with React's `title`, `headerAction`, `settingsItem`, children (a function child here).
- `git-settings`: `GitSettings` without props.
- `git-identity-editor-dialog`: `GitIdentityEditorDialog` with React's `open`, `onOpenChange`, `profileId`.
- `provider-icon`: `ProviderIcon` with React's `descriptor` and `class`.

## Fixture notes

React reads one identities store, so every state shows the same identities: the system identity, a default profile, an account profile whose account is not connected, and an SSH profile without a key (incomplete). The React fixture stubs the store's loaders and writers; NSH gets the same data as props.
