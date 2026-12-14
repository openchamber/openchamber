# TableArtifact registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { TableArtifactFixture } from "./fixtures/table-artifact";
```

```tsx
  ["table-artifact", TableArtifactFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { TableArtifactFixture } from "./table-artifact";
```

```tsx
  ["table-artifact", TableArtifactFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/files/previews/TableArtifact.tsx": {
      "module": "src/ui/table-artifact.tsx",
      "exports": {
        "TableArtifact": "TableArtifact",
        "TableGrid": "TableGrid"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| `TableArtifact`, `TableGrid` | `packages/ui/src/components/views/files/previews/TableArtifact.tsx` | `src/ui/table-artifact.tsx` | Native DataTable owns the scrollable row and column window. Pinned rows stay first in filtering and sorting, but DataTable has no vertically fixed body rows. Column width and cell computations are supplied by the caller. |
```

## Lifted props

- `cells` carries `sortedRowOrder`, `cellParts`, `selectionSummary`, `fromTsv`, and `toTsv` from `tableCells.ts`, `chartProgram` from `tableChart.ts`, and the sorted value list from the React grid's `ColumnValueItems`. Native QuickJS has no `Intl.Collator`. The product unit does not approximate numeric collation, link recognition, range statistics, charts, or TSV quoting when their helper is missing.
- `widthMemory` carries `loadColumnWidths` and `saveColumnWidths` from `lib/columnWidthMemory.ts`. Without it the grid starts at the measured column widths and stores changes for this mount.
- `openExternalUrl` carries the host's validated link opener from `lib/url.ts`.
- `commentDraft` carries the draft target from `hooks/useComposerAddress.ts`, the write from `stores/useInlineCommentDraftStore.ts` and the focus callback from `components/chat/composer/editor/dom.ts`. The quote editor opens without a target, as in React with no chat draft target.

## Needs from other units

- `ui-block` displays the selection chart, and `quote-comment-menu` owns the quote editor and draft submission.
- Native DataTable needs vertically fixed rows for spreadsheet headings and a way to place a quote popup against the visible selection rectangle. Today it scrolls pinned rows and the menu anchor uses the grid frame.
- Resize uses the landed `column-resize-handle` focus and accessibility contract. Its native role is `adjustable`; React exposes an unfocusable vertical `separator`.

## React test coverage

| React test | Native assertion |
| --- | --- |
| Undo after a different cell changes on disk | Undo and redo produce the exact edited CSV while retaining the new stock. |
| Undo after the same cell changes on disk | Both history actions keep the newly written price and stock. |
| Undo and redo without a disk change | Both edits walk back to the original quoted CRLF bytes and forward again. |
| Clear a rectangular range | The clear is one content change. A disk change inside the rectangle survives undo and redo. |
| Bulk paste into two differently sized tables | Both 250- and 1,000-row inputs produce exactly the widened and extended CSV in one content change. The React wall-clock ratio needs a native runtime measurement. |
