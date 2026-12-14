# Chat viewport

## `packages/nsh/harness/Harness.tsx`

```tsx
import { ChatViewportFixture } from "./fixtures/chat-viewport";
["chat-viewport", ChatViewportFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { ChatViewportFixture } from "./chat-viewport";
["chat-viewport", ChatViewportFixture],
```

## `packages/nsh/ui-units.json`

```json
"components/chat/column/ChatViewport.tsx": {
  "module": "src/ui/chat-viewport.tsx",
  "exports": {
    "ChatViewport": "ChatViewport"
  }
},
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Chat viewport | `chat/column/ChatViewport.tsx` | `src/ui/chat-viewport.tsx` | The transcript owner supplies retention, reveal, selection and composer measurements. |
```

## Lifted props

- `runtimeKey`, `desktop`, `mobileSurface` and `retainTimeline` supply the runtime boundary and the result of desktop retention. Hidden desktop entries remain retained only while the owner reports live work.
- `timelineRevealed` and `onTimelineRoot` supply the result of timeline reveal and a native registration point for the composer inset reader. `composerInsets` supplies measured composer height, tail inset, panel reserve, fade clearance and recap occlusion.
- `messageSelecting` supplies the selection state for the recap. The owning transcript must handle message selection events on its rows.
- `promptRail` supplies the prompt preview map, prompt-only turn IDs and active prompt from `usePromptRail`. `promptRailProps`, `recap`, `errorNotice` and `transcriptForms` carry the dependencies' scoped inputs.

## Integration

- `MessageList` must forward the overlay scroll bindings to its actual scroll target and accept the native handle, header/footer renderers and table expansion. Its live list registration is scoped to the React session key, independently of the retained entry's session ID.
- `PromptNavigatorRail`, `SessionErrorNotice`, `SessionRecapNote` and `TranscriptForms` use their mapped native exports. Their fixture data is passed through those units' props rather than drawing a substitute.
- The React DOM click-to-focus guard also checks selection ranges and interactive descendants. Native keyboard navigation uses a focusable scroll target; pointer focus and selection arbitration need the transcript owner's native input handling.
- The paired fixture accepts `case=<state-id>` and defaults to `chat-viewport-transcript`. No React test mounts `ChatViewport` directly; the similarly named mobile autocomplete fixture measures external DOM geometry, and the message freshness test exercises a pure helper.
