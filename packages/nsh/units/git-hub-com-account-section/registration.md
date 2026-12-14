# git-hub-com-account-section registration

## packages/nsh/harness/Harness.tsx

```tsx
import { GitHubComAccountSectionFixture } from "./fixtures/git-hub-com-account-section";
  ["git-hub-com-account-section", GitHubComAccountSectionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { GitHubComAccountSectionFixture } from "./git-hub-com-account-section";
  ["git-hub-com-account-section", GitHubComAccountSectionFixture],
```

## packages/nsh/ui-units.json

The codemod also re-added entries of other landed units that the base's file lacks; only this unit's entry is listed here.

```json
    "components/sections/openchamber/GitHubComAccountSection.tsx": {
      "module": "src/ui/git-hub-com-account-section.tsx",
      "exports": {
        "GitHubComAccountSection": "GitHubComAccountSection"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| GitHubComAccountSection | `components/sections/openchamber/GitHubComAccountSection.tsx` → `src/ui/git-hub-com-account-section.tsx` | The source-control API is `getRegisteredRuntimeAPIs()` (shared) and the runtime key `@/lib/runtime-switch` (NSH's port); the device-flow polling is an effect on the flow, interval and attempt signals with a timer, as React's. External links open with NSH's `openUrl` unless `openExternalUrl` is given. `console.error`/`console.warn` on failures are dropped; the toasts stay. The gh CLI row's `border-[var(--surface-subtle)]` is `border-surface-subtle`. |
```

## Lifted props

- `authEntry?: GitHubAuthEntry`: `stores/useSourceControlAuthStore`'s entry for `GITHUB_SOURCE_CONTROL_IDENTITY` (`status`, `isLoading`, `hasChecked`). Absent: no status, so "Not connected" and Connect.
- `refreshStatus?`, `refreshInstances?`, `setStatus?`: the same store's actions.
- `openExternalUrl?: (url) => Promise<void>`: `lib/url` `openExternalUrl`. Absent: NSH's `openUrl`.

## Needs from other units

- `settings-section`: `SettingsFieldRow` (`label`, `description`, `className`, plus `testID`).
- `source-control-account-list`: `SourceControlAccountList` with React's props (`accounts`, `avatarAlt`, `currentLabel`, `sourceLabel`, `statusLabel`, `renderActions`).
- `device-flow-code`: `DeviceFlowCode` (`code`, `description`, `openLabel`, `onOpen`, `onCancel`, `disabled`).

## React fixture

The auth entry is a global store value in React, so every state shows one: connected with an OAuth account in use and a CLI account that needs re-authentication. The checking and not-connected cases of React's test are not in the fixture.
