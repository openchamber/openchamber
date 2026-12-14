# tool-scrollable-text-output registration

### packages/nsh/harness/Harness.tsx

```ts
import { ToolScrollableTextOutputFixture } from "./fixtures/tool-scrollable-text-output";
  ["tool-scrollable-text-output", ToolScrollableTextOutputFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ToolScrollableTextOutputFixture } from "./tool-scrollable-text-output";
  ["tool-scrollable-text-output", ToolScrollableTextOutputFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/parts/toolRow/ToolScrollableTextOutput.tsx": {
      "module": "src/ui/tool-scrollable-text-output.tsx",
      "exports": {
        "ToolScrollableTextOutput": "ToolScrollableTextOutput"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| tool-scrollable-text-output | `components/chat/message/parts/toolRow/ToolScrollableTextOutput.tsx` | `src/ui/tool-scrollable-text-output.tsx` | Selects streaming shell output first, then declared Markdown, usable table or card, forced text or code, JSON, shell command output, or highlighted text. It passes prepared text and language to the selected view. |
```

## Lifted props

- `renderedOutput`, `outputLanguage`: the results of `getToolOutputText` and `getToolOutputLanguage` from `toolOutputText.ts`. The caller supplies the capped and formatted text and the detected language before rendering. Without these values the component displays the provided output as Bash for shell tools and plain text otherwise.
- `opener`: the configured item opener from `GuestToolCard`. Without it the guest card has no host panel action.
- `onShowPopup` forwards the original Markdown popup callback and payload.

## Needs from other units

- `markdown-renderer`: `SimpleMarkdownRenderer` with `content`, `singleTilde`, `variant`, and `onShowPopup`.
- `tool-renderers`: `tryParseJsonOutput` with React's result type.
- `highlighted-code`: `HighlightedCode` with `code`, `language`, and `wrap`; the output is unpadded and has a transparent background.
- `guest-tool-card`, `guest-tool-table`, `json-tool-output`, `streaming-plain-text-output`, `command-output`: the matched renderers keep their own keyboard focus, accessible labels, and actions. The JSON view buttons accept focus and activate with Enter or Space; the format tooltip appears on hover. The router itself has no focusable controls.
