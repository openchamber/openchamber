# context-window-layout registration

### packages/nsh/harness/Harness.tsx

```ts
import { ContextWindowLayoutFixture } from "./fixtures/context-window-layout";
  ["context-window-layout", ContextWindowLayoutFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ContextWindowLayoutFixture } from "./context-window-layout";
  ["context-window-layout", ContextWindowLayoutFixture],
```

### packages/nsh/ui-units.json

```json
    "components/layout/ContextWindowLayout.tsx": {
      "module": "src/ui/context-window-layout.tsx",
      "exports": {
        "ContextWindowLayout": "ContextWindowLayout"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| context-window-layout | `components/layout/ContextWindowLayout.tsx` | `src/ui/context-window-layout.tsx` | Detached context window with a platform header, side and center zones, rail, guest hosts and drag overlay. The center shows the empty hint unless it has a shown tab. The window owner supplies its followed directory and session title, connection lifecycle and native chrome. |
```

## Lifted props

- `effectiveDirectory` and `followedSessionTitle`: `useEffectiveDirectory` and the title found in `useSessions`. A blank title falls back to the directory basename, including Windows paths and trailing separators. With no directory the title is empty and the center hint is visible.
- `desktop` and `windowControls`: `isDesktopShell`, the detected macOS major version and `useDesktopWindowControlsLayout`. Absent, there is no desktop header. The controls retain their physical side across RTL. The header is a native draggable window region, with interactive children excluded by the native host.
- `connectWindow`: startup for `useSessionListSync`, `useTerminalSessionKeepalive` and `useContextWindowPanel`. The native owner connects to the chat window and returns cleanup. Absent, the layout does not start a follow channel.
- `withWindowProviders`: the native window's diagnostics and diff-worker providers. The default direct tree uses `ProjectActionsProvider` and local error boundaries around guest hosts and the rail.
- `projectActions`, `panels`, `panes`, `rail`, `guests` and `zoneDrop`: lifted inputs of the corresponding native children. The layout fixes the three panel zones and marks the rail and drop overlay as detached.

## Needs from other units

- `theme-backdrop`, `context-panel`, `context-panel-rail`, `context-surface-panes`, `guest-hosts`, `project-actions-provider`, `zone-drop-overlay`, and `windows-window-controls`.
- The rail's Return button remains a named button, activated by press, Enter or Space. Window control names, maximize state, hit testing, and keyboard behavior belong to `windows-window-controls`. Actual owner-window return, window drag and drop gestures still require a window-host run.
