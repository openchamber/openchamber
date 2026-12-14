# Registration

## packages/nsh/harness/Harness.tsx

```tsx
import { QuickSessionActionFixture } from "./fixtures/quick-session-action";
  ["quick-session-action", QuickSessionActionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { QuickSessionActionFixture } from "./quick-session-action";
  ["quick-session-action", QuickSessionActionFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/QuickSessionAction.tsx": {
      "module": "src/ui/quick-session-action.tsx",
      "exports": {
        "QuickSessionAction": "QuickSessionAction"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Quick session action | `session/sidebar/sessions/QuickSessionAction.tsx` | `src/ui/quick-session-action.tsx`: archives or deletes with Shift, with the matching tooltip and keyboard activation | The caller supplies window-wide Shift state. Native press events have no DOM click or mouse compatibility event, and native key events cannot stop bubbling while preserving default actions. The React tooltip can stay open while hovered; the native bubble does not receive pointer events. There are no component-local React tests. |
```

The `archive` and `delete-bin` icons and all theme tokens are already registered.

## Lifted props

`shiftHeld?: boolean` takes the current value of `@/hooks/useShiftKeyHeld`. The button shows Archive when it is omitted. Shift on a keyboard activation or a reported mouse release can still select Delete.

## Fixture states

The default fixture shows the archive size variants and the Arabic RTL case. Select the Shift-held and pre-open states individually with the `state` query parameter or hash in React, and `host.params.state` in NSH. React reads one window-wide Shift state, so it cannot display held and released buttons in the same document.

`interactions.json` drives hover, keyboard focus, Escape, and pointer and keyboard activations. Its step format has no touch hold; the headless behavior test drives that separately.

## Native events

`onPointerDown` receives the native pointer event, and a mouse down calls `onMouseDown` with that same native event. NSH does not dispatch the browser's separate compatibility mouse events on touch or pen. `onArchive` and `onDelete` receive the native `PressEvent`. For a pointer activation the caller's live Shift state, or the native mouse release when reported before activation, decides the action. A stale mouse-down snapshot cannot cause deletion. Keyboard activation and Tab use the native button path; native `KeyEvent` has no DOM-style `stopPropagation()`.
