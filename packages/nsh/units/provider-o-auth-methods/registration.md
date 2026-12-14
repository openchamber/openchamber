# provider-o-auth-methods registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ProviderOAuthMethodsFixture } from "./fixtures/provider-o-auth-methods";
```

```tsx
  ["provider-o-auth-methods", ProviderOAuthMethodsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProviderOAuthMethodsFixture } from "./provider-o-auth-methods";
```

```ts
  ["provider-o-auth-methods", ProviderOAuthMethodsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sections/providers/ProviderOAuthMethods.tsx": {
      "module": "src/ui/provider-o-auth-methods.tsx",
      "exports": {
        "ProviderOAuthMethods": "ProviderOAuthMethods"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Provider OAuth methods | `sections/providers/ProviderOAuthMethods.tsx` | `src/ui/provider-o-auth-methods.tsx`: one block per sign-in method with its label and Connect, questions asked before the sign-in (a required one blocks Continue), starting and external progress, the browser sign-in (instructions, device code, link with Open and Copy, polling with back-off on an ambiguous transport failure, the pasted redirect address), the code sign-in, a failure with Try again and Cancel; an attempt left open is cancelled on unmount; `autoStart` with one method begins at once | The integration client, the `provider-oauth.ts` helpers, the remote-machine check, the machine callback and the transport-failure check are lifted props (see the unit's `registration.md`); links open with NSH's `openUrl` and copy with its `Clipboard`; `console.error` of a failed copy or flow; `dir="auto"` on error text; `readOnly` inputs are `disabled` NSH inputs; `min-h-[1lh]` is the line's 18 pt |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `integrationClient` | `getIntegrationClient(directory)` (`lib/opencode/integration-catalog.ts`, not admitted: its graph imports Capacitor and Base UI); only `integration.oauth.{connect,status,complete,cancel}` and `integration.connect.external`; absent, a sign-in fails with React's start or complete failure text |
| `oauth` | the `provider-oauth.ts` helpers React imports (`collectFieldAnswer`, `defaultFieldValues`, `describeOAuthError`, `extractUserCode`, `fieldLabel`, `loopbackCallbackMode`, `firstUnansweredField`, `isAnswerableField`, `shouldOpenAuthorizationUrl`, `startMachineSignIn`); the module is not admitted because `startMachineSignIn` reaches `lib/desktop.ts`; absent, no questions are asked, no device code is shown and errors show their own message or the fallback text |
| `isRemoteDirectory` | `nodeIdOfLocation(directory)` (`lib/locations/location.ts`) being set; absent, false |
| `submitMachineCallback` | the `runtimeFetch` POST to `/api/integration/<id>/connect/oauth/<attempt>/callback` with `remoteDirectoryHeaders(directory)`; absent, the callback is refused |
| `isAmbiguousTransportFailure` | `isAmbiguousTransportFailure` (`lib/relay/transport-error.ts`) on `normalizeOpencodeError(...)` (shared); absent, false |

## Needs from other units

- `provider-form-fields`: `ProviderFormFields` with React's props (`fields`, `values`, `onChange(key, value)`).
