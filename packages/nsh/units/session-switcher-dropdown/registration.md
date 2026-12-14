# session-switcher-dropdown: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SessionSwitcherDropdownFixture } from "./fixtures/session-switcher-dropdown";
```

```tsx
  ["session-switcher-dropdown", SessionSwitcherDropdownFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionSwitcherDropdownFixture } from "./session-switcher-dropdown";
```

```ts
  ["session-switcher-dropdown", SessionSwitcherDropdownFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/SessionSwitcherDropdown.tsx": {
      "module": "src/ui/session-switcher-dropdown.tsx",
      "exports": {
        "SessionSwitcherDropdown": "SessionSwitcherDropdown"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "chat-new",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_chat_new from "./chat-new.svg";
```

```ts
  "chat-new": icon_chat_new,
```

`src/ui/icons/chat-new.svg` is committed.

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| session-switcher-dropdown | `components/session/SessionSwitcherDropdown.tsx` | `src/ui/session-switcher-dropdown.tsx` | The admitted UI and session stores own open state, draft and selection; the admitted global sessions store refreshes and resolves session directories. The caller provides the projected list, status, age and ancestor results. The menu uses the shared dropdown surface and native items directly so it can focus the actual menu item and reveal the current descendant. The popup caps its width to viewport minus 32 pt and caps the list at 60% of the viewport. NSH Menu does not expose modality or app-shortcut suspension options (see registration). |
```

## Lifted props

| Prop | Stands for (packages/ui module) | Absent |
|---|---|---|
| `sources.items` | `useSwitcherItems(true, { scopeProjectId, currentSessionId, maxParents: 10, ignorePins: true })` (`components/session/sidebar/shell/useSwitcherItems.ts`) | no sessions: the empty line |
| `sources.statusById` | `useSessionTurnActivity`, `useSessionUnread`, `useSessionMarkedUnread` (`sync/global-session-status.ts`, `sync/session-unread.ts`) | idle, read |
| `sources.timeLabelById` | `formatSessionCompactDateLabel(getSessionActivityTime(session) \|\| Date.now())` (`components/session/sidebar/utils.tsx`, `sync/session-ordering.ts`) | localized `1m`, the label for the absent-time fallback |
| `sources.currentSessionAncestorIds` | `findSwitcherItemAncestorIds` for the current ID and the projected items (same module as `useSwitcherItems`) | no automatic expansion; a visible current root still takes focus |
| `triggerDisabled` | The caller's effective disabled state for the trigger given to `DropdownMenuTrigger asChild` | the trigger can open the menu |
| `open`, `onOpenChange` | A window with its own stores (React's mini chat window, whose `useUIStore` is its own): its `isSessionDropdownOpen` and `setSessionDropdownOpen` | the shared UI store's flag |
| `currentSessionId` | That window's `useSessionUIStore.currentSessionId`; with it the new-session row does not take initial focus for the shared store's draft | the shared session UI store |
| `onSelectSession(id, directory)` | That window's `setCurrentSession(id, directory)`; not called for the active row | `setCurrentSession` on the shared session UI store |

`scopeProjectId` stays for React's signature; it reaches only `useSwitcherItems`, which the caller runs.

## Interaction contract

| Target | Role and name | Input and focus |
|---|---|---|
| Trigger | Button with the caller's name and expanded state. A disabled trigger cannot open the menu. | Pointer, Enter and Space open; Up and Down enter the list. Escape returns to the trigger. |
| New session | Enabled menu item named by `sessions.sidebar.header.actions.newSession`. | Press, Enter or Space closes the menu, then opens the draft. Takes initial focus when a draft is already open. |
| Session | Enabled menu item named by its title and visible metadata and fold label. The active row remains enabled. | Press, Enter or Space selects its ID and resolved directory and closes. Selecting the active row only closes. The current row takes initial focus after its ancestors expand. |
| Expand or collapse | Enabled button named by `sessions.sidebar.session.subsessions.expand` or `.collapse`. | A pointer press toggles children without selecting a session. The button is skipped by Tab and menu navigation. |

The list uses native arrow and Home/End navigation; Ctrl+N/P use the shared dropdown navigation rules. The default light and dark layout references must contain the trigger, list, new-session row, both root rows and the fold control. The named fixtures select `?state=` in React and `host.params.state` in NSH. Use a 300 pt viewport for `switcher-narrow` to exercise the width cap.

There are no direct React tests of this component. The nearby `useSwitcherItems.test.ts` cases are represented by descendant and missing focus targets, the scoped and capped lists, exclusion of archived records, and the managed chat with no project label. The NSH tests check the rendered results because the projection remains caller owned.

## Needs from other units

- `session-activity-indicator`: the activity glyph, accessible status label and animation preference. The switcher supplies state and `runningClass` with the 8 pt size and shared blink phase.
- The native Menu has no `modal` or app-shortcut suspension prop. Its built-in typeahead uses the accessible name; Base UI can match the rendered title independently of an expander's label.
