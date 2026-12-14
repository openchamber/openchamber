# account-sign-in registration

## packages/nsh/harness/Harness.tsx

```tsx
import { AccountSignInFixture } from "./fixtures/account-sign-in";
```

```tsx
  ["account-sign-in", AccountSignInFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { AccountSignInFixture } from "./account-sign-in";
```

```ts
  ["account-sign-in", AccountSignInFixture],
```

## packages/nsh/ui-units.json

```json
    "components/auth/AccountSignIn.tsx": {
      "module": "src/ui/account-sign-in.tsx",
      "exports": {
        "AccountSignIn": "AccountSignIn"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "user",
```

## packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`; `user.svg` is committed.

```ts
import icon_user from "./user.svg";
```

```ts
  "user": icon_user,
```

## packages/nsh/DOCUMENTATION.md

```md
| AccountSignIn | `components/auth/AccountSignIn.tsx` | `src/ui/account-sign-in.tsx`: the sign-in screen's account option: nothing unless the server offers it outside the desktop shell and a remote runtime; the browser step while it runs; otherwise the "Sign in with your account" button (or the secure-origin note without browser keys) and an alert for a browser problem, a removed browser or a returned login error (known reasons, else the generic failure) | The account login status, the browser step, the returned login error and starting the sign-in (all URL, `window.location` and browser-key work) are lifted props (see registration.md); `getRuntimeApiBaseUrl` is NSH's `@/lib/runtime-switch`. The fixture's login error is a page parameter (`host.params.error` / `?account_login_error=`), since React reads it from the page URL |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `status?: { available, browserRemoved }` (default not available: nothing shown) | `parseAccountLoginStatus(reported)` (`components/auth/accountSignInText`) |
| `isDesktopShell?: boolean` (default `false`) | `isDesktopShell()` (`lib/desktop`) |
| `loginError?: string \| null` | `useAccountLoginError()` (`hooks/useAccountLoginError`, the `account_login_error` URL parameter) |
| `browserStep?: AccountBrowserStep` | `useAccountBrowserStep(status.browserRemoved, offered)` (`hooks/useAccountBrowserStep`) |
| `browserStepTerminal?: boolean` | `isTerminalProblem(step.view)` (`lib/account/browserLogin`) |
| `problemMessage?: string \| null` | `t(problemKey(step.view.reason, tunnel))` (`components/auth/accountSignInText`) |
| `browserKeysSupported?: boolean` (default `true`) | `browserKeysSupported()` (`lib/account/browserKeys`, WebCrypto) |
| `onStartSignIn?: () => void` | `startAccountSignIn` (`accountSignInUrl` of `lib/account/browserLogin`, then `window.location.assign`) |

## Needs from other units

- `account-browser-step` (not written yet): `AccountBrowserStep` with `step` and `tunnel`.
