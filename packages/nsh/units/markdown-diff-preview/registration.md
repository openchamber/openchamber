# Markdown diff preview registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { MarkdownDiffPreviewFixture } from "./fixtures/markdown-diff-preview";
  ["markdown-diff-preview", MarkdownDiffPreviewFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MarkdownDiffPreviewFixture } from "./markdown-diff-preview";
  ["markdown-diff-preview", MarkdownDiffPreviewFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/markdown/MarkdownDiffPreview.tsx": {
      "module": "src/ui/markdown-diff-preview.tsx",
      "exports": {
        "MarkdownDiffPreview": "MarkdownDiffPreview"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Markdown diff preview | `packages/ui/src/components/chat/markdown/MarkdownDiffPreview.tsx` | `src/ui/markdown-diff-preview.tsx`: unified file previews and one plain fallback for the whole source | `toolDiffUtils` parsing stays with the caller until its module is admitted. Lazy loading, fence copy, and export belong to the outer Markdown renderer. |
```

## Lifted props

- `entries?: readonly DiffPatchEntry[]` carries the result of `getDiffPatchEntries` from `packages/ui/src/components/chat/message/parts/toolDiffUtils.ts`. The caller passes `getDiffPatchEntries(undefined, prepareMarkdownDiffPatch(source), path => path)` once the parser is available. `prepareMarkdownDiffPatch` only supplies the original component's hunk header for headerless snippets. `source` remains unchanged. With absent or empty entries, or any entry in `text` mode, the port shows the original source through `PlainDiffFallback`.

## Needs from other units

- `tool-part-diff-preview` supplies the default `ToolPartDiffPreview` export. Each entry passes its normalized `diff` and `diffViewMode="unified"`. That unit owns hunk rendering, theme and editor metrics, and its render-error fallback.

## Test scope

`MarkdownDiff.test.tsx` covers the preview through the full Markdown renderer. This unit's tests cover the named file, old and new lines, headerless snippet, multiple files in order, absence of file controls, and literal or capped fallback. The outer renderer owns the Proposal label, streaming and lazy loading, copy payloads, and export markup. This unit has no controls, key handlers, or independently reachable loading state.
