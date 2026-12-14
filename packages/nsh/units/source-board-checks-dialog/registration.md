# source-board-checks-dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SourceBoardChecksDialogFixture } from "./fixtures/source-board-checks-dialog";
  ["source-board-checks-dialog", SourceBoardChecksDialogFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SourceBoardChecksDialogFixture } from "./source-board-checks-dialog";
  ["source-board-checks-dialog", SourceBoardChecksDialogFixture],
```

## packages/nsh/ui-units.json

```json
    "components/sourceBoard/SourceBoardChecksDialog.tsx": {
      "module": "src/ui/source-board-checks-dialog.tsx",
      "exports": { "SourceBoardChecksDialog": "SourceBoardChecksDialog" }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "attachment-2",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_attachment_2 from "./attachment-2.svg";
  "attachment-2": icon_attachment_2,
```

## packages/nsh/DOCUMENTATION.md

```md
| SourceBoardChecksDialog | `components/sourceBoard/SourceBoardChecksDialog.tsx` | `src/ui/source-board-checks-dialog.tsx`: CI summary, check details, failed-check attachment and periodic refresh while pending or incomplete | Context reads and provider metadata come from the host. The unit owns its disclosures and 35-second schedule, and supports an alternate scheduler for deterministic fixtures. |
```

## Lifted props

- `descriptor` comes from the source-control provider registry.
- `entry` is the project/account/repository-scoped context cache entry; `ensure` reads through its owner with the original `includeCIDetails`, `project` and `force` arguments.
- `scheduleRefresh` defaults to the native timer and returns a disposer. Fixture keyboards advance the real component's refresh callback on both sides.

## Needs from other units

- `ChecksSummaryLine` from `reference-preview` renders the original summary.
- `CheckRunList` from `check-run-list` accepts the same expansion object using native observable sets and the same timestamp formatter.

## React tests mapped

`SourceBoardChecksDialog.test.tsx`: the running-to-passed case keeps both rows and stops the timer; incomplete-to-passed keeps its timer until the full response; an authoritative null shows incomplete without a loading spinner; statuses-only lists the status. The native tests also assert the exact refresh request and failed-check attachment payload.
