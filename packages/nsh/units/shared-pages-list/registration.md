## `packages/nsh/harness/Harness.tsx`

```tsx
import { SharedPagesListFixture } from "./fixtures/shared-pages-list";

  ["shared-pages-list", SharedPagesListFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { SharedPagesListFixture } from "./shared-pages-list";

  ["shared-pages-list", SharedPagesListFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/sharePages/SharedPagesList.tsx": {
      "module": "src/ui/shared-pages-list.tsx",
      "exports": {
        "SharedPagesList": "SharedPagesList"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Shared pages list | `chat/sharePages/SharedPagesList.tsx` | `src/ui/shared-pages-list.tsx`: waiting answers above captioned received pages, or the received list alone | The waiting selector and received feed come from the caller because the React stores are not admitted. |
```

## Lifted props

- `waitingShown`: the boolean returned by `useWaitingAnswersStore(hasWaitingAnswers)` in `components/chat/sharePages/waitingAnswersStore.ts`. When omitted, the received list renders uncaptioned.
- `waitingPages`: the `pages` result of the same store, forwarded to `WaitingAnswersSection`. The store starts with `null`.
- `receivedPages`, `receivedPagesError`, and `receivedPagesTurnedOff`: the `pages`, `error`, and `turnedOff` results of `useReceivedPagesStore` in `components/chat/sharePages/received/receivedPagesStore.ts`, forwarded to `ReceivedPagesList`. The store starts unread with no error or policy refusal.
- `reloadReceivedPages`: the retry action exported by `components/chat/sharePages/received/receivedPagesStore.ts`. The owner also supplies live results from the feeds started by React's `hooks/useSharedPagesFeeds.ts`.

## Needs from other units

- `received-pages-list` exports `ReceivedPagesList` with its React props plus `pages`, `error`, `turnedOff`, `reloadReceivedPages`, and `testID`. Its root uses `testID`; received row buttons use `${testID}-row-${receivedId}` and the retry button uses `${testID}-retry`. The received row's accessible name includes the title, host or sender, and status.
- `waiting-answers-list` exports `WaitingAnswersSection` with its React props plus `pages` and `testID`. Its root uses `testID`; waiting rows use `${testID}-row-${sessionId}-${callId}` and Open chat buttons use `${testID}-open-${sessionId}-${callId}`. Both units own focus, keyboard activation, hover, and accessibility for their controls. No controls in the shared list fixtures can be disabled.

## React fixture

The reference mounts each case in its own same-origin frame and portals the real component into the measured frame. This gives every case independent Zustand stores while keeping layout and keyboard order in one document. The measured document loads the shared icon sprite so the portaled SVGs can reference it. The reference seeds the actual stores, suppresses the initial background feeds via the VS Code bootstrap guard, and serves the real Retry request a fixture response. The French locale is shared across cases so translated text appears in both layout directions.
