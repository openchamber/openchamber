# useChatTimelineScroll for NSH

`packages/ui/src/hooks/useChatTimelineScroll.ts` is not ported as a hook. It is the React transcript's scroll controller: it drives a DOM scroller (`scrollRef: HTMLDivElement`) and a virtual list handle frame by frame, reading element offsets, wheel, key and pointer events, `requestAnimationFrame` and layout-animation timing, and it sits on eleven other scroll modules that are not admitted (`keyboardFollowGlide`, `liveFollow`, `messageViewportAnchor`, `sessionScrollMemory`, `timelineScrollIntent`, `followScroll`, `retireScrollContent`, `useActiveTurnSpy`, `useTurnEndArrival`, `layoutAnimation`, `timelineScrollAnchoring`). `timelineScrollAnchoring` is a hot module that NSH replaces with its native `List` (`shared-modules.json`, "hot"). Porting the controller would rebuild a DOM scroller inside NSH next to the native list that already scrolls the transcript.

## Where each part lives in NSH

| React responsibility | NSH |
|---|---|
| Follow the end while a reply streams, release on a user scroll, re-arm at the end | Not ported. `src/chat/Transcript.tsx` uses the native `List`; per *The transcript* in `DOCUMENTATION.md` the list never follows a streaming reply. Following is a transcript feature to add on the list, not a hook to port. |
| Bring a sent prompt to the top | `src/chat/Transcript.tsx` (`scrollToIndex` with `viewPosition: 0`, once per sent prompt) |
| Sticky prompt headers, anchoring when rows above change size | Native `List` (`stickyHeaderIndices`, native anchoring) |
| Scroll-to-bottom button, `goToBottom`, `scrollToBottomOnSend` | Not ported; needs the list's at-end state and `scrollToEnd` in the transcript screen |
| Remember and restore a session's scroll position (`sessionScrollMemory`) | Not ported |
| Message links, unread start, waiting page and question-card reveal, form tab steps (`messageFocus`, `request-reveal`, `timelineScrollIntent`) | Not ported; each is a `scrollToIndex` request on the native list once the transcript screen carries those features |
| Keyboard glide, layout-animation holds, width-drag holds | Not needed: the native list scrolls and lays out without JS frames |

## Lifted props

None; nothing is ported.

## Tests

`packages/ui/src/hooks/useChatTimelineScroll.test.tsx` drives a happy-dom scroller and the virtual list handle. Its cases describe the behavior above; they map to transcript-level tests when the native transcript gains following, the scroll button, position memory and link reveal.

## Importers

- `message-list` and `chat-viewport` (through `components/chat/column/useColumnTimelineScroll.ts` and `components/chat/MessageList.tsx`). In NSH those surfaces are the native transcript (`src/chat/Transcript.tsx`), which does not import this hook.
