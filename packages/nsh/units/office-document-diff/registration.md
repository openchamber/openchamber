## `packages/nsh/harness/Harness.tsx`

```tsx
import { OfficeDocumentDiffFixture } from "./fixtures/office-document-diff";
  ["office-document-diff", OfficeDocumentDiffFixture],
  ["office-document-diff-truncated", OfficeDocumentDiffFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { OfficeDocumentDiffFixture } from "./office-document-diff";
  ["office-document-diff", OfficeDocumentDiffFixture],
  ["office-document-diff-truncated", OfficeDocumentDiffFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/files/OfficeDocumentDiff.tsx": {
      "module": "src/ui/office-document-diff.tsx",
      "exports": {
        "OfficeDocumentDiff": "OfficeDocumentDiff"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Office document diff | `views/files/OfficeDocumentDiff.tsx` | `src/ui/office-document-diff.tsx`: loading, failure, unchanged documents, extracted text and workbook changes with a 2,000-cell limit per sheet | The comparison worker runs outside the unit and supplies `comparison`. The native table uses estimated monospaced column widths. Loading uses a named polite live region because NSH has no `status` role. |
```

## Lifted props

- `comparison?: OfficeDocumentComparison` carries the resolved `workbook.diff` value from `components/views/files/previews/documentClient.ts`, or its pending or failed state. The caller supplies the comparison for the current three input props. Two absent workbook versions produce the empty comparison; workbook bytes without a supplied worker result show comparison failed. The same prop accepts a completed text comparison if the host extracts text itself. This covers larger deflated entries that need an archive worker in `sync/document-attachments.ts`. The unit uses that admitted module directly for text comparisons without a supplied result.

## Fixtures

The regular gallery covers the document and workbook states in Spanish, with a narrow scrolling frame and a right-to-left frame. The React fixture suspends the array-buffer read of one named file so the actual delayed loading indicator stays visible. Both registries have a second fixture entry, `office-document-diff-truncated`, for the 2,001-cell workbook. Its viewport opens at the end so the last shown cell and the count are visible without putting 2,000 rows into the regular gallery capture.

The only focusable element owned by this unit is a workbook viewport that scrolls horizontally. Tab focuses the overflowing viewport, and Left and Right scroll it. Its contents expose table, row group, row, column-header and cell roles. There are no buttons or disabled states. `OfficeDocumentDiff.tsx` has no neighboring React component tests.
