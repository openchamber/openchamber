# tool-part-error-boundary registration

Taken from the wave 4 candidate (only this unit, not tool-renderers): `911dcf141f` (states, React fixture, frozen React references), `8c040c4890` (the unit, NSH fixture, tests), `2a8aa5ebbf` (child tracking inside the native error boundary) and `3ccc4958a9` (the output wrapper tag after recovery). Added here: the registration lines below. No `interactions.json`: the fixture's states advance on a host event (`tool-part-error-boundary:next`), not on a user's press, and the behavior test plays that sequence.

### packages/nsh/harness/Harness.tsx

```tsx
import { ToolPartErrorBoundaryFixture } from "./fixtures/tool-part-error-boundary";
```

```tsx
  ["tool-part-error-boundary", ToolPartErrorBoundaryFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ToolPartErrorBoundaryFixture } from "./tool-part-error-boundary";
```

```ts
  ["tool-part-error-boundary", ToolPartErrorBoundaryFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/parts/toolRow/ToolPartErrorBoundary.tsx": {
      "module": "src/ui/tool-part-error-boundary.tsx",
      "exports": {
        "ToolPartErrorBoundary": "ToolPartErrorBoundary"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Tool part error boundary | `chat/message/parts/toolRow/ToolPartErrorBoundary.tsx` | `src/ui/tool-part-error-boundary.tsx` on NSH's `ErrorBoundary`: a failed tool part shows the tool's icon and name in the error colour and `error: message` (truncated, full text in a tooltip), in its own row or through `renderFallback`; `onFailureChange` reports each change once; a new `resetKey` retries the children | The development-only console warning. |
```

## Lifted props

- The candidate's fallback took `error: unknown`, which the anti-slop lint rejects; the boundary now reads the message where it receives the error and the fallback takes `message: string | undefined` (same behavior).
