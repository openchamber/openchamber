# notes-section registration

## packages/nsh/harness/Harness.tsx

```
import { NotesSectionFixture } from "./fixtures/notes-section";
  ["notes-section", NotesSectionFixture],
  ["notes-section-empty", NotesSectionFixture],
  ["notes-section-disabled", NotesSectionFixture],
  ["notes-section-filtered", NotesSectionFixture],
  ["notes-section-no-results", NotesSectionFixture],
  ["notes-section-detail", NotesSectionFixture],
  ["notes-section-vanished", NotesSectionFixture],
  ["notes-section-split", NotesSectionFixture],
  ["notes-section-split-empty-detail", NotesSectionFixture],
  ["notes-section-narrow", NotesSectionFixture],
  ["notes-section-rtl", NotesSectionFixture],
  ["notes-section-uk", NotesSectionFixture],
  ["notes-section-add-failure", NotesSectionFixture],
  ["notes-section-save-failure", NotesSectionFixture],
  ["notes-section-pin-failure", NotesSectionFixture],
  ["notes-section-delete-failure", NotesSectionFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { NotesSectionFixture } from "./notes-section";
  ["notes-section", NotesSectionFixture],
  ["notes-section-empty", NotesSectionFixture],
  ["notes-section-disabled", NotesSectionFixture],
  ["notes-section-filtered", NotesSectionFixture],
  ["notes-section-no-results", NotesSectionFixture],
  ["notes-section-detail", NotesSectionFixture],
  ["notes-section-vanished", NotesSectionFixture],
  ["notes-section-split", NotesSectionFixture],
  ["notes-section-split-empty-detail", NotesSectionFixture],
  ["notes-section-narrow", NotesSectionFixture],
  ["notes-section-rtl", NotesSectionFixture],
  ["notes-section-uk", NotesSectionFixture],
  ["notes-section-add-failure", NotesSectionFixture],
  ["notes-section-save-failure", NotesSectionFixture],
  ["notes-section-pin-failure", NotesSectionFixture],
  ["notes-section-delete-failure", NotesSectionFixture],
```

## packages/nsh/ui-units.json

```
    "components/chat/ErrorResponseDetails.tsx": {
      "module": "src/ui/error-response-details.tsx",
      "exports": {
        "ErrorResponseDetails": "ErrorResponseDetails"
      }
    },
    "components/chat/LongErrorText.tsx": {
      "module": "src/ui/long-error-text.tsx",
      "exports": {
        "LongErrorText": "LongErrorText"
      }
    },
    "components/chat/message/parts/PlainDiffFallback.tsx": {
      "module": "src/ui/plain-diff-fallback.tsx",
      "exports": {
        "PlainDiffFallback": "PlainDiffFallback"
      }
    },
    "components/chat/message/parts/toolRow/ToolScrollableSection.tsx": {
      "module": "src/ui/tool-scrollable-section.tsx",
      "exports": {
        "ToolScrollableSection": "ToolScrollableSection"
      }
    },
    "components/session/project-context/NotesSection.tsx": {
      "module": "src/ui/notes-section.tsx",
      "exports": {
        "NotesSection": "NotesSection"
      }
    },
    "components/views/git/ChangedPathLabel.tsx": {
      "module": "src/ui/changed-path-label.tsx",
      "exports": {
        "ChangedPathLabel": "ChangedPathLabel"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```
  "pushpin-2-fill",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_pushpin_2_fill from "./pushpin-2-fill.svg";
  "pushpin-2-fill": icon_pushpin_2_fill,
```

## packages/nsh/DOCUMENTATION.md

```md
| Notes section | `session/project-context/NotesSection.tsx` | `src/ui/notes-section.tsx`: filtered cards with Markdown previews and source metadata, pinned state, single and split detail, a debounced note editor, pending deletes and Undo | The host supplies mutations and error reads, the pending-delete scheduler and keys, title extraction, and session navigation. Date formatting uses Native Shell's Intl implementation. The native editor loads as part of the ported unit; the React lazy editor has no visible loading UI. |
```

## Lifted props

- `createNote`, `saveNoteBody`, `deleteNote`, `getProjectError` correspond to the same operations and entry error on `useProjectContextStore`.
- `pendingDeletes`, `scheduleDelete` correspond to `usePendingKnowledgeDeletes` and `scheduleKnowledgeDelete`. The key uses the admitted project path ID and the note ID, so deletion stays scoped to the owner after navigation.
- `openSessionLink(sessionId, messageId)` owns routing to the source message.
- `splitTitle` supplies `splitNoteTitle`'s title and remaining Markdown. Without it the card uses the note body as the title.
- `maxLength` defaults to the React limit of 3000 characters.

## Needs from other units

- `knowledge-entry-view`: Escape closes the focused note, and the back control uses the supplied label and `${testID}-back`.
- `markdown-renderer`: `SimpleMarkdownRenderer` with file references disabled. Nested links need their own press target, so a link opens without opening the enclosing card.
- `knowledge-split`, `knowledge-card`, `knowledge-composer`, `knowledge-actions`, and `note-editor` supply the corresponding React components.

## React test mapping

`ProjectNotesTodoPanel.test.tsx` covers notes alongside todos, the search header, scroll restoration, and project transitions. This unit's tests check filtering, draft restoration, the exact autosave payload on leaving, retry after failed autosave, source navigation and pin arguments, and disappearance of a deleted or missing note. Scroll restoration and search toggle stay owned by the panel. Formatting and edit-length assertions stay with `note-editor`; the delete scheduler's own timer and undo contract remain with the host scheduler.
