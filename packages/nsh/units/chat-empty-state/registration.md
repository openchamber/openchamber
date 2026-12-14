# Chat empty state registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ChatEmptyStateFixture } from "./fixtures/chat-empty-state";
  ["chat-empty-state", ChatEmptyStateFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ChatEmptyStateFixture } from "./chat-empty-state";
  ["chat-empty-state", ChatEmptyStateFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/ChatEmptyState.tsx": {
      "module": "src/ui/chat-empty-state.tsx",
      "exports": {
        "default": "default"
      },
      "hand": true
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Chat empty state | `chat/ChatEmptyState.tsx` | `src/ui/chat-empty-state.tsx` | The host supplies the initialization error and can override the native theme's muted foreground. React memoization is unnecessary in NSH. |
```

## Lifted props

- `initError` supplies `useGlobalSyncStore((state) => state.error)` from `@/sync/global-sync-store`. Omit it to show the new chat prompt.
- `mutedForeground` supplies `currentTheme.colors.surface.mutedForeground` from `@/contexts/useThemeSystem`. Omit it to use the native theme's surface muted foreground token.

`ChatContainer` imports `ChatEmptyState` as a default export. The codemod handles named imports only, so the caller's port needs to import this unit by hand.

## Reference fixture

The React fixture commits the real component with each setting of the singleton sync store and preserves the rendered DOM for that frame. It restores the sync store and locale after taking the snapshots. The French locale covers localized text, the narrow frame has the long diagnostic, and the RTL frame has an empty diagnostic. The custom muted color comes from a real theme context value in React and the lifted prop in NSH.

No React test mounts this component. The native assertions cover its two branches, the empty diagnostic, the supplied theme color and the absence of focusable actions. There are no interaction captures because the component has no controls.
