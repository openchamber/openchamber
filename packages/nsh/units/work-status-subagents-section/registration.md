# work-status-subagents-section registration

## packages/nsh/harness/Harness.tsx

```tsx
import { WorkStatusSubagentsSectionFixture } from "./fixtures/work-status-subagents-section";
```

```tsx
  ["work-status-subagents-section", WorkStatusSubagentsSectionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkStatusSubagentsSectionFixture } from "./work-status-subagents-section";
```

```ts
  ["work-status-subagents-section", WorkStatusSubagentsSectionFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/work-status/WorkStatusSubagentsSection.tsx": {
      "module": "src/ui/work-status-subagents-section.tsx",
      "exports": {
        "WorkStatusSubagentsSection": "WorkStatusSubagentsSection"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

No new icons.

## packages/nsh/DOCUMENTATION.md

```md
| Work status subagents | `chat/work-status/WorkStatusSubagentsSection.tsx` | `src/ui/work-status-subagents-section.tsx`: the Subagents section of the work status card, absent and reported absent without children, expanded when children first appear, its summary (running among all, or the count), the button that opens the Subagents panel (not on a phone), one row per child opening it, untitled children named Subagent | The rows (`useSubagentRows`: children, statuses, blockers, reports, costs), the panel (`subagents/panel`), opening a child (`useOpenChildSession`) and `PresenceContext` are lifted props; `isVSCodeRuntime` has no counterpart (NSH is never the VS Code webview) |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `rows?: SubagentRow[]` | `useSubagentRows(sessionId, directory)` of `components/chat/work-status/useSubagentRows.ts`, already ordered |
| `openSubagentsPanel?: (directory) => void` | `openSubagentsPanel` of `components/chat/subagents/panel.ts` |
| `openChildSession?: (childId, label, childDirectory?) => void` | `useOpenChildSession(directory)` of `components/chat/work-status/useOpenChildSession.ts` |
| `onPresence?: (id, present) => void` | `PresenceContext` (`useReportWorkStatusPresence`) |

## React tests

`WorkStatusSubagentsSection.test.tsx` tests `useSubagentRows`' derivation (status icons, failed versus done, blockers ahead of the timer, ordering, children from other folders, cache seeds, unknown status): that derivation is the lifted `rows`, so NSH checks what the section does with given rows: the summary, the order it keeps, the untitled name, presence and the panel button.

## Needs from other units

- `work-status-primitives`: `WorkStatusCollapsibleSection` with React's `id`, `title`, `icon`, `defaultExpanded`, `summary` (a string here), `titleAction`, children, and `testID`.
- `subagent-status-row`: `SubagentStatusRow` with React's `row`, `directory`, `onClick`, `ariaLabel`.

## Fixture notes

Each state has its own parent session; the React fixture seeds all parents and children into the directory's sync store with their `session_status` (busy, idle) and the global observed outcome (failed), so React's own derivation gives the rows NSH gets as props.
