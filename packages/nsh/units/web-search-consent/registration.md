# web-search-consent registration

### packages/nsh/harness/Harness.tsx

```tsx
import { WebSearchConsentFixture } from "./fixtures/web-search-consent";
```

```tsx
  ["web-search-consent", WebSearchConsentFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { WebSearchConsentFixture } from "./web-search-consent";
```

```ts
  ["web-search-consent", WebSearchConsentFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/WebSearchConsent.tsx": {
      "module": "src/ui/web-search-consent.tsx",
      "exports": {
        "WebSearchConsentDock": "WebSearchConsentDock",
        "WebSearchConsentCard": "WebSearchConsentCard"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Web search consent | `chat/WebSearchConsent.tsx` | `src/ui/web-search-consent.tsx`: `WebSearchConsentDock` (the composer's floating panel with the from-a-subagent badge) and `WebSearchConsentCard` (the transcript card in the chat column): the choice step (Allow, Choose, Disable) or the provider step (each provider), Not now, the pending spinner, the outage note; an answer replies with the form's field and Not now cancels the form, one request at a time, a failure toasts | The form actions, the outage flag and the failure wording come from modules that are not shared (`sync/session-actions`, `components/connection/connectionRecovery`, `sync/form-request-error`): props (registration.md) |
```

## Lifted props

- `replyToForm?: (sessionID, formID, answer) => Promise<void>` and `cancelForm?: (sessionID, formID) => Promise<void>`: `sessionActions.replyToForm` / `cancelForm` (`sync/session-actions.ts`).
- `offline?: boolean`: `useChatActionUnavailable()` / `isChatActionUnavailable()` (`components/connection/connectionRecovery.ts`).
- `failureText?: (error, kind) => { title, description? } | null`: what `isFormRequestNotFoundError`, `agentUnavailableFrom` and `connectionLostMessage` (`sync/form-request-error.ts`) decide; `null` swallows the failure (the form is gone). Absent, React's generic submit or cancel failure with "try again".
- `isFromSubagent?: boolean` (dock): `useIsRequestFromSubagent(form.sessionID)` (`components/chat/requestSource.ts`).

## Needs from other units

- `composer-floating-panel` (`./composer-floating-panel`): `ComposerFloatingPanel` with `role`, `ariaLabel`, `header`, children and `testID`.
