## packages/nsh/harness/Harness.tsx

```tsx
import { SessionAiRenameMenuItemFixture } from "./fixtures/session-ai-rename-menu-item";
  ["session-ai-rename-menu-item", SessionAiRenameMenuItemFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { SessionAiRenameMenuItemFixture } from "./fixtures/session-ai-rename-menu-item";
  ["session-ai-rename-menu-item", SessionAiRenameMenuItemFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/SessionAiRenameMenuItem.tsx": {
      "module": "src/ui/session-ai-rename-menu-item.tsx",
      "exports": {
        "SessionAiRenameMenuItem": "SessionAiRenameMenuItem"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Session AI rename menu item | `session/SessionAiRenameMenuItem.tsx` | `src/ui/session-ai-rename-menu-item.tsx`: disabled, pending and hint states, selection delegated to the supplied menu item | The eligibility check, rename request and failure toast stay behind the lifted `aiRenameAction` from the unadmitted action hook. The shared NSH hint handles touch, and the shared NSH menu skips disabled rows during keyboard navigation. No colocated React tests. |
```

## Lifted props

`aiRenameAction` carries the `pending`, `disabled`, localized `hint` and `run` values returned by `packages/ui/src/components/session/useSessionAiRenameAction.ts` for the current `sessionID`, `directory` and `open`. The caller owns the hook's model and history checks, cancellation, request and failure toast. Without the result, the item shows the hook's initial checking hint, is disabled and does not spin or run.

`Item` is still the caller's menu-item slot. Its NSH selection event is `onSelect`, and it takes `class`, `accessibilityLabel` and an optional `testID`.

## Needs from other units

`session-menu-item-hint` needs a hover-only trigger, including no long press or focus opening on any platform, and a popup test ID. The current wrapper exposes the trigger ID and the 500 ms delay; the headless test can wait for the hint text, but the cross-runtime interaction script can only target the trigger.

The shared NSH `DropdownMenuItem` skips disabled items in keyboard navigation. Base UI leaves disabled items focusable but prevents activation. The scripted navigation exercises enabled items in both menus; the disabled items' accessibility state and lack of activation are tested separately.

## Fixture and keyboard

The React fixture supplies a completed reply, empty history, a stalled read, a failed read, an in-flight generation and an unavailable small model through the real hook's data sources. It registers the VS Code runtime only while the unsupported row mounts so the other items still use the web runtime. Both fixtures use the German catalog; the no-model hint provides long text and one row is narrow.

The item exposes the translated action as its `menuitem` name. The menu owns focus and highlighting. Enter and Space choose the focused enabled item, and Escape dismisses the menu. In React, the hint opens after hovering. Keyboard navigation highlights the row without a separate focus ring or opening the hint. A disabled row remains readable and does not select.
