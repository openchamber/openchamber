# Session placeholder registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { SessionPlaceholderFixture } from "./fixtures/session-placeholder";
```

```tsx
  ["session-placeholder", SessionPlaceholderFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { SessionPlaceholderFixture } from "./session-placeholder";
```

```tsx
  ["session-placeholder", SessionPlaceholderFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/column/sessionPlaceholder.tsx": {
      "module": "src/ui/session-placeholder.tsx",
      "exports": {
        "resolveSessionPlaceholder": "resolveSessionPlaceholder"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| `resolveSessionPlaceholder` | `packages/ui/src/components/chat/column/sessionPlaceholder.tsx` | `src/ui/session-placeholder.tsx` | Keeps the column's draft, loading, authentication and space precedence. Native Scroll replaces the CSS scroll container and the hidden skeleton does not blink. |
```

## Lifted props

- `markReauthenticating` calls the runtime's `useAuthSessionStore.markReauthenticating` from `lib/runtime-auth-expiry.ts`. The column already supplies the expired flag and owns the retry.
- `draft` and `space` pass data and actions through to the ports of `DraftWelcome` and `SpaceChatPlaceholder`. The placeholder does not resolve project, space or runtime state.

## Needs from other units

- `draft-welcome` retains heading, starter and project-picker behavior. `space-chat-placeholder` owns Start and the space status.
- `hydration-skeleton` uses a fixed internal ID. The placeholder's outer ID identifies each instance and is the counterpart to the React `data-chat-hydration-skeleton` attribute.

## React test coverage

- The idle and busy no-message cases both assert a mounted skeleton.
- The busy load failure asserts the named retry button and its exact callback. An idle failure with partial rows also shows Retry.
- Failed history with busy or cached rows and busy history with live messages assert an `undefined` placeholder so the transcript still renders.
- Loaded empty history asserts the empty holder and absence of loading and error UI.

## Runtime visibility

Web, Electron desktop, VS Code, hosted mobile and Capacitor keep the existing column rules. The adapter supplies login and retry callbacks for the active session; this helper does not fetch or subscribe.
