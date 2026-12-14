# Tracker item view registration

## packages/nsh/harness/Harness.tsx

```tsx
import { TrackerItemViewFixture, trackerItemViewFixtures } from "./fixtures/tracker-item-view";
  ["tracker-item-view", TrackerItemViewFixture],
  ...trackerItemViewFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { TrackerItemViewFixture, trackerItemViewFixtures } from "./tracker-item-view";
  ["tracker-item-view", TrackerItemViewFixture],
  ...trackerItemViewFixtures,
```

## packages/nsh/ui-units.json

```json
    "components/views/TrackerItemView.tsx": {
      "module": "src/ui/tracker-item-view.tsx",
      "exports": {
        "TrackerItemView": "TrackerItemView"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Tracker item view | `views/TrackerItemView.tsx` | `src/ui/tracker-item-view.tsx`: tracker and repository previews, errors and retries, linked read-only actions, browser fallback | Receives the resolved lookup/detail and runtime callbacks from the caller. |
```

## Lifted props

- `read` contains the resolved target and lookup/detail result. The caller resolves tracker URLs, repository bindings, issue-to-pull fallback, foreign repository matching and availability. The repository variant carries refresh, thread and attachment results; its linked flag still prevents write actions. Without a read, the view shows loading.
- `requested` and `settleRequest` carry the tab's pending request status and settlement. Only an unavailable result marked for fallback opens the browser and closes a requested tab. Unknown URLs show an explicit Open in browser action.
- `revalidate` and `followItems` expose the board revalidation and tracking-interest subscriptions; an invisible view follows no items. The caller supplies the relevant repository or tracker interest for the current item.
- `openTrackerItem`, `openExternal`, `sourceControl` and `now` are the owning view's routing, browser opener, source-control operations and minute ticker. The fallback browser opener only opens HTTP and HTTPS links. Without source-control operations the editable preview callbacks are unavailable.

## Dependencies and controls

- `reference-preview` draws the item and owns its controls, including the `-refresh` button test ID. Its named Refresh button activates the tracker refresh or the repository path; a linked result refreshes the read without refreshing through a write context.
- `source-board-actions`, `source-board-checks-dialog`, `source-board-meta-editors`, `source-board-reply`, `source-board-tracker-status` and `tracker-reply` supply the footer and editing controls, their keyboard and accessibility behavior, and the checks dialog.
- Retry and Open in browser are named buttons. Press, Enter and Space invoke the selected action once. They are absent during loading and replaced by the preview on success.
