# work-status-guest-view registration

## packages/nsh/harness/Harness.tsx

```tsx
import { GuestStatusViewBodyFixture } from "./fixtures/work-status-guest-view";
```

```tsx
  ["work-status-guest-view", GuestStatusViewBodyFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { GuestStatusViewBodyFixture } from "./work-status-guest-view";
```

```ts
  ["work-status-guest-view", GuestStatusViewBodyFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/work-status/WorkStatusGuestView.tsx": {
      "module": "src/ui/work-status-guest-view.tsx",
      "exports": {
        "GuestStatusViewBody": "GuestStatusViewBody"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

No new icons: `arrow-down-s`, `check` and `server` are registered.

## packages/nsh/DOCUMENTATION.md

```md
| Guest status view | `chat/work-status/WorkStatusGuestView.tsx` | `src/ui/work-status-guest-view.tsx`: `GuestStatusViewBody` with every row kind (line with dot, icon, label, bar, chart, chips, text, segmented, badge, value, tooltip; note in four tones), button / switch / select actions with busy and chosen values, the 4 s confirmation, header controls through `onStatusControls`, the reading, empty, failure and stale (failed read over a kept view) states, touch sizes | The polling (`lib/guests/status-view`), the service post, `openGuestLink` with the tracker item and the touch context are not shared modules, so they are the lifted props `view`, `failure`, `postAction`, `refresh`, `openUrl`, `touch`; the chart is a `Canvas` drawing React's SVG path, and its hover reads the mouse over the canvas; the row tooltip's `max-w-[min(320px,calc(100vw-24px))]` is `max-w-[320px]` (no viewport units); `break-words` and `dir="auto"` have no counterpart (NSH text takes its direction from its first strong character); React's unmount test for a refused header action has no counterpart: the header binding is published through `onStatusControls` and its dispatch is the same `act` |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `view?: GuestStatusView \| null` | The last view `useGuestStatusView` read through `@/lib/guests/status-view` (`createGuestStatusViewReader`, `startStatusViewPolling`); absent shows the reading state, as React does before the first answer |
| `failure?: GuestStatusViewFailure \| null` | The last read's failure from the same poller |
| `postAction?: (event) => Promise<{ ok: true } \| { ok: false; message: string \| null }>` | `postGuestStatusAction(guestId, source.path, { directory, sessionId, locale }, event)` of `@/lib/guests/status-view`; absent answers `{ ok: true }` |
| `refresh?: () => Promise<void>` | The poller's `refresh()`; absent resolves at once |
| `openUrl?: (url: string) => void` | `openGuestLink(url, directory, true, showTrackerItem)` of `@/lib/guests/open-url` with `useShowTrackerItem` of `@/components/sourceBoard/openTrackerItem` |
| `touch?: boolean` | `WorkStatusTouchContext` of `components/chat/work-status/touchContext.ts` |

## Needs from other units

- `work-status-primitives`: `WorkStatusPill` is called with React's props `color` and `background` as color values (`#rrggbbaa` from `token()`, the background at 18 % alpha as React's `color-mix(… 18%, transparent)`), plus `testID`. It reads the touch size itself in React (`WorkStatusTouchContext`); the NSH pill needs a way to get it (a `touch` prop or a context this unit can provide).
