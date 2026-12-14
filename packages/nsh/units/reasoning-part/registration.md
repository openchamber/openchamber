# reasoning-part registration

## packages/nsh/harness/Harness.tsx

```
import { ReasoningPartFixture } from "./fixtures/reasoning-part";
  ["reasoning-part", ReasoningPartFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { ReasoningPartFixture } from "./reasoning-part";
  ["reasoning-part", ReasoningPartFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/ReasoningPart.tsx": {
      "module": "src/ui/reasoning-part.tsx",
      "exports": {
        "ReasoningTimelineBlock": "ReasoningTimelineBlock"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ReasoningTimelineBlock, ReasoningPart (default) | `components/chat/message/parts/ReasoningPart.tsx` | `src/ui/reasoning-part.tsx` | Expansion (auto while streaming, kept once the user toggles, a reveal request opening it) and the body's delayed unmount follow React. `reasoningPresentation` is a hot module NSH must not reach (its work is the Rust store's preview), so the reasoning text, the collapsed summary and the title/description classes are not imported: the text and the summary are lifted props and the classes are written out (`typography-meta` with React's 20/24 px leading). The streaming text throttle (`useStreamingTextThrottle`) is not ported: NSH streams reasoning through the Rust `TextView`, not this component. `aria-controls` and the `data-reasoning-*` attributes have no counterpart. The `group/tool` hover is a plain `group`. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `ReasoningPart.text` | `getReasoningText(part)` of `components/chat/message/parts/reasoningPresentation` (hot); absent: the part's raw text |
| `summaryOf` (both) | `getReasoningSummary(text)` of the same module; absent: no summary |
| `ReasoningPart.revealRequest` | `useReasoningReveal(messageId)` of `components/chat/search/reasoningReveal` |
| `bodyExitMs` (both) | `REASONING_BODY_EXIT_MS` of `hooks/useReasoningBody` (200 ms in React); absent: 0 |
| `onRowExpand` (both) | `dispatchRowExpand(row)` of `components/chat/lib/scroll/timelineScrollIntent`, called with the block id |

## Needs from other units

- `reasoning-body` (not written yet): `ReasoningBody` with React's props (`contentId` is not passed: `aria-controls` has no counterpart).
