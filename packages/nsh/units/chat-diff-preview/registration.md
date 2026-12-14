## `packages/nsh/harness/Harness.tsx`

```tsx
import { DiffPreviewFixture } from "./fixtures/chat-diff-preview";
  ["chat-diff-preview", DiffPreviewFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { DiffPreviewFixture } from "./chat-diff-preview";
  ["chat-diff-preview", DiffPreviewFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/DiffPreview.tsx": {
      "module": "src/ui/chat-diff-preview.tsx",
      "exports": {
        "DiffPreview": "DiffPreview",
        "WritePreview": "WritePreview"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Chat diff preview | `packages/ui/src/components/chat/DiffPreview.tsx` | `src/ui/chat-diff-preview.tsx`: `DiffPreview` and `WritePreview`, including native syntax runs and invisible loading lines | The host supplies highlighting results. The reference captures cold loading before effects run; with the highlighter available it shows the plain-text equivalent of the failure state. Carried lines are covered in the native behavior test. |
```

## Lifted props

- `highlighted` is the result of `@/components/code/useHighlightedLines`. The caller supplies a result for the current text and language. For `DiffPreview`, this is the parsed hunk contents joined by newlines, resolved using `getLanguageFromExtension(filePath || hunks[0]?.file)` from `@/lib/toolHelpers`. For `WritePreview` it is the write content and the language of `filePath`. Omit the result to show readable plain code, as when highlighting fails.
- `syntaxVars` is the result of `getMarkdownSyntaxVars(currentTheme)` from `@/components/chat/markdown/markdownSyntaxVars`, using the theme read from `@/contexts/useThemeSystem`. Native theme tokens supply the default palette. The native palette uses success and error for inserted and deleted syntax; pass `syntaxVars` to preserve a theme's dedicated diff syntax colors.

## Needs from other units

- `src/ui/tool-renderers.tsx` must export `parseDiffToUnified(diff)` with the React hunk and line shapes. W5 owns it.

## Fixture coverage

The previews contain no controls. The loading fixtures render the real React components to static markup before effects start the highlighter. The normal browser run loads the highlighter successfully. The native test supplies a failed result and a loading result with a carried line explicitly. There are no React tests beside `DiffPreview.tsx`.

The React component has hardcoded English headings. NSH uses existing catalog keys for the file and line labels. The RTL fixture includes Arabic file names and code and retains the reference's English heading labels.
