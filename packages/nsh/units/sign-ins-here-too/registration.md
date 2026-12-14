# Sign-ins here, too

## `packages/nsh/harness/Harness.tsx`

```tsx
import { SignInsHereTooFixture } from "./fixtures/sign-ins-here-too";
  ["sign-ins-here-too", SignInsHereTooFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { SignInsHereTooFixture } from "./sign-ins-here-too";
  ["sign-ins-here-too", SignInsHereTooFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/account/storage/SignInsHereToo.tsx": {
      "module": "src/ui/sign-ins-here-too.tsx",
      "exports": {
        "SignInsHereToo": "SignInsHereToo"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Sign-ins here, too | `components/sections/account/storage/SignInsHereToo.tsx` | `src/ui/sign-ins-here-too.tsx` | Account suggestions and authorization operations are supplied by the host. The card starts no network request on its own. |
```

## Lifted props

- `logins` and `refresh`: `useSignInSuggestions`; no rows until the host supplies suggestions.
- `providerDescriptor`, `providerRegistryStatus`, `sourceControlIdentities`, and `refreshSourceControl`: provider registry and source control auth store; the missing descriptor defaults to the unread state. The optional `sourceControl` override is for a host without that capability.
- `watchSourceControlAccountAdded`: `useSourceControlAccountAdded`; the host observes the mounted identity and returns a cleanup function.
- `trackerName`, `startTrackerSignIn`, and `focusDesktopWindow`: tracker descriptor, tracker sign-in hook, and desktop window capability; without a usable tracker operation the dialog displays the existing Settings fallback.
- `prepareOpenCodeSignIn` and `notifyCredentialChanged`: integration catalog and auth helpers. The host returns the integration ID and methods it offers, already restricted to the requested method when it still exists. A missing or rejected offer displays the Settings fallback.
- `onOpenSettings`: UI store navigation. The host receives the original action after the dialog closes so it can select the corresponding Settings page and anchor.

## Needs from other units

- `git-hub-com-account-section`, `provider-instance-accounts`, `provider-o-auth-methods`, `claude-code-sign-in`, `settings-section`: the native unit renders the corresponding component using the React contract.
- React's dialog gives its children a CSS container-query scope. Native currently constrains the panel to the same dialog width; child responsiveness belongs to the sign-in units.
- The fixtures cover the OAuth catalog preparation and unavailable result. The successful provider method handoff is implemented, but its full dialog fixture requires the provider OAuth unit and its test adapter.
