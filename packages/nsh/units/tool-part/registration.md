# Tool part

## packages/nsh/harness/Harness.tsx

```tsx
import { ToolPartFixture } from "./fixtures/tool-part";
  ["tool-part", ToolPartFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { ToolPartFixture } from "./tool-part";
  ["tool-part", ToolPartFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/ToolPart.tsx": {
      "module": "src/ui/tool-part.tsx",
      "exports": { "default": "default" }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| `components/chat/message/parts/ToolPart.tsx` | `src/ui/tool-part.tsx` | Routes expandable tools. Native signals follow the visible part and catalog. The child units own scrolling, output types, stop, diff, and subagent actions. |
```

## Lifted props

None. The names and visible part use shared tool parsers, guest catalog lookup, tool metadata and the existing Tasks translation.

## Needs from other units

- `tool-part-error-boundary` wraps the selected row and accepts its visible part as the reset key.
- `tool-part-content`, `background-shell-tool-part-content`, `shell-tool-part-content`, and `subagent-tool-part-content` expose their React names and props. The outer interactive row uses the caller's test ID.

## Fixture limits

The fixture provides recorded tool parts and a fake SDK. It does not start or stop a shell or subagent. The child units own the deferred clipboard, scrolling, guest presentation, diff and output tests represented by the suffixed React tests.
