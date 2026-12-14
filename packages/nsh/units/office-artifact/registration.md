# office-artifact registration

## packages/nsh/harness/Harness.tsx

```
import { OfficeArtifactFixture } from "./fixtures/office-artifact";
  ["office-artifact", OfficeArtifactFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { OfficeArtifactFixture } from "./office-artifact";
  ["office-artifact", OfficeArtifactFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/files/previews/OfficeArtifact.tsx": {
      "module": "src/ui/office-artifact.tsx",
      "exports": {
        "OfficeArtifact": "OfficeArtifact"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| OfficeArtifact | `components/views/files/previews/OfficeArtifact.tsx` | `src/ui/office-artifact.tsx` | Office pages use the renderer's HTML as `srcdoc` in an opaque-origin sandbox inside a native WebView with external navigation denied. Typed messages forward selection and validated external links. Workbook reads, edits, undo, redo and structure changes use the supplied workbook session. Saving re-reads the same path and refuses an overwrite if bytes changed on disk. |
```

## Lifted props

- `readPreview`: the result of the Office renderer. Host code supplies the existing sanitized `officeFrameDocument` output or a workbook session with the `WorkbookBook` method contract. Unavailable or unreadable files retain the download action.
- `patchSheetView`: the `documentClient` view-patching operation, used for immediate keystroke feedback and incremental cell updates. When absent, successful edits reload the sheet view through the workbook.
- `openExternalUrl`: host external-opening action. The document message is decoded and only its HTTP, HTTPS, or mail link can be passed to the host.
- `quoteComment`, `table`: host state and actions of the two existing dependencies, including the quote target and comment writer.

## Needs from other units

- `table-artifact`: `TableGrid` with its existing editing, links, comment, status and seen-cell props.
- `binary-artifact`: `BinaryArtifact` receives the readable fallback title and the original download element.
- `quote-comment-menu`: `QuoteCommentMenu` receives the native frame selection coordinates and retains a dirty comment.

The document renderer supplies a nonce-protected, sanitized page using a parent message origin compatible with the native preview. The port keeps the opaque iframe and drops network navigation in the outer view. Live WebView rendering, the script-message bridge and selection have not been exercised; file rendering must stay behind the native host's Office renderer integration.

## React tests mapped

- The sandbox test inspects the actual iframe source built by the port and requires the opaque-origin sandbox, quoted attribute encoding and default-deny policy. The page test asserts the slide count.
- The workbook test checks column letters, row labels and the displayed data-column count.
- The parse-error test checks the unreadable explanation and the existing action. The read-error test presses the named Retry button, asserts a second read, and waits for the document.

