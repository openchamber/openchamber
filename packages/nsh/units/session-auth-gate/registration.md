# session-auth-gate registration

## packages/nsh/harness/Harness.tsx

```tsx
import { AuthShellFixture } from "./fixtures/session-auth-gate";
  ["session-auth-gate", AuthShellFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { AuthShellFixture } from "./session-auth-gate";
  ["session-auth-gate", AuthShellFixture],
```

## packages/nsh/ui-units.json

```json
    "components/auth/SessionAuthGate.tsx": {
      "module": "src/ui/session-auth-gate.tsx",
      "exports": {
        "AuthShell": "AuthShell",
        "SessionAuthGate": "SessionAuthGate"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "lock",
  "lock-unlock",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_lock from "./lock.svg";
import icon_lock_unlock from "./lock-unlock.svg";
  "lock": icon_lock,
  "lock-unlock": icon_lock_unlock,
```

## packages/nsh/DOCUMENTATION.md

```md
| SessionAuthGate and AuthShell | `components/auth/SessionAuthGate.tsx` → `src/ui/session-auth-gate.tsx` | The native host supplies authenticated requests, trusted-local detection, settings sync, home resolution, and passkey ceremonies. Without a host the gate stays closed. `AuthShell` leaves window dragging to the native titlebar. The browser's radial overlay and startup-specific background are not carried over. |
```

## Lifted props

`auth` is the NSH host contract. `checkStatus` stands for `sessionAuthRequests.fetchSessionStatus`; `submitPassword` stands for the same module's password and client-token issuance plus `desktopClientToken`'s adoption. The host must report success only after establishing a session for the requesting runtime. `localWindowTrusted`, `showHostSwitcher` and `skipAuth` supply the checks from `lib/desktop` and `lib/runtime-auth`. Without a host, the gate shows a connection error. The gate's asynchronous results are tied to the captured runtime instance and invalidated on endpoint switches.

`homeReady` and `resolveHome` stand for `useDirectoryStore` and `ensureHomeDirectoryResolved`. `syncPreferences` stands for appearance initialization, desktop settings sync and bootstrap-only directory preference adoption. `sessionState` and `markAuthenticated` stand for `runtime-auth-expiry`; the host owns focus watching and renewed desktop token adoption. `supportsPasskeys`, `passkeyStatus`, `authenticatePasskey`, and `registerPasskey` take the place of browser capability detection and `lib/passkeys`. An omitted ceremony cannot be offered. Aborting the signal must cancel the corresponding host operation or fence off its result.

## Needs from other units

`desktop-host-switcher-inline` and `account-sign-in` supply the controls shared with the React gate. The native input uses a masked field and Enter submission directly because the ported general-purpose input does not expose password masking. It announces errors via its accessibility description, and selects the password when focus is restored after a rejected attempt. The trust-device checkbox toggles with Space. Buttons use the native press behavior for Enter and Space and retain their translated accessible names, including the unlock button while submission is disabled.

## Fixture limitations

The React fixture supplies responses at `/auth/session` and `/auth/passkey/status`. Its states share one browser runtime, so it cannot isolate per-host trust, passkey support, home readiness, or expiry. The React home fixture holds the status response pending to show the same blank page; it does not exercise the home resolution path. Native behavior cases exercise home resolution, expiry and changing hosts, but the final network failure after the retry budget and the home timeout have not been run.
