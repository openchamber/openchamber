# mini-chat-layout registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MiniChatLayoutFixture } from "./fixtures/mini-chat-layout";
  ["mini-chat-layout", MiniChatLayoutFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MiniChatLayoutFixture } from "./mini-chat-layout";
  ["mini-chat-layout", MiniChatLayoutFixture],
```

## packages/nsh/ui-units.json

```json
    "components/mini-chat/MiniChatLayout.tsx": {
      "module": "src/ui/mini-chat-layout.tsx",
      "exports": {
        "MiniChatLayout": "MiniChatLayout"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "pushpin-2",
  "pushpin-2-fill",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_pushpin_2 from "./pushpin-2.svg";
import icon_pushpin_2_fill from "./pushpin-2-fill.svg";
  "pushpin-2": icon_pushpin_2,
  "pushpin-2-fill": icon_pushpin_2_fill,
```

## packages/nsh/DOCUMENTATION.md

```md
| MiniChatLayout | `components/mini-chat/MiniChatLayout.tsx` → `src/ui/mini-chat-layout.tsx` | The desktop host supplies window-level and main-window focus actions and the current session scope. |
```

## Lifted props

- `session`, `currentSessionId`, `currentDirectory`, `draftOpen`, and `draftProjectId` come from the sync and directory stores. `isChatContext` reflects the current draft target or the session directory, `sessionPlace` comes from `useSessionPlace`, and `contextUsage` is the current session's result of `buildSessionContextUsage` using `useContextWindowLimits`. The host clears or replaces that reading when switching sessions.
- `windowControlsLayout` and `macosMajor` carry the runtime's frame mode, physical control side, and macOS release. The native header declares a draggable window region and uses the shared native caption controls. The host supplies `readPinned`, `setPinned`, `focusMain`, `closeCurrentWindow`, and `followZonePlacement`; the focus action returns true only after the main window accepts the requested session or draft. Without a desktop host there are no native window actions.
- `body` and `sessionSwitcher` have no React counterpart; they stand for the mini window's own stores. `body` is the host's chat, drawn in the region in place of the layout's `ChatContainer` (absent: the `ChatContainer`). `sessionSwitcher` is spread on `SessionSwitcherDropdown`: the host's switcher list (`sources`), its own open state, current session and pick (absent: the UI and session UI stores, as in a single-window app).
- `ChatContainer` consumes `surfaceMode="mini-chat"` for the React chat surface context, and receives the original `autoOpenDraft`. `SessionSwitcherDropdown` supplies its regular recent-only menu and focus behavior. The theme backdrop unit owns the themed background.

## Surfaces

Native desktop renders the mini window and owns the native actions. The Electron React window remains the reference; web, VS Code, hosted mobile, and Capacitor have no mini-window route.
