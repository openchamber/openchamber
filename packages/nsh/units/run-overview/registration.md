# run-overview registration

### packages/nsh/src/ui/icons/names.json

```json
  "arrow-left",
  "inbox-archive",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_left from "./arrow-left.svg";
import icon_inbox_archive from "./inbox-archive.svg";
  "arrow-left": icon_arrow_left,
  "inbox-archive": icon_inbox_archive,
```

### packages/nsh/harness/Harness.tsx

```tsx
import { RunOverviewFixture } from "./fixtures/run-overview";
  ["run-overview", RunOverviewFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { RunOverviewFixture } from "./run-overview";
  ["run-overview", RunOverviewFixture],
```

### packages/nsh/ui-units.json

```json
    "components/multirun/RunOverview.tsx": {
      "module": "src/ui/run-overview.tsx",
      "exports": {
        "RunOverview": "RunOverview"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Run overview | `multirun/RunOverview.tsx` | `src/ui/run-overview.tsx`: the multi-run surface for `useUIStore`'s `runOverviewKey`: the missing-run state; the header (rename in place, lane and variant counts, worktrees or shared directory, status counts, auto-fusion, add a model with its effort, archive); the fused results one per row (React's `col-span-full`) and each variant's prompt caption and lane cards in a grid of 280 pt columns (one on a phone); the bottom bar (progress or waiting, fuse; keep's confirmation; fusion with judge model, effort, agent, mode and the sources count); a new fusion opens its chat | Every multi-run module (`lib/multirun/*` but `laneStatus`), the session status, blocking requests, unread state, global sessions, space model offer and remote catalog come in as one `data(runKey)` (Lifted props). The grid's `repeat(auto-fill,minmax(280px,1fr))` is measured columns. The prompt caption's overflow test measures the prompt's unwrapped width, laid out unseen, against the line's (React's `scrollWidth` against `clientWidth`). The `<form>` around the rename is the input's submit; Escape cancels it through `InputEscapeAction`. `console.error` on failures is not ported (the toasts stay). The reference fixture can only reach the missing-run state; the run itself is behavior-only (`host.params.behavior`) |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `data?: (runKey) => RunOverviewData` | `useMultiRun(runKey)` (`run`, `sessionById`), `useGlobalSessionStatusStore` (`activeSessionIds`), `useGlobalBlockingRequestsStore` (`blockingOf`), `useLaneSummaries` (`summaries`), `useVariantPrompts`/`loadLaneFirstPrompt` (`variantPrompts`), the project roots with `traitsOf` (`worktreeOf`), `isSessionUnread` (`unread`), `multiRunVariantLabel` (`variantLabel`), `fusionModeFor` (`fusionMode`), `RUN_LAUNCHER_ID` (`autoFusionHere`), `resolveFusionJudge(...).modelName` (`autoFusionModelName`), the space model offer and the current model (`defaultJudge`), the space target and `refuseSpaceModel` (`spaceTarget`, `refuseModel`), and the actions `keepRunMember`, `startRunFusion` with `resolveFusionJudge`, `NoFusionOutputsError`, `addLaneToRun`, `renameRun`, `detachFromRun`, `archiveSessions`, `archiveRun` | Nothing is drawn |
| `data.keep?`, `data.addLane?` | Optional: absent, the lane cards offer no Keep and the header no Add model (an importer leaves them out where `keepRunMember` or `addLaneToRun` cannot run whole) | Keep and Add model are not offered |

## Needs from other units

- run-lane-card, model-multi-select (also `generateInstanceId` and the `ModelSelectionWithId` type), model-effort-menu, multirun-agent-selector (`AgentSelector`), lane-status-icon: React's props; `RunLaneCard` also takes `testID`.
