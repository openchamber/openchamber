# todo-send-dialog registration

### packages/nsh/harness/Harness.tsx

```ts
import { TodoSendDialogFixture } from "./fixtures/todo-send-dialog";
  ["todo-send-dialog", TodoSendDialogFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { TodoSendDialogFixture } from "./todo-send-dialog";
  ["todo-send-dialog", TodoSendDialogFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/TodoSendDialog.tsx": {
      "module": "src/ui/todo-send-dialog.tsx",
      "exports": {
        "TodoSendDialog": "TodoSendDialog"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| todo-send-dialog | `components/session/TodoSendDialog.tsx` | `src/ui/todo-send-dialog.tsx` | Providers, agents, the directory's default selection and the default variant come from `useConfigStore` through the state binding, as in React; ⌘/Ctrl+Enter sends through `keymap`. The loading skeleton is a `progressbar` (NSH has no `status` role) and blinks with `waitingBlink`; its phone width follows `useUIStore.isMobile` or a phone idiom, where React also reads `useDeviceInfo`. The fixture shows one dialog at a time, chosen by the `state` parameter (NSH `host.params`, React's URL), since a modal covers the others. React has no tests of this component. |
```

## Lifted props

- `vscode`: `isVSCodeRuntime()` (`lib/desktop`): run as goal is hidden in VS Code.
- `loadAgentsStoreAgents`: `useAgentsStore((state) => state.loadAgents)` (`stores/useAgentsStore`, not admitted), called on open.
- `resolveEffortForModelSelection`: `resolveEffortForModelSelection` (`lib/modelEfforts`, not admitted) with React's arguments; absent, no thinking level is picked for a model.

## Fixture notes

Three states give the dialog a project (`config` in the states file): both fixtures write the same providers, the project as `activeDirectoryKey`, and a `resolveDirectoryDefaultSelection` that answers with that state's defaults (or never, for the pending one) into `useConfigStore`, which NSH reads through the state binding as React does. `loadProviders` and `loadAgents` are replaced with no-ops so the fixture's catalog stays. The React tests "defaults of a project the dialog left never land" and "a configured model the catalog has not listed keeps its effort" need the project to change while the dialog is open and a configured variant; the one-dialog-per-page fixture has neither, so they have no NSH assertion.

## Needs from other units

- model-selector: `ModelSelector` (`providerId`, `modelId`, `directory`, `className`, `dropdownPortalToBody`, `onChange(providerID, modelID)`).
- thinking-pill: `ThinkingPill` (`value`, `options`, `disabled`, `onChange`).
- commands-agent-selector: `AgentSelector` (`agentName`, `directory`, `filter`, `dropdownPortalToBody`, `onChange`).
