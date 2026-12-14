# Form dock registration

### packages/nsh/harness/Harness.tsx

```tsx
import { FormDockFixture } from "./fixtures/form-dock";
  ["form-dock", FormDockFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```tsx
import { FormDockFixture } from "./form-dock";
  ["form-dock", FormDockFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/FormDock.tsx": {
      "module": "src/ui/form-dock.tsx",
      "exports": { "FormDock": "FormDock" }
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
| form-dock | `components/chat/FormDock.tsx` | `src/ui/form-dock.tsx` | The dock chooses the live form ahead of recovered forms, delegates web search consent and shows a pointer when forms are in chat. The admitted form state and serialization helpers build the answer. Drafts are keyed by runtime, directory, session and request; field signature changes reset the draft. See registration for keyboard and fixture gaps. |
```

## Lifted props

- `mode`, `forms`, `recovered`, and `runtimeKey`: `FormDockModeContext`, `useScopedBlockingForms`, `useRecoveredQuestions`, and `getRuntimeKey` plus its endpoint subscription. The default is a full dock with no forms.
- `drafts`: `formDraftScope`, `loadFormDraft`, `saveFormDraft`, and `dropFormDraft`. A matching saved draft restores the values and step; absent storage starts with initial values and keeps edits until unmount.
- `offline`, `isFromSubagent`, `consentOf`, and `availableMaxHeight`: `useChatActionUnavailable`, `useIsRequestFromSubagent`, `readWebSearchConsent`, and `useMobileAutocompleteMaxHeight`. The defaults are online, no subagent badge, an ordinary form and the ordinary height limit.
- `subscribeReveal` and `revealWaitingPage`: `useRequestReveal` and `revealWaitingPage`. The pointer passes the active session and the waiting block's session/request ID.
- `replyToForm`, `cancelForm`, `sendRecoveredFormAnswer`, and `cancelRecoveredForm`: `session-actions` and `noteLocalFormCancelled`. The recovered answer is serialized as Markdown and a recovered dismissal is local.
- `failureOf`: the missing-request, unavailable-agent and connection-loss classifiers in `sync/form-request-error`. The fallback is the generic localized error for the attempted operation.
- `openLink`: opens the external step's URL. The UI does not substitute for the host navigation handler.

## Controls and outstanding coverage

- The title button toggles expanded state; the in-chat button reveals the current waiting block. Tabs expose a translated name and selected state. Next and Back advance or retreat, and Submit and Dismiss honor the responding and offline states. Icon buttons copy the same Markdown or JSON as React. The external link uses its label and the URL passed by the form.
- To match React's keyboard behavior exactly, the field control needs the matching capture policy for plain Enter, modifier+Enter, Shift+Enter, and IME composition. The dock cannot cancel native typing after a key reaches an NSH `onKeyDown` handler. The scroll-into-view behavior on keyboard resize and focused-text-only reading hold still need NSH integration.
- The fixtures share the ordinary, reading, pointer, queued, hidden, empty, external, consent, restored, offline and recovered branches. A real responding/error state, the subagent header, overlapping docks, and same-ID session/directory transitions still need matching fixtures and assertions. `FormsInChat.test.tsx` also contains standalone transcript/card tests that are not tests of this component.

## Needs from other units

`composer-floating-panel`, `form-field-control`, `form-markdown`, and `web-search-consent` provide the panel, inputs, Markdown and consent controls. The field control and panel need to preserve keyboard focus and expose stable IDs for the integrated interactions.
