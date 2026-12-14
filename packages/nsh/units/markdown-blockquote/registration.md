## packages/nsh/harness/Harness.tsx

```tsx
import { MarkdownBlockquoteFixture } from "./fixtures/markdown-blockquote";
  ["markdown-blockquote", MarkdownBlockquoteFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MarkdownBlockquoteFixture } from "./markdown-blockquote";
  ["markdown-blockquote", MarkdownBlockquoteFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/markdown/MarkdownBlockquote.tsx": {
      "module": "src/ui/markdown-blockquote.tsx",
      "exports": {
        "MarkdownBlockquote": "MarkdownBlockquote"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "alert",
  "feedback",
  "lightbulb",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_alert from "./alert.svg";
import icon_feedback from "./feedback.svg";
import icon_lightbulb from "./lightbulb.svg";
  "alert": icon_alert,
  "feedback": icon_feedback,
  "lightbulb": icon_lightbulb,
```

## packages/nsh/DOCUMENTATION.md

```md
| Markdown blockquote | `packages/ui/src/components/chat/markdown/MarkdownBlockquote.tsx` | `src/ui/markdown-blockquote.tsx`: plain quotes and all five GitHub alert kinds with localized titles and logical gutters | `cite` and `data-oc-alert-title` are DOM metadata. Native automatic direction uses the quote text or its parsed node; callers with only opaque native children can set `dir`. |
```

## Lifted props

None. Alert kind validation and presentation use the admitted Markdown modules. Titles use the NSH translation runtime.

The quote has web blockquote semantics through `web.element`. NSH has no blockquote accessibility role on native platforms, so its text stays readable without adding an alert or a control.

The native component maps the renderer's direction, classes, style, alert attribute, and accessible label and visibility. Generic DOM attributes and browser event handlers do not pass through to the native view.

The Markdown renderer owns marker parsing, HTML sanitization, and serialization. The unit test covers the rendering boundary: recognized node kinds produce localized headings, quoted paragraphs keep their contents and formatting, and an attribute alone produces no heading.
