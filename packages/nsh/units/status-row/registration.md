# status-row registration

### packages/nsh/harness/Harness.tsx

```tsx
import { StatusRowFixture } from "./fixtures/status-row";
  ["status-row", StatusRowFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { StatusRowFixture } from "./status-row";
  ["status-row", StatusRowFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/StatusRow.tsx": {
      "module": "src/ui/status-row.tsx",
      "exports": {
        "StatusRow": "StatusRow"
      }
    },
```

### packages/nsh/theme/derived.json

```json
    "oc-surface-floating": {
      "light": "var(--surface-elevated)",
      "dark": "color-mix(in oklab, var(--surface-elevated) 40%, var(--surface-background))"
    },
```

Then `node theme/codegen.mjs`.

### packages/nsh/DOCUMENTATION.md

```md
| Status row | `chat/StatusRow.tsx` | `src/ui/status-row.tsx`: the floating pill above the composer while the agent works: `WorkingPlaceholder` (remade when the session changes, left out while aborting) and the background button; nothing while idle. `.oc-surface-floating` is the derived `oc-surface-floating` token (the elevated fill, 40 % toward the background in dark themes) with the elevated foreground | `containerType: inline-size` (the placeholder's container queries are its own unit's), `[corner-shape:round]` (`rounded-full` already) |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `sessionId?: string \| null` | `useChatSessionSelection().sessionId` (`components/chat/chatColumnSession.ts`), the key that remakes the placeholder | `"no-session"` |

## Needs from other units

- working-placeholder: `WorkingPlaceholder` with React's props plus `testID`.
- background-work-button: `BackgroundWorkButton({ onClick, className })` plus `testID`.
