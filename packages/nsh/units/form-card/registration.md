# Form card registration

### packages/nsh/harness/Harness.tsx

```tsx
import { FormCardFixture } from "./fixtures/form-card";
  ["form-card", FormCardFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```tsx
import { FormCardFixture } from "./form-card";
  ["form-card", FormCardFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/FormCard.tsx": {
      "module": "src/ui/form-card.tsx",
      "exports": { "FormCard": "FormCard" }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "code",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_code from "./code.svg";
  "code": icon_code,
```

### packages/nsh/DOCUMENTATION.md

```md
| form-card | `components/chat/FormCard.tsx` | `src/ui/form-card.tsx` | The inline card waits for every displayed field. The side sheet can submit with optional fields unanswered and marks missing required fields. Recovered forms send their answers as Markdown or dismiss locally. The admitted form state and serializers are shared with React. A saved draft keeps the dock's step while the card updates its values. |
```

## Lifted props

- `consent`, `isFromSubagent`, and `offline` carry `readWebSearchConsent`, `useIsRequestFromSubagent`, and `useChatActionUnavailable`. They default to an ordinary, online card without the subagent label.
- `drafts` carries `formDraftScope`, `loadFormDraft`, `saveFormDraft`, and `dropFormDraft`. Without it the card keeps the draft while it is mounted.
- `replyToForm`, `cancelForm`, `sendRecoveredFormAnswer`, and `cancelRecoveredForm` carry the session actions and the local cancellation handler. The ordinary actions receive session and form IDs; the recovered send receives the question and serialized Markdown.
- `failureOf` carries the missing-request, unavailable-agent and connection-loss decisions from `sync/form-request-error`. The default is the localized error for the attempted action.

## Controls and outstanding coverage

- The copy buttons use the card's current Markdown and JSON, with the existing hover tooltip policy. Submit and Cancel are buttons with localized names and disabled states. Field roles, names, and focus belong to `form-field-control`.
- Enter follows the submit rules, while Shift+Enter keeps the newline. On mobile an unmodified Enter keeps the newline. The field control still needs the matching key capture and IME policy to suppress the native newline on submit.
- The real React fixture uses the same forms and draft as NSH. It exercises regular, offline, recovered, deferred, consent, restored, long/narrow, and translated layouts. Responding, server errors and subagent attribution still need paired fixture states. The tests cover the inline and side-sheet answer rules, local recovery dismissal, link acknowledgement, draft restoration, and preservation of the dock step. Separate transcript-only cases in `FormsInChat.test.tsx` remain with that unit.

## Needs from other units

`form-field-control` provides the inputs and needs the keyboard capture described above. `web-search-consent` handles the consent variant. The caller supplies the action and draft adapters.
