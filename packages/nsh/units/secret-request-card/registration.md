# Secret request cards

## `packages/nsh/harness/Harness.tsx`

```tsx
import { SecretRequestCardFixture } from "./fixtures/secret-request-card";
  ["secret-request-card", SecretRequestCardFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { SecretRequestCardFixture } from "./secret-request-card";
  ["secret-request-card", SecretRequestCardFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/parts/SecretRequestCard.tsx": {
      "module": "src/ui/secret-request-card.tsx",
      "exports": {
        "SecretRequestCard": "SecretRequestCard",
        "SecretRunCard": "SecretRunCard",
        "SecretForgetCard": "SecretForgetCard"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "lock",
  "shield-check",
```

## `packages/nsh/src/ui/icons/index.ts`

```tsx
import icon_lock from "./lock.svg";
import icon_shield_check from "./shield-check.svg";
  "lock": icon_lock,
  "shield-check": icon_shield_check,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Secret request cards | `components/chat/message/parts/SecretRequestCard.tsx` | `src/ui/secret-request-card.tsx` | The host supplies session-scoped waiting state, connection availability and the existing secret operations. The native input handles masking and disables autofill. |
```

## Lifted props

- `callWaiting`, `directory`, `remote` and `offline`: authoritative waiting status, routed session directory, node location and connection recovery. Missing values mean no known waiting run, local and online.
- `onPageWaiting`: native counterpart of `dispatchPageWaiting`; supplies the mounted card ref and part ID to the timeline owner.
- `answerSecretRequest`, `readSecretRunFields`, `forgetSavedSecret`: existing host operations, with their existing session/call/directory scope and server policy. No credential transport or server policy is added by the unit. Without an answer adapter, submit and decline are disabled; without a field adapter the run has no loaded fields.

## Integration notes

- The styled native input has no mask prop, so the card composes the native masked input and the shared field surface. Native autocomplete is off; browser password manager attributes do not apply. The eye toggle retains the value and exposes its pressed state and changed label.
- Select uses its native options API. Command detail uses a native scroll surface. Settled cards use the mapped `ToolPart` unit.
- Errors show the translated action failure without passing the host's raw error text into toast state. The fixture probes only whether the test value matched; it never records a supplied value.
- The real React fixture sets the session, blocking and connection stores and serves the same synthetic field payload through the current routes. Both fixtures select a named state through `host.params.state` / `?state=<id>`.
- `SecretRequestCard.reveal.test.tsx` maps to the toggle value, pressed state, changed accessible label, valid submit and exact input handoff assertions. The native tests also assert saved-field arguments, destination scope, and unavailable controls.
