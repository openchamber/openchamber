# Chat error boundary

## packages/nsh/harness/Harness.tsx

```tsx
import { ChatErrorBoundaryFixture } from "./fixtures/chat-error-boundary";

  ["chat-error-boundary", ChatErrorBoundaryFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ChatErrorBoundaryFixture } from "./chat-error-boundary";

  ["chat-error-boundary", ChatErrorBoundaryFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/ChatErrorBoundary.tsx": {
      "module": "src/ui/chat-error-boundary.tsx",
      "exports": {
        "ChatErrorBoundary": "ChatErrorBoundary",
        "ChatErrorBoundaryView": "ChatErrorBoundaryView"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Chat error boundary | `chat/ChatErrorBoundary.tsx` | `src/ui/chat-error-boundary.tsx`: session-scoped recovery, retry and error disclosure | React's development-only log includes a React component stack. NSH catches the error without that stack. The native disclosure uses a play glyph for the browser's summary marker. |
```

## Lifted props

None. The NSH translation runtime replaces React's `useI18n`, and `ChatErrorBoundaryView` takes the same `texts` prop as React.

## Needs from other units

None. The shared `Button`, `Card` and `Icon` ports provide the controls and styling.
