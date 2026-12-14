# Markdown registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MarkdownContentFixture } from "./fixtures/markdown";
  ["markdown", MarkdownContentFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MarkdownContentFixture } from "./markdown";
  ["markdown", MarkdownContentFixture],
```

## packages/nsh/ui-units.json

```json
    "share-document/shims/markdown.tsx": {
      "module": "src/ui/markdown.tsx",
      "exports": {
        "MarkdownContent": "MarkdownContent"
      }
    }

    "src/ui/markdown.tsx#MarkdownContent": {
      "className": {
        "to": "className",
        "classes": true
      }
    }
```

## packages/nsh/DOCUMENTATION.md

```md
| MarkdownContent | `share-document/shims/markdown.tsx` | `src/ui/markdown.tsx`: static Markdown with strict GFM tildes, selectable prose, read-only tasks and native link and disclosure controls | The DOM marker is browser-only. Native document nodes replace Streamdown's sanitized HTML, so the exact HTML allowlist and footnote styling differ. Embedded raster images are supported; blocked images show alt text. Link activation is reported without navigation. |
```

## Lifted props

- `parsedMarkdown?: TextViewDocument` carries the static document structure that `streamdown` computes from `remarkPluginsWithoutSingleTilde` in `components/chat/markdown/streamdownGfm.ts`. Given only `content`, the component uses NSH's static Markdown parser with single-tilde strikethrough suppressed.
- `onLinkPress?: (href: string) => void` is an optional host event for link activation. The default opens nothing, as in the shared page's sandbox.

## Renderer differences

- The native renderer has no `data-markdown-content` DOM attribute. The fixture labels the native root with the unit's test ID.
- The native parser handles supported HTML as document nodes. It does not duplicate Streamdown's DOM sanitizer, apply author-provided HTML styles, or resolve browser-local image URLs.
- Line numbers and list markers use native text. Footnote bodies and back references use `TextView`'s native layout.
