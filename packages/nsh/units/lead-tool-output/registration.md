# lead-tool-output registration

### packages/nsh/harness/Harness.tsx

```tsx
import { LeadToolOutputFixture } from "./fixtures/lead-tool-output";
  ["lead-tool-output", LeadToolOutputFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { LeadToolOutputFixture } from "./lead-tool-output";
  ["lead-tool-output", LeadToolOutputFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/parts/LeadToolOutput.tsx": {
      "module": "src/ui/lead-tool-output.tsx",
      "exports": {
        "LeadToolOutput": "LeadToolOutput"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Lead tool output | `chat/message/parts/LeadToolOutput.tsx` | `src/ui/lead-tool-output.tsx`: the `lead.brief` result (empty, the saved brief or its edits, strand changes and closes, the size, Open brief when panels are available) and the `lead.digest` result (needs you with options and the recommended one, suggestions, news, now, answered and removed, the dropped warning), with the raw toggle in the actions | The `line-clamp-*` limits (NSH text has no line count; the texts show in full); `usePanelsAvailable` (`toolResultContext.ts`) is the lifted `panelsAvailable`; `RawToggleContext` comes from the tool result parts unit |
```

## Lifted props

- `panelsAvailable?: boolean` stands for `usePanelsAvailable(isMobile)` (`components/chat/message/parts/toolResultContext.ts`: not on the phone and not in VS Code). Absent: `!isMobile`.

## Needs from other units

- `tool-result-parts`: `Actions`, `Section`, `Warning` with React's props, and `RawToggleContext` (an NSH `context<JSX.Element | null>`; React keeps it in `toolResultContext.ts`, which has no unit) that its `Actions` reads.
