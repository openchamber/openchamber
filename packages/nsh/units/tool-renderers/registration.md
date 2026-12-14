# tool-renderers registration

Written by hand: the codemod marks `toolRenderers.tsx` "cannot" (render helpers and pure functions, no component).

### packages/nsh/harness/Harness.tsx

```tsx
import { ToolRenderersFixture } from "./fixtures/tool-renderers";
```

```tsx
  ["tool-renderers", ToolRenderersFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ToolRenderersFixture } from "./tool-renderers";
```

```ts
  ["tool-renderers", ToolRenderersFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/toolRenderers.tsx": {
      "module": "src/ui/tool-renderers.tsx",
      "exports": {
        "coerceToText": "coerceToText",
        "TOOL_OUTPUT_MAX_CHARS": "TOOL_OUTPUT_MAX_CHARS",
        "capToolOutputText": "capToolOutputText",
        "tryParseJsonOutput": "tryParseJsonOutput",
        "unwrapTextBlocks": "unwrapTextBlocks",
        "formatEditOutput": "formatEditOutput",
        "parseReadToolOutput": "parseReadToolOutput",
        "renderGrepOutput": "renderGrepOutput",
        "renderGlobOutput": "renderGlobOutput",
        "renderWebSearchOutput": "renderWebSearchOutput",
        "parseDiffToUnified": "parseDiffToUnified",
        "detectLanguageFromOutput": "detectLanguageFromOutput",
        "formatInputForDisplay": "formatInputForDisplay"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Tool renderers | `chat/message/toolRenderers.tsx` | `src/ui/tool-renderers.tsx`: every export with React's names; grep (grouped by file, line numbers, a dot per match), glob (grouped by sorted folder, two columns, one on a phone), web search (results through `web-search-results`, else markdown through `markdown-renderer`), each on a tile or `unstyled`; the text helpers (`capToolOutputText`, `unwrapTextBlocks`, `formatEditOutput`, `parseReadToolOutput`, `parseDiffToUnified`, ...) with runtime checks through zod instead of `typeof`; `toolRenderers.test.ts` ported | Inputs and metadata are `JsonValue` records, not `unknown` (the lint asks for typed input); `capToolOutputText` of a non-string returns it as React does but the type no longer admits one; the grep/glob `try/catch` (nothing inside throws); the glob grid is rows of two equal cells |
```

## Lifted props

- `renderWebSearchOutput(output, { parsed })`: `parsed?: WebSearchOutput | null` stands for `lib/opencode/websearch.ts` `parseWebSearchOutput(output)`; absent, `null`, so the output draws as markdown, as React does when the parser returns `null`.

## Needs from other units

- markdown-renderer: `SimpleMarkdownRenderer` with React's props `content`, `singleTilde`, `variant` ("tool").
- web-search-results: `WebSearchResults` with `output` (`WebSearchOutput`) and `providerId`.
