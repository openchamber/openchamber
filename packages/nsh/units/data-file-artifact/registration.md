# Data file artifact

## `packages/nsh/harness/Harness.tsx`

```tsx
import { DataFileArtifactFixture } from "./fixtures/data-file-artifact";
["data-file-artifact", DataFileArtifactFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { DataFileArtifactFixture } from "./data-file-artifact";
["data-file-artifact", DataFileArtifactFixture],
```

## `packages/nsh/ui-units.json`

```json
"components/views/files/previews/DataFileArtifact.tsx": {
  "module": "src/ui/data-file-artifact.tsx",
  "exports": {
    "DataFileArtifact": "DataFileArtifact"
  }
},
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Data file artifact | `views/files/previews/DataFileArtifact.tsx` | `src/ui/data-file-artifact.tsx` | The document adapter owns the worker, SQLite, and Parquet; the view owns selection, query controls and cancellation. |
```

## Lifted props

- `openDocument` (`src/host/data-documents.ts` in the app) replaces the unadmitted `documentClient` and `dataFiles` modules. The owner reads the selected file via `loadBytes`, uses the format indicated by its path, and resolves to a delimited/Parquet table or an open SQLite document. The SQLite handle owns the WAL flag, identifier quoting for `selectAll`, sorted query construction, the row cap, and release. The view passes ordered columns, sort, query and an abort signal. The binary fallback remains available when there is no adapter.
- `defaultQueryOpen` opens the query editor as part of the panel's initial state. The default matches React.

## Needs from other units

- `binary-artifact` handles the unreadable fallback and the caller's download action.
- `table-artifact` supplies `TableGrid`, including row counts, column behavior, the comment target, and the `onSort` callback for a capped result.
- The landed `Select` uses the native options array instead of the React `Select*` subcomponents. The `Textarea` uses its native minimum height and resize affordance; its enclosing view scopes the query keyboard shortcuts without needing the React DOM keydown handler.

The reference fixture passes actual CSV and SQLite bytes through the React component's existing loader. The `sqlite-truncated` case can be selected independently: it returns one more row than the cap. CSV and Parquet share the table rendering branch; CSV supplies that state in the fixture. The native query rejection and successful submission cases exercise the visible result, and the tests check table selection, submitted text, ordered column data, disabled running state, and database release when switching files.

No React test targets `DataFileArtifact.tsx`. The parser's existing tests remain with `delimitedText.ts`.
