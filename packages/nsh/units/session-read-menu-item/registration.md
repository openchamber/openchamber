# Session read menu item

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionReadMenuItemFixture } from "./fixtures/session-read-menu-item";

  ["session-read-menu-item", SessionReadMenuItemFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionReadMenuItemFixture } from "./session-read-menu-item";

  ["session-read-menu-item", SessionReadMenuItemFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/SessionReadMenuItem.tsx": {
      "module": "src/ui/session-read-menu-item.tsx",
      "exports": {
        "SessionReadMenuItem": "SessionReadMenuItem",
        "SessionReadShortcut": "SessionReadShortcut"
      },
      "hand": true
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "chat-check",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_chat_check from "./chat-check.svg";
  "chat-check": icon_chat_check,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Session read menu item and shortcut | `components/session/SessionReadMenuItem.tsx` | `src/ui/session-read-menu-item.tsx` | The caller supplies availability, unread state, and the mark action, including persistence and its error toast. Tooltip input follows the landed `SessionMenuItemHint`. |
```

## Lifted props

| Prop | React source | When omitted |
|---|---|---|
| `available` | `canSessionBeUnread` from `sync/session-unread.ts`, applied to `stores/useGlobalSessionsStore.ts` | No item, as with an unknown session. |
| `unread` | `useSessionUnread` from `sync/session-unread.ts` | The session is read. |
| `toggleSessionRead` | `components/session/sessionReadActions.ts` | No mutation. The caller revalidates eligibility, persists the change, updates unread state and reports a failed unread write with `sessions.sidebar.session.unread.markFailed`. |
| `modifier` | The result of `formatShortcutForDisplay("alt", "")` from `lib/shortcuts/index.ts`, for either export | The native host's Option or Alt label. |

`Item` is still supplied by the caller. It accepts NSH's `class` and `onSelect` names; the landed dropdown and context menu items can both be passed directly. The item owns the role, disabled state, and keyboard activation. The enclosing menu owns navigation, dismissal, and focus return. For the sidebar action row, pass `iconClassName="me-1 size-3.5"`: the DOM menu's descendant selector computes that size from `me-1 h-4 w-4`, and NSH has no SVG descendant selector. The React module has no colocated tests.

## Needs from other units

`SessionMenuItemHint` provides the tooltip's 500 ms hover delay and right-side offset. For full parity it needs an option to ignore keyboard-triggered opening and touch long presses as the controlled React hint does, plus a popup test ID so interaction captures can wait for the real hint. The headless hover test waits for its translated text.
