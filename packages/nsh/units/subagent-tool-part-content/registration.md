# Subagent tool part content

## packages/nsh/harness/Harness.tsx

```tsx
import { SubagentToolPartContentFixture, subagentToolPartContentVariants } from "./fixtures/subagent-tool-part-content";
  ["subagent-tool-part-content", SubagentToolPartContentFixture],
  ...subagentToolPartContentVariants,
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { SubagentToolPartContentFixture, subagentToolPartContentVariants } from "./subagent-tool-part-content";
  ["subagent-tool-part-content", SubagentToolPartContentFixture],
  ...subagentToolPartContentVariants,
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/toolRow/SubagentToolPartContent.tsx": {
      "module": "src/ui/subagent-tool-part-content.tsx",
      "exports": {
        "SubagentToolPartContent": "SubagentToolPartContent"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Subagent tool row | `components/chat/message/parts/toolRow/SubagentToolPartContent.tsx` | `src/ui/subagent-tool-part-content.tsx`: subagent status, stopped state and stop action on the shared tool row | The owner supplies the resolved child, live background phase and runtime stop action. |
```

## Lifted props

- `currentDirectory` is the result of `useEffectiveDirectory`.
- `childSessionID` is the result of `useSubagentChildSessionId`, including recorded, resumed and inferred child identities. The caller computes it against the parent's scoped session data.
- `backgroundPhase` is the existing `BackgroundSubagentPhase` projection from the parent reports and `useGlobalSessionStatusStore`. A report takes priority over older running status.
- `stoppedByUser` carries the result of `findSubagentCancellation` scoped to the parent records and the resolved child.
- `stopSubagent` is the runtime action of `opencodeClient.stopSubagent`; it is responsible for admitting the note before interrupting the child. The row supplies the parent, directory, child and description and retries only after a failure.

## React tests

`ToolPart.subagent-row.test.tsx` covers duration and child isolation, expanded read-only UI blocks, inferred and resumed child identities, exact stop arguments, foreground cancellation, and the running-background label clearing after a report. The native tests use the shared tool part and assert the corresponding text, controls and stop arguments. Inference and runtime request ordering belong to the caller.
