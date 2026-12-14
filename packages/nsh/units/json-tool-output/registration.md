# json-tool-output registration

### packages/nsh/harness/Harness.tsx

```tsx
import { JsonToolOutputFixture } from "./fixtures/json-tool-output";
  ["json-tool-output", JsonToolOutputFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { JsonToolOutputFixture } from "./json-tool-output";
  ["json-tool-output", JsonToolOutputFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/parts/toolRow/JsonToolOutput.tsx": {
      "module": "src/ui/json-tool-output.tsx",
      "exports": {
        "JsonToolOutput": "JsonToolOutput"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| JSON tool output | `chat/message/parts/toolRow/JsonToolOutput.tsx` | `src/ui/json-tool-output.tsx`: the summary, tree and raw buttons with the copy button over the output's top end, the mode kept in the UI store for every tool output; summary shows text blocks as plain text or the JSON summary, tree is the JSON tree viewer up to 400 pt, raw is the highlighted JSON | `toolRowStyles.ts` is not admitted: the collapsed code style is classes (mono 12/18, muted); the buttons' `stopPropagation` is not needed (NSH presses do not bubble to the row) |
```

## Lifted props

- None.

## Needs from other units

- `tool-renderers`: export `tryParseJsonOutput` and `unwrapTextBlocks` with React's signatures.
- `highlighted-code` (`HighlightedCode`: `code`, `language`, `wrap`), `json-summary-view` (`JsonSummaryView`: `data`), `copy-tool-output-button` (`CopyToolOutputButton`: `output`).
- Shared modules: admit `components/chat/message/parts/toolRow/types.ts` (`ToolJsonViewMode`); the mode union is written out until then.
