# chat-quote-highlight-layer registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ChatQuoteHighlightLayerFixture } from "./fixtures/chat-quote-highlight-layer";
  ["chat-quote-highlight-layer", ChatQuoteHighlightLayerFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ChatQuoteHighlightLayerFixture } from "./chat-quote-highlight-layer";
  ["chat-quote-highlight-layer", ChatQuoteHighlightLayerFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/ChatQuoteHighlightLayer.tsx": {
      "module": "src/ui/chat-quote-highlight-layer.tsx",
      "exports": {
        "ChatQuoteHighlightLayer": "ChatQuoteHighlightLayer"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ChatQuoteHighlightLayer | `components/chat/message/ChatQuoteHighlightLayer.tsx` → `src/ui/chat-quote-highlight-layer.tsx` | The transcript and page host supply quote ranges and pointer events. Native text painting and page marks use the host's `syncMarks` and `flashQuote`, since NSH has no DOM ranges or CSS Highlights API. |
```

## Lifted props

- `scrollNode` is the native transcript quote surface. The React node, `lib/chatQuoteAnchor`, `pageQuoteBridge` and `timelineScrollIntent` supply this information in the browser. Without a surface there is no highlight, popover or scroll target.
- `sessionKey` represents `chatColumnSession`'s directory and session identity. Changing it cancels active work even when the store and transcript surface are retained.
- `resolveQuote` distinguishes an unmounted or pending renderer from a rendered source with an unresolved quote. Only a pending source waits for a change. Where the target lies in a later slice, the advance action must release the previous anchor hold before scrolling.
- `subscribeQuote` observes only the requested message or rendered page. `subscribeNavigationIntent` reports wheel, touch, pointer, scrolling keys and embedded page scroll intent. `subscribeMarksPointer` reports native hover hit testing, pointer leave past the mark/popover corridor, touch taps when selection is collapsed, page mark clicks, and updated anchor bounds after scrolling.

## Needs from other units

`chat-quote-mark-popover` takes the anchor as native `Bounds` and owns the accessible Edit, Remove, Cancel and Save controls, input focus, and typing behavior. The layer owns delayed hover, touch toggling, outside dismissal and keeping the popover mounted while editing. The port's behavior tests exercise those boundaries through the native fixture surface; generated HTML-page bridge behavior still needs the page host.
