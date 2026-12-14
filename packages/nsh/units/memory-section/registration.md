# memory-section registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MemorySectionFixture } from "./fixtures/memory-section";
```

```tsx
  ["memory-section", MemorySectionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MemorySectionFixture } from "./memory-section";
```

```ts
  ["memory-section", MemorySectionFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/project-context/MemorySection.tsx": {
      "module": "src/ui/memory-section.tsx",
      "exports": {
        "MemorySection": "MemorySection"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "brush",
  "moon",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_brush from "./brush.svg";
import icon_moon from "./moon.svg";
```

```ts
  "brush": icon_brush,
  "moon": icon_moon,
```

The SVG files are committed.

## packages/nsh/DOCUMENTATION.md

```md
| Memory section | `session/project-context/MemorySection.tsx` | `src/ui/memory-section.tsx`: project and global memory with counts (falling back to the scope that has entries until the user picks one, following a query to the scope that matches), the new and changed badges against the last view (marked viewed when the scope is left), cards with delete, the open memory with its title and body edited in place and saved when they lose focus (an empty field restores the stored text), the last tidy run with its counts and undo, the memories it moved to docs with the move action, Tidy, the empty, no-project, unavailable and no-match texts, the split layout with its empty hint | The memory store (`useAgentMemoryStore`, the project's entries and dream already selected for this project), the pending deletes with their undo toast (`pendingKnowledgeDeletes`), `startMemoryTidy` / `startMemoryToDocs` (`memoryTidy.ts`) and the length limits (`agentMemoryApi`) are lifted props; without `scheduleDelete` a delete runs at once. The emoji picker in the body (`useEmojiPicker`) and its attached overlay scrollbar are not ported: the body is NSH's multiline input with its own scrolling |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `memory?: { global, project, globalFailed, projectFailed, tidyReady, error, dream }` | `useAgentMemoryStore` of `@/stores/useAgentMemoryStore`: `project` is `selectProjectMemoryForPath(state, projectPath)`, `dream.project` only when the store's `projectPath` is this one, `tidyReady` is `MemoryTidyButton`'s `ready` selector |
| `deleteEntry?`, `saveEntry?`, `undoDream?` | the store's `deleteEntry`, `saveEntry`, `undoDream` |
| `isPendingDelete?: (scope, id) => boolean` | `usePendingKnowledgeDeletes().has(memoryDeleteKey(scope, id))` of `pendingKnowledgeDeletes.ts` |
| `scheduleDelete?: (request) => void` | `scheduleKnowledgeDelete({ key: memoryDeleteKey(scope, id), message, undoLabel, run, onFailure })` |
| `startMemoryTidy?`, `startMemoryToDocs?` | the functions of `components/session/project-context/memoryTidy.ts` |
| `titleMaxLength?`, `bodyMaxLength?` | `AGENT_MEMORY_TITLE_MAX_LENGTH` (120) and `AGENT_MEMORY_BODY_MAX_LENGTH` (2000) of `@/lib/agentMemoryApi` |

## Needs from other units

- `knowledge-card`: `KnowledgeCard` with React's `entryId`, `selected`, `onOpen`, `label`, `header`, `actions`, `menuItems`, `footer`, children and `testID`.
- `knowledge-entry-view`: `KnowledgeEntryView` with React's `backLabel`, `showBack`, `meta`, `actions`, `onClose`, children and `testID`.
- `knowledge-split`: `KnowledgeSplit` with React's `list`, `detail`, `emptyLabel`.
- `knowledge-actions`: `KnowledgeMenu` with React's `items`, `alwaysVisible`, and the `KnowledgeMenuItem` type.

## Fixture notes

React reads one memory store: its fixture fills it for `/workspace/openchamber` (three project memories, one global, a finished tidy run that moved one memory to docs) and sets the last view so the badges differ; NSH gets the same data per state as props, with the project's part only for that path.
