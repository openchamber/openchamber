# Registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { ContextPanelOpenChatButtonFixture } from "./fixtures/context-panel-chat-actions";
  ["context-panel-chat-actions", ContextPanelOpenChatButtonFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { ContextPanelOpenChatButtonFixture } from "./context-panel-chat-actions";
  ["context-panel-chat-actions", ContextPanelOpenChatButtonFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/layout/ContextPanelChatActions.tsx": {
      "module": "src/ui/context-panel-chat-actions.tsx",
      "exports": {
        "ContextPanelOpenChatButton": "ContextPanelOpenChatButton",
        "ContextPanelOpenChatMenuItem": "ContextPanelOpenChatMenuItem"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "chat-forward",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_chat_forward from "./chat-forward.svg";
  "chat-forward": icon_chat_forward,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Context panel chat actions | `layout/ContextPanelChatActions.tsx` | `src/ui/context-panel-chat-actions.tsx`: toolbar and context-menu actions open the selected chat and close the tab only after selection commits | HTML button `type` and `asChild` composition have no NSH equivalent; the shared native tooltip owns pointer and long-press presentation. There are no React tests next to this module. |
```

## Lifted props

None. The three stores are admitted shared modules. Tab IDs use the existing `src/lib/context-session-title-map.ts` parser.

## Needs from other units

None. The context-menu item uses the landed `onSelect` and `children` API. `testID` names the actual button or menu item; the tooltip and separator derive their IDs from it.

## Fixture states

The default fixture shows the toolbar variants and the closed context menu in French. To capture the menu already open, set `state=context-panel-chat-actions-menu-open` in the React query or NSH host parameters. The headless behavior test plays `interactions.json` from the closed state.
