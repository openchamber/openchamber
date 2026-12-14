## `packages/nsh/harness/Harness.tsx`

```tsx
import { StreamingPlainTextOutputFixture } from "./fixtures/streaming-plain-text-output";
  ["streaming-plain-text-output", StreamingPlainTextOutputFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { StreamingPlainTextOutputFixture } from "./streaming-plain-text-output";
  ["streaming-plain-text-output", StreamingPlainTextOutputFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/parts/toolRow/StreamingPlainTextOutput.tsx": {
      "module": "src/ui/streaming-plain-text-output.tsx",
      "exports": {
        "StreamingPlainTextOutput": "StreamingPlainTextOutput"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Streaming plain text output | `packages/ui/src/components/chat/message/parts/toolRow/StreamingPlainTextOutput.tsx` | `src/ui/streaming-plain-text-output.tsx`: one selectable text with reactive output snapshots | React's DOM text-node append optimization has no native equivalent; NSH updates the text from the current `output`. |
```

## Lifted props

None. `toolRowStyles.ts` supplies the web styling; native styles use its computed values. `toolOutput.ts` supplies an append check for DOM text mutation. The complete display value is already in `output`.

## Behavior coverage

The unit has no controls, keyboard handlers or app-provided labels. Its text comes from the tool. Text selection uses NSH's native selection; the interaction step format has no text-selection gesture.

The append, rewrite and shortening cases from `ToolPart.test.ts` check the displayed snapshots on a mounted native unit. The same test also repeats a snapshot, clears it and starts the stream again.
