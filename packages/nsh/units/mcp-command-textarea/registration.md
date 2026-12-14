# `packages/nsh/harness/Harness.tsx`

```tsx
import { CommandTextareaFixture } from "./fixtures/mcp-command-textarea";
  ["mcp-command-textarea", CommandTextareaFixture],
```

# `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { CommandTextareaFixture } from "./mcp-command-textarea";
  ["mcp-command-textarea", CommandTextareaFixture],
```

# `packages/nsh/ui-units.json`

```json
    "components/sections/mcp/McpCommandTextarea.tsx": {
      "module": "src/ui/mcp-command-textarea.tsx",
      "exports": {
        "CommandTextarea": "CommandTextarea"
      }
    },
```

# `packages/nsh/DOCUMENTATION.md`

```md
| MCP command textarea | `sections/mcp/McpCommandTextarea.tsx` | `src/ui/mcp-command-textarea.tsx`: edit one argument per line, detect a lone HTTP(S) URL, trim line ends on blur, and expand the numbered preview | Browser password-manager attributes have no native counterpart. The shared native `Textarea` inserts a paste as plain text and does not expose paste interception, selection, or spellcheck control. |
```

## Lifted props

None. `previewOpen` and `onPreviewOpenChange` allow the disclosure to be controlled and do not stand in for a store or hook.

## Needs from other units

- `Textarea` needs paste interception and the selected range. React only splits a single-line command with whitespace when the paste replaces the entire field; the same text typed or pasted into part of the field stays intact. `components/sections/mcp/parseShellCommand.ts` is already admitted for reuse.
- `Textarea` does not expose `spellCheck`. Native correction is disabled by the shared field, but spellcheck marks follow platform behavior.
