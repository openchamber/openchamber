# ui-page-frame registration

## packages/nsh/harness/Harness.tsx

```tsx
import { UiPageFrameFixture } from "./fixtures/ui-page-frame";
```

```tsx
  ["ui-page-frame", UiPageFrameFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { UiPageFrameFixture } from "./ui-page-frame";
```

```ts
  ["ui-page-frame", UiPageFrameFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/UiPageFrame.tsx": {
      "module": "src/ui/ui-page-frame.tsx",
      "exports": {
        "UiPageFrame": "UiPageFrame"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| UI page frame | `chat/message/parts/UiPageFrame.tsx` (with `usePageDecline.ts`) | `src/ui/ui-page-frame.tsx`: the page's block with its host (submit while waiting and not declining, the parsed answer), the decline button while it waits, disabled while the decline is on its way, the status line, the not-drawn report once (a later page only once the extension catalog is ready), the waiting page brought into view | The `<pre>` shown until the block renderer's chunk loads (NSH has no on-demand chunks: `UiBlock` is always there); the `data-ui-render-*` and `data-waiting-page` attributes (no DOM to query: the page id goes to `dispatchPageWaiting`); sending the answer, the scroll event and the connection check are lifted props. `UiPageFrame.later.test.tsx`'s catalog-arrives-later cases and the extension-component case need a fixture that flips the guests store; the behavior test covers the blocking report and the later page held back |
```

## Lifted props

- `answerRenderedPage?: (answer) => Promise<void>` stands for `lib/renderPageAnswer` (`answerRenderedPage`, a runtime fetch). Absent, the answer resolves without being sent anywhere.
- `dispatchPageWaiting?: (pageId: string) => void` stands for `components/chat/lib/scroll/timelineScrollIntent` (`dispatchPageWaiting`, a DOM event from the block). It gets `part.id`, which React exposes as `data-waiting-page`. Absent, nothing is brought into view.
- `chatActionUnavailable?: () => boolean` stands for `components/connection/connectionRecovery` (`isChatActionUnavailable`, read by `usePageDecline`). Absent, the decline is always available.
- `usePageDecline` (not admitted) is the unit's own `decline` signal, sent through `answerRenderedPage`; `pageBlocksTurn` (`usePageAsk.ts`, not admitted) is its one-line expression inline.

## Needs from other units

- `ui-block`: `UiBlock` with React's props (`source`, `complete`, `host`, `onNotDrawn`, `actions`) and a `testID` on its root; it should call `onNotDrawn` again when the callback's identity changes, as React's effect does (the frame passes a new callback once a later page may report).
- `page-ask-status`: `PageAskStatus` with React's props and a `testID` on the status row (`data-html-render-status`), the undelivered warning as its own text.

## Interactions

None: the only interaction is the decline press, whose result in the React fixture depends on a real POST that fails on the reference page; the behavior test plays it against the NSH fixture's probes.
