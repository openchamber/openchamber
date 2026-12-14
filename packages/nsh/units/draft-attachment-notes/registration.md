## packages/nsh/harness/Harness.tsx

```tsx
import { DraftAttachmentNotesFixture } from "./fixtures/draft-attachment-notes";
  ["draft-attachment-notes", DraftAttachmentNotesFixture],
  ["draft-attachment-notes-empty", DraftAttachmentNotesFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { DraftAttachmentNotesEmptyFixture, DraftAttachmentNotesFixture } from "./draft-attachment-notes";
  ["draft-attachment-notes", DraftAttachmentNotesFixture],
  ["draft-attachment-notes-empty", DraftAttachmentNotesEmptyFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/composer/ui/DraftAttachmentNotes.tsx": {
      "module": "src/ui/draft-attachment-notes.tsx",
      "exports": {
        "DraftAttachmentNotes": "DraftAttachmentNotes"
      }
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

```markdown
| Draft attachment notes | `packages/ui/src/components/chat/composer/ui/DraftAttachmentNotes.tsx` | `src/ui/draft-attachment-notes.tsx` | The selected draft's attachment notes come from the host. Native text lays out long file names with its own line breaking; the browser's `title` is a native hover hint. |
```

## Lifted props

- `notes` supplies the result of the React selectors for the active draft from `@/stores/useSessionDraftsStore` and `@/sync/session-ui-store`. The host supplies notes only for an open draft with an ID in the current runtime. An absent or empty list renders nothing.

## Needs from other units

None.

## Fixture states

The visible frames share the active draft and use the Arabic catalog. The empty fixture has its own registry entry because React's active draft and its notes come from singleton stores. Chromium draws `title` outside the fixture tree; the hover replay ends with the pointer on the size so both layout dumps capture the settled row.

The closed draft, missing draft ID, missing draft, stale runtime and uninitialized store are named states in both fixtures. The real React fixture changes the relevant stores, while NSH receives the absent result. The layout assertion requires every populated panel.
