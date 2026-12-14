# overview-view registration

### packages/nsh/harness/Harness.tsx

```ts
import { OverviewPageFixture } from "./fixtures/overview-view";
  ["overview-view", OverviewPageFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { OverviewPageFixture } from "./overview-view";
  ["overview-view", OverviewPageFixture],
```

### packages/nsh/src/ui/icons/names.json

```json
  "pages",
  "record-circle",
  "shield",
  "sparkling",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_pages from "./pages.svg";
import icon_record_circle from "./record-circle.svg";
import icon_shield from "./shield.svg";
import icon_sparkling from "./sparkling.svg";
  "pages": icon_pages,
  "record-circle": icon_record_circle,
  "shield": icon_shield,
  "sparkling": icon_sparkling,
```

### packages/nsh/ui-units.json

```json
    "components/overview/OverviewView.tsx": {
      "module": "src/ui/overview-view.tsx",
      "exports": {
        "OverviewPage": "OverviewPage",
        "OverviewView": "OverviewView"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| overview-view | `components/overview/OverviewView.tsx` | `src/ui/overview-view.tsx` | The page draws the `OverviewData` its owner derives (`useOverviewData`) and runs its own sections, counts, groups, the bulk confirmation dialog, `useConfirmDialog` for a risky removal, pending buttons and toasts. A count jumps to its section with `ViewRef.reveal`. Colors React writes as `var(--…)` styles are classes of the same tokens (`text-pr-merged`, `bg-status-error`); the tinted mark is `bg-status-warning/12` (every tinted mark is a warning). Received page times are read when the row draws (React ticks every minute). Not ported: the failed-removal toast's "delete without teardown" action (`deleteWithoutTeardownToast`, not admitted), `settleRunningOperatorChildren` before marking done (the owner's `markSessionsDone` runs it), the mouse event `openTrackerItem` takes for a modifier-click, smooth scrolling and `scroll-mt-4`. React's `OverviewView.test.tsx` intent: the summary counts, what waits first, the asked question, the received page row, Mark all done asks first; the port's test covers those with its own fixture data. |
```

## Lifted props

- `data`: `useOverviewData()` (`components/overview/useOverviewData`); absent, not ready (the loading line).
- `reviews`: `useOverviewReviewRequests()`.
- `askingRuns`: `useTriggeredRunsAskingYou()` with `openQuestionOf(run)?.question` and `openTriggeredRun(run)` (`lib/workflows/triggered`).
- `waitingPages`, `openReceivedPage`: `useReceivedPagesStore((state) => state.waitingForAnswer)` and `useOpenReceivedPage()`.
- `askedOf`: the first form or page title of `useGlobalBlockingRequestsStore((state) => state.bySession)`.
- `openTrackerItem`: `useOpenTrackerItem()` (`components/sourceBoard/openTrackerItem`).
- `revealPanelQuestion`: `revealPanelQuestion` (`lib/workflows/panel`).
- `markSessionsDone`: `settleRunningOperatorChildren` then `markOverviewSessionsDone` (`sync/operator-children-done`, `components/overview/overviewActions`); returns the sessions that failed. Absent, every session fails with a toast.
- `removeWorktree`: `removeOverviewWorktree` (`components/overview/overviewActions`). Absent, a removal fails with a toast.
- `isNothingLost`: `isNothingLost` (`lib/overview/overviewModel`, not admitted). Absent, every worktree counts as risky.
- `worktreeDisplayName`: `getWorktreeDisplayName` (`lib/worktrees/worktreeManager`). Absent, the path after the branch.
- `formatSessionCompactDateLabel`: `formatSessionCompactDateLabel` (`components/session/sidebar/utils`). Absent, no time.

## Needs from other units

- session-activity-indicator: `SessionActivityIndicator` (`state`, `tooltip`).
- session-activity-duration: `SessionActivityDuration` (`sessionId`, `running`).

## Variants

Every page in the fixture reads the same stores in React, so states that change the data are URL variants read by both fixtures (NSH `host.params.variant`, React `location.search`): `loading` (sessions still loading, no waiting page: the centered loading line), `loading-pages` (loading with the waiting page listed above the line), `calm` (only a session outside work and no waiting page: the calm line). React reaches them through `applySnapshot(..., "loading")` and the received pages store.

The bulk confirmation has test ids `overview-view-page-bulk`, `-cancel`, `-confirm` and `-left-out`; React's dialog is tagged by its buttons' labels.

Not reached by either fixture: the running, working (project groups, stalled, veto) and cleanup sections, review requests and asking workflow runs. React derives them from worktree, git, PR and workflow stores through `useOverviewData`, which the fixture would have to fill as a whole; NSH draws them from the lifted `data`.
