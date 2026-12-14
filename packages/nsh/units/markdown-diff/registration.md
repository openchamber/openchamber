## `packages/nsh/harness/Harness.tsx`

```tsx
import { MarkdownDiffFixture } from "./fixtures/markdown-diff";
  ["markdown-diff", MarkdownDiffFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MarkdownDiffFixture } from "./markdown-diff";
  ["markdown-diff", MarkdownDiffFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/markdown/MarkdownDiff.tsx": {
      "module": "src/ui/markdown-diff.tsx",
      "exports": {
        "MarkdownDiff": "MarkdownDiff"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| MarkdownDiff | `packages/ui/src/components/chat/markdown/MarkdownDiff.tsx` | `src/ui/markdown-diff.tsx` | Markdown DOM attributes and browser chunk recovery have no native counterpart. The proposal header, copy action, selection serialization and export path belong to MarkdownCode and its callers. |
```

## Lifted props

- `loadPreview` provides the on-demand preview load from `hooks/useOnDemandComponent.ts`. It resolves to the native preview component. By default, NSH loads `./markdown-diff-preview` only for complete patches within the preview budget. Pending and rejected loads show the original patch through `PlainDiffFallback`.

## Needs from other units

- `markdown-diff-preview` supplies its default export with `source: string`. For the shared fixture, its optional `testID` prefixes file wrappers as `${testID}-file-1`, `${testID}-file-2` and titles as `${testID}-file-1-title`, `${testID}-file-2-title`, using one-based patch order. When that component shows a plain fallback for malformed or empty source, its `testID` goes on the fallback.
- `plain-diff-fallback` supplies the existing native plain preview and the shared native size guard in `src/lib/tool-diff-preview-limit.ts`. The React Markdown container overrides the fallback's background, padding and corner radius through descendant CSS. Applying those overrides when the MarkdownCode port assembles the card requires a styling override in the plain fallback. This fixture compares the standalone body in both renderers.

The pending reference is the real React component's initial server render, before its loading effect runs. A rejected import has the same body and is exercised with a rejected load in the native behavior test. No control belongs to this unit. The React tests for copy, Markdown serialization and export exercise the enclosing MarkdownCode pipeline.
