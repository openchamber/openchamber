# Form markdown registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { FormMarkdownFixture } from "./fixtures/form-markdown";
  ["form-markdown", FormMarkdownFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { FormMarkdownFixture } from "./form-markdown";
  ["form-markdown", FormMarkdownFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/FormMarkdown.tsx": {
      "module": "src/ui/form-markdown.tsx",
      "exports": {
        "FormMarkdown": "FormMarkdown"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Form markdown | `chat/FormMarkdown.tsx` | `src/ui/form-markdown.tsx`: tool Markdown with single tildes kept literal and verbatim text while the renderer loads | The DOM quote-pending attribute has no native counterpart. The markdown-renderer unit owns loading and the parsed Markdown controls. |
```

## Lifted props

None. `FormMarkdown` takes only the content, size and classes its callers already supply.

## Needs from other units

`markdown-renderer` supplies `SimpleMarkdownRenderer` with `content`, `singleTilde`, `variant`, `className` and `fallbackContent`. It owns the switch from loading text to parsed Markdown and any controls in the parsed content.

The standalone React renderer puts `form-markdown` and `markdown-content markdown-tool` on the same element. The descendant override does not match that element, so loaded prose is 12.5 px with a 20 px line height in both sizes. The pending text uses 12.5/18 for `meta` and 12/17 for `micro`. The React fixture captures its real cold Suspense fallback with `renderToStaticMarkup` before awaiting the renderer. The NSH fixture mounts the fallback passed to `SimpleMarkdownRenderer`, so it can keep the pending states visible alongside the loaded states.
