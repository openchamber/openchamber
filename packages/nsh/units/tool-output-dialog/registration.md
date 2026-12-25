# tool-output-dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ToolOutputDialogFixture, ToolOutputDialogInputFixture, ToolOutputDialogEmptyFixture, ToolOutputDialogJsonFixture, ToolOutputDialogLongJsonFixture, ToolOutputDialogLongTextFixture, ToolOutputDialogImageFixture, ToolOutputDialogMermaidFixture } from "./fixtures/tool-output-dialog";
```

```tsx
  ["tool-output-dialog", ToolOutputDialogFixture],
  ["tool-output-dialog-input", ToolOutputDialogInputFixture],
  ["tool-output-dialog-empty", ToolOutputDialogEmptyFixture],
  ["tool-output-dialog-json", ToolOutputDialogJsonFixture],
  ["tool-output-dialog-long-json", ToolOutputDialogLongJsonFixture],
  ["tool-output-dialog-long-text", ToolOutputDialogLongTextFixture],
  ["tool-output-dialog-image", ToolOutputDialogImageFixture],
  ["tool-output-dialog-mermaid", ToolOutputDialogMermaidFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ToolOutputDialogFixture, ToolOutputDialogInputFixture, ToolOutputDialogEmptyFixture, ToolOutputDialogJsonFixture, ToolOutputDialogLongJsonFixture, ToolOutputDialogLongTextFixture, ToolOutputDialogImageFixture, ToolOutputDialogMermaidFixture } from "./tool-output-dialog";
```

```ts
  ["tool-output-dialog", ToolOutputDialogFixture],
  ["tool-output-dialog-input", ToolOutputDialogInputFixture],
  ["tool-output-dialog-empty", ToolOutputDialogEmptyFixture],
  ["tool-output-dialog-json", ToolOutputDialogJsonFixture],
  ["tool-output-dialog-long-json", ToolOutputDialogLongJsonFixture],
  ["tool-output-dialog-long-text", ToolOutputDialogLongTextFixture],
  ["tool-output-dialog-image", ToolOutputDialogImageFixture],
  ["tool-output-dialog-mermaid", ToolOutputDialogMermaidFixture],
```

One fixture per dialog kind, as `dialog` does: each opens one dialog over a 1024×720 frame.

## packages/nsh/ui-units.json

The codemod could not draft this module, so it wrote no entry; the entry is:

```json
    "components/chat/message/ToolOutputDialog.tsx": {
      "module": "src/ui/tool-output-dialog.tsx",
      "exports": {
        "default": "default"
      }
    },
```

The NSH module also exports it by name (`ToolOutputDialog`), which `generated-images` imports.

## packages/nsh/src/ui/icons/names.json

```json
  "download",
  "tools",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_download from "./download.svg";
import icon_tools from "./tools.svg";
```

```ts
  "download": icon_download,
  "tools": icon_tools,
```

The SVG files are committed.

## packages/nsh/DOCUMENTATION.md

```md
| Tool output dialog | `chat/message/ToolOutputDialog.tsx` | `src/ui/tool-output-dialog.tsx`: the output dialog (tool icon with the extension's presentation, title, the diff layout toggle, the call's input: a shell command, a subagent's task, a written file or the formatted input; the output by tool: grep, glob and web search renderers, markdown for subagents and reasoning, the read tool's lines with their numbers, a JSON tree, highlighted code, or "completed, no output"); the image preview (gallery with arrows and the arrow keys, mirrored right to left, download, close, the image fitted to the window); the Mermaid preview (source given, a data URL, a local file or an http URL, with loading, error and retry); the PDF preview | `@pierre/diffs` has no NSH counterpart: a diff is highlighted code in the `diff` language (no split view, no word-level marks) and the read tool's file is the line block, not Pierre's file view; the Mermaid dialog does not measure the diagram's aspect ratio (no SVG in NSH) and keeps the wide size; the PDF goes to `PdfArtifact` as its data URL (no blob URLs); the entry animation hooks (`useToolDialogEntry`, `useToolPreviewOverlayState`, `usePreviewDismissLayer`) are the dialog's own fade and Escape; the image `blob` and `lazy` have no counterpart in `StatusImage`; the image loader and the save (`imagePreviewSource`, `saveFile`) and `runtimeFetch` are lifted props; the untranslated labels React writes ("Command:", "Input:", "Task:") stay as React has them |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `downloadImage?: (item) => (() => Promise<void>) \| null` | `imageLoader(item)` of `components/chat/message/imagePreviewSource.ts` with `saveFile` of `parts/saveFile.ts`; `null` hides the download button, as React's missing loader does |
| `runtimeFetch?: (input, init?) => Promise<{ ok, status, text() }>` | `runtimeFetch` of `@/lib/runtime-fetch` for the Mermaid source (`/api/fs/raw` for a local file, the URL otherwise) |

## Needs from other units

- `tool-renderers`: `renderGrepOutput(content, isMobile)`, `renderGlobOutput(content, isMobile)`, `renderWebSearchOutput(content)` returning an NSH element or `null`; `parseReadToolOutput`, `tryParseJsonOutput`, `formatInputForDisplay` with React's signatures.
- `highlighted-code`: `HighlightedCode` with `language`, `code`, `wrap`, `testID` (React's `style` and `codeStyle` are its popup look).
- `virtualized-code-block`: `VirtualizedCodeBlock` with `lines`, `language`, `maxHeight`, and the `CodeLine` type.
- `markdown-renderer`: `SimpleMarkdownRenderer` with `content`, `singleTilde`, `variant`, `class`, `enableFileReferences`.
- `diff-view-toggle`: `DiffViewToggle` with `mode`, `onModeChange`, `class`.
- `tool-presentation`: `getToolIcon(toolName, presentation)` returning an NSH element.
- `file-type-icon`: `FileTypeIcon` with `filePath`, `class`.
- `pdf-artifact`: `PdfArtifact` with `src` (a data URL here), `name`, `sizeBytes`.
