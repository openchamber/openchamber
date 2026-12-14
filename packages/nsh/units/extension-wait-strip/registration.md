## packages/nsh/harness/Harness.tsx

```tsx
import { ExtensionWaitStripFixture } from "./fixtures/extension-wait-strip";
  ["extension-wait-strip", ExtensionWaitStripFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ExtensionWaitStripFixture } from "./extension-wait-strip";
  ["extension-wait-strip", ExtensionWaitStripFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/ExtensionWaitStrip.tsx": {
      "module": "src/ui/extension-wait-strip.tsx",
      "exports": {
        "ExtensionWaitStrip": "ExtensionWaitStrip"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "timer",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_timer from "./timer.svg";
  "timer": icon_timer,
```

## packages/nsh/DOCUMENTATION.md

```md
| Extension wait strip | `packages/ui/src/components/chat/ExtensionWaitStrip.tsx` | `src/ui/extension-wait-strip.tsx` | The host supplies the Stop action. NSH uses a polite live region and a native hover hint for the browser's status role and title. The shared Button cannot suppress pointer focus without giving up keyboard focus. |
```

## Lifted props

- `stopExtensionWaits?: (sessionId: string) => Promise<void>` stands in for `@/sync/extension-waits-sync`. The host owns the stop request and optimistic removal or rollback. The strip reports a rejected request through the ported toast. Without a host handler, a press leaves the waits unchanged.
- `now?: number` stands in for `useMinuteTickerNow` from `@/hooks/useDurationTicker`. Without an override, the strip reads wall time on the native shared clock and refreshes the countdown when the minute changes.

## Needs from other units

- Button needs a way to leave pointer focus on the composer while still accepting keyboard focus and activation. React uses `onMouseDown` with `preventDefault()`.

The browser draws `title` tooltips outside the page, so the layout comparison covers the strip and its Stop action. NSH shows the same list of waits in its native hover hint.
