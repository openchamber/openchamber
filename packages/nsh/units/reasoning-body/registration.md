# reasoning-body registration

### packages/nsh/harness/Harness.tsx

```ts
import { ReasoningBodyFixture } from "./fixtures/reasoning-body";
  ["reasoning-body", ReasoningBodyFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReasoningBodyFixture } from "./reasoning-body";
  ["reasoning-body", ReasoningBodyFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/parts/ReasoningBody.tsx": {
      "module": "src/ui/reasoning-body.tsx",
      "exports": {
        "ReasoningBody": "ReasoningBody",
        "StreamingReasoningBody": "StreamingReasoningBody"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| reasoning-body | `components/chat/message/parts/ReasoningBody.tsx` | `src/ui/reasoning-body.tsx` | `useReasoningBody` (not admitted: `motion`) is NSH's own here: the body is `h-0 overflow-hidden` while collapsed and its natural height while open, and while streaming the scroller follows the end (`ScrollRef.scrollTo` on every content resize) until the user scrolls up, keeping React's `ReasoningScroll` record (`followEnd`, `top`) so a saved scroll survives a remount. `contentId` is the outer view's `nativeID`. Not ported: the 200 ms height animation (`motion`'s `animate`), the wheel and touch listeners (scrolling up is read from `onScroll`), `overflow-anchor`, `userIntentOnly` and the `data-*` attributes. `StreamingReasoningBody` passes the text through `throttleText` when the owner gives it. React has no tests of this module. |
```

## Fixture notes

States cover the open, closed, long, streaming (follows the end), actions, a caller's `variant` and `maxHeightClassName`, and `StreamingReasoningBody` with settled text. The body toggles through `BlockBody`'s line, which belongs to `block-line` (not written yet, no test id), so no press on it is played here.

## Lifted props

- `StreamingReasoningBody.throttleText`: `useStreamingTextThrottle({ text, isStreaming })` (`components/chat/hooks/useStreamingTextThrottle`, not admitted). Absent, the text is shown as it streams.

## Needs from other units

- block-line: `BlockBody` (`onToggle`, `style` as an NSH style with `opacity` and `transform`, children).
- markdown-renderer: `MarkdownRenderer` (`content`, `messageId`, `isAnimated`, `isStreaming`, `variant`).
