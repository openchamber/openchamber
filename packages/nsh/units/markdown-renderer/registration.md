# Markdown renderer registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MarkdownRendererFixture } from "./fixtures/markdown-renderer";
  ["markdown-renderer", MarkdownRendererFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MarkdownRendererFixture } from "./markdown-renderer";
  ["markdown-renderer", MarkdownRendererFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/MarkdownRenderer.tsx": {
      "module": "src/ui/markdown-renderer.tsx",
      "exports": {
        "MarkdownRenderer": "MarkdownRenderer",
        "MarkdownContent": "MarkdownContent",
        "SimpleMarkdownRenderer": "SimpleMarkdownRenderer"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Markdown renderer | `components/chat/MarkdownRenderer.tsx` | `src/ui/markdown-renderer.tsx`: loads the Markdown implementation on demand and shows the blank, mobile text or caller fallback while it loads | Browser chunk retries and reload notices apply to web deployments; native import errors go to the enclosing boundary. The DOM quote-pending attribute has no native consumer. |
```

## Lifted props

- `loadMarkdownRendererModule`, from `components/chat/markdownRendererLoader.ts`. All 3 exports accept an optional loader. The default imports and shares the native implementation on demand.
- `isMobileSurfaceRuntime`, from `lib/runtimeSurface.ts`. The two exports that show mobile prose accept an optional override. By default they follow NSH's platform idiom.

## Needs from other units

- `markdown-renderer-impl` supplies `MarkdownRenderer`, `MarkdownContent` and `SimpleMarkdownRenderer`. It owns Markdown parsing, layout, and document interactions. Its React tests remain with that unit.

## Fixture notes

The React fixture uses React's static renderer to capture the original Suspense fallback, then mounts the warmed components for the ready states. Its `cold-load` and `cold-error` fixtures control the outer import; the successful path loads the real `MarkdownContent` and the failure reaches the enclosing boundary. The native fixtures expose the same controls and keep the renderer mounted while switching to the new source. The product wrapper itself has no interactive controls.
