# header registration

## packages/nsh/harness/Harness.tsx

```tsx
import { HeaderFixture } from "./fixtures/header";
  ["header", HeaderFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { HeaderFixture } from "./header";
  ["header", HeaderFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/Header.tsx": {
      "module": "src/ui/header.tsx",
      "exports": {
        "Header": "Header"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "alert",
  "arrow-left",
  "picture-in-picture-2",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_alert from "./alert.svg";
import icon_arrow_left from "./arrow-left.svg";
import icon_picture_in_picture_2 from "./picture-in-picture-2.svg";
  "alert": icon_alert,
  "arrow-left": icon_arrow_left,
  "picture-in-picture-2": icon_picture_in_picture_2,
```

## packages/nsh/DOCUMENTATION.md

```md
| Header | `components/layout/Header.tsx` → `src/ui/header.tsx` | The host supplies session and project data, retention actions, shortcuts and native titlebar geometry. Native focus and blur replace the browser's document listeners. Window dragging, fullscreen detection and titlebar geometry publishing belong to the window host. |
```

## Lifted props

- `sidebarOpen`, `sessionTabsEnabled`, `workStatus`, `setWorkStatusEnabled`, `setWorkStatusOverlayOpen`, and `closeSurface` come from `useUIStore`. `activeSurface` carries its selected surface after ordering with `useGuestsStore`, `useProjectsStore` and `useMultiRunTitle`. In the absence of data the header shows the app name and the closed work-panel control.
- `currentSessionId`, `isNewSessionDraftOpen`, `currentSession`, `sessionById`, `activeProject`, `openDirectory`, `branch`, `hasLocationMark`, `worktreeBadge`, `isChatContext` and `isCurrentSessionAiRenaming` carry values produced by the React session, project, worktree, git and location hooks. The selected session's short-lived read fallback stays in the header.
- `renameSession`, `archiveSessionTree` and `deleteSessionTree` come from `useSessionUIStore` and `sessionSubtreeActions`. The host supplies the session-tree scope and any undo callback; the header displays the confirmation and result. An omitted action performs no write.
- The host's `openMiniChat` replaces `invokeDesktop` and supplies the current session or draft and its runtime arguments. The button appears only when the host has that action. `titlebar` and `onHeaderHeight` replace the desktop window hooks, `titlebarControlsWidth`, and the CSS custom properties published by the web header. `isVSCode` and `isMobile` carry the runtime checks. The native host owns window dragging.
- `renameShortcut`, `archiveShortcut`, `sessionListShortcutLabel`, and `miniChatShortcutLabel` come from the effective shortcut bindings. Omitting a binding registers no shortcut.
- `registryShortcuts` registers rename and archive as packages/ui's `rename_current_session` and `archive_current_session` commands (`hooks/useKeybind`, as Header.tsx's `useKeybinds`), for a host that mounts the shortcut bridge; their default bindings are two-chord sequences (`mod+k r`, `mod+k backspace`), which only the bridge's sequence handling reaches.

## Needs from other units

Context usage, project controls, place marks, the switcher (its rows come in as `sessionSwitcherSources`, which the owner builds from the session stores), session tabs, move and export dialogs, the session menu and Windows controls render through their respective units. Session tab menus use the same session actions as the plain title menu.

Header buttons are named from the same strings as React. Enter and Space activate the focused button. Rename moves focus to its field and selects the title; Enter saves, Escape cancels, and moving focus outside the form saves. The work status button exposes pressed state for a visible inline panel or overlay. The fixture drives the React header through its real stores and covers the base title, tabs, draft, surface and work-panel changes. The standalone browser does not exercise Electron or VS Code titlebar behavior.

## Unadmitted modules used

- `hooks/useKeybind`, for `registryShortcuts`.
