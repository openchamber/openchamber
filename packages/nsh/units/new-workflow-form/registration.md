# new-workflow-form registration

### packages/nsh/harness/Harness.tsx

```tsx
import { NewWorkflowFormFixture } from "./fixtures/new-workflow-form";
```

```tsx
  ["new-workflow-form", NewWorkflowFormFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { NewWorkflowFormFixture } from "./new-workflow-form";
```

```ts
  ["new-workflow-form", NewWorkflowFormFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/workflows/NewWorkflowForm.tsx": {
      "module": "src/ui/new-workflow-form.tsx",
      "exports": {
        "NewWorkflowForm": "NewWorkflowForm"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "sparkling",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_sparkling from "./sparkling.svg";
```

```ts
  "sparkling": icon_sparkling,
```

### packages/nsh/DOCUMENTATION.md

```md
| New workflow form | `chat/workflows/NewWorkflowForm.tsx` | `src/ui/new-workflow-form.tsx`: the header title in the context panel toolbar, the task (or change) field, the start radio group (manual, schedule, event) with the `when` field and the time zone note, the writer's agent and model, the note tile, cancel and create (disabled without a task and a model, or while a submission runs); Return in the `when` field creates, as the form's submit did; an edit always starts manual | No `<form>`: create and Return call the same function. The time zone is NSH's `localeSettings().timeZone` (React reads `Intl`'s resolved one). The task field takes the landed `Textarea`'s height: it has no `rows` or `autoFocus` yet (see registration.md) |
```

## Lifted props

- `draft?: NewWorkflowDraft`: `useWorkflowDraft(form)` (`lib/workflows/panel.ts`, not a shared module). Absent, the empty draft.
- `patchDraft?: (change) => void`: `useWorkflowPanelStore.getState().patchDraft(form, change)`.
- `beginDraftSubmission?: () => number` and `ownsDraftSubmission?: (submission) => boolean`: `lib/workflows/panel.ts`'s. Absent, the form numbers its own submissions into the draft through `patchDraft` and owns the one the draft holds.
- `startNewWorkflowSession?: (request, sender, labels, title) => Promise<string>`: `startNewWorkflowSession` with `newWorkflowVisibleText(request, labels)` from `lib/workflows/newWorkflow.ts` (not a shared module); the caller composes the visible text from the `{ title, when }` labels the form translates. Absent, create does nothing.
- `lead` is optional (React's `React.ReactNode`).

## Needs from other units

- `context-panel-header-slot` (`./context-panel-header-slot`): `ContextPanelHeaderToolbar` with `children`, drawing them in place without a slot, as React does.
- `commands-agent-selector` (`./commands-agent-selector`): `AgentSelector` with `agentName`, `onChange(name)`, `filter(agent)`, `directory`.
- `model-selector` (`./model-selector`): `ModelSelector` with `providerId`, `modelId`, `onChange(providerId, modelId)`, `directory`.
- `textarea` (landed): React's `rows` (5 here) and `autoFocus` are not props of the landed `Textarea`; the task field should focus when the form opens and be five rows tall at rest.

## Fixture notes

Both fixtures set the composer's model, effort (`high`) and agent (`build`) in the config store, so the sender's effort follows only the composer's own model. `no-model` holds a draft with an empty model (create disabled); `picked-model` holds a draft with its own model and agent. The NSH fixture probes the request, the sender and the labels `startNewWorkflowSession` gets; `failStart=true` makes it reject, for the failed-start test (React's toast is its own).
