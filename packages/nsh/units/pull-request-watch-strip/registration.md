# Pull request watch strip registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { PullRequestWatchStripFixture } from "./fixtures/pull-request-watch-strip";
  ["pull-request-watch-strip", PullRequestWatchStripFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { PullRequestWatchStripFixture } from "./pull-request-watch-strip";
  ["pull-request-watch-strip", PullRequestWatchStripFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/PullRequestWatchStrip.tsx": {
      "module": "src/ui/pull-request-watch-strip.tsx",
      "exports": {
        "PullRequestWatchStrip": "PullRequestWatchStrip"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Pull request watch strip | `packages/ui/src/components/chat/PullRequestWatchStrip.tsx` | `src/ui/pull-request-watch-strip.tsx` | The host supplies stop requests and provider terminology. NSH uses a polite live region for `role="status"`, a view reference for `aria-controls`, and native press focus behavior in place of `onMouseDown.preventDefault()`. The watch title uses a native tooltip in place of the browser's `title` hint. |
```

## Lifted props

- `changeRequestTermOfUrl(url)` comes from `@/lib/source-control/repositoryUrlMatcher`. Without a resolver, the strip uses pull request copy, the React fallback for an unmatched URL.
- `stopPrWatch(sessionId, url?)` comes from `@/sync/pr-watch-sync`. Omit the URL to stop all watches for the session. The host owns optimistic removal, rollback and reconciliation. The strip shows the translated error toast if the host rejects. Stop controls are disabled when the host supplies no action.

The watch list comes from the admitted `@/sync/pr-watch` store. There are no React tests beside `PullRequestWatchStrip.tsx`. The fixtures use French copy for the long and narrow states, with one frame explicitly mirrored right to left.

## Needs from other units

- The landed `Button` has no expanded or controls props. The disclosure uses a native pressable with `accessibilityState.expanded` and `accessibilityControls`; the stop actions use `Button`.
- `Button` has no way to keep the current focus on pointer down while remaining in the keyboard tab order.
