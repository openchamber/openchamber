# project-notes-todo-panel registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ProjectNotesTodoPanelFixture } from "./fixtures/project-notes-todo-panel";
  ["project-notes-todo-panel", ProjectNotesTodoPanelFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ProjectNotesTodoPanelFixture } from "./project-notes-todo-panel";
  ["project-notes-todo-panel", ProjectNotesTodoPanelFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/project-context/ProjectNotesTodoPanel.tsx": {
      "module": "src/ui/project-notes-todo-panel.tsx",
      "exports": { "ProjectNotesTodoPanel": "ProjectNotesTodoPanel" }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "brain-4",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_brain_4 from "./brain-4.svg";
  "brain-4": icon_brain_4,
```

## packages/nsh/DOCUMENTATION.md

```md
| ProjectNotesTodoPanel | `components/session/project-context/ProjectNotesTodoPanel.tsx` | `src/ui/project-notes-todo-panel.tsx`: responsive knowledge toolbar, section counters, search and automatic tab following, entry and saved-plan navigation, note/todo/plan/memory sections and todo send dialog | The host supplies observed project data and persistence, pending deletes, pins, memories and send state. The scroll ref restores the row's list offset; the host provides that row's focus target. |
```

## Lifted props

- `contextEntry`, `observe`, and `saveTodos` stand for the project context store and its observation lifecycle. The host retains stale snapshots and applies updates scoped to the project.
- `globalMemory`, `projectMemory` and `memoryDisabledByServer` come from agent memory. Feature visibility, viewed badges and tab selection are read from the shared UI store.
- `isPendingDelete`, `pinnedNoteIds`, `pinnedPlanIds`, and `toggleSessionPin` are the pending-delete and session pin hook results.
- `send` is the result of `useProjectTodoSend` configured with the current execution directory, worktree support and completion callback.
- `inPanelHeader` is the placement result of `useInContextPanelHeader`. `focusEntry` focuses the card with the returned section and ID after the scroll position is restored.

## Needs from other units

- `notes-section`, `todos-section`, `plans-section`, `memory-section`, `knowledge-search-bar`, `knowledge-entry-view`, `knowledge-split`, `todo-send-dialog`, `context-panel-header-slot` and `plan-view` provide the nested controls, editor state, header slot and split layout. The search field needs its input test ID; note and memory rows need a focus target to restore when returning from an entry.

## React tests mapped

`ProjectNotesTodoPanel.test.tsx`: peer changes are exercised via the delivered snapshot (including peer-created and edited notes); hidden/visible observation, stale snapshot retention, and search/filter/reset have native assertions. The panel preserves the todo change payload, the entry return position and the selected project when calling host services.

The note autosave/draft ordering tests and the network read coalescing, offline, and reconnect tests are not yet mirrored in the native fixture: the respective NotesSection editor and project-context observer adapters must provide those seams. The fixture currently exercises the panel's side of those boundaries.
