# Markdown UI block

## Lifted props

| Prop | Source | Default |
|---|---|---|
| `purpose` | `components/chat/markdown/MarkdownPresentationContext.tsx`, `useMarkdownPresentation().purpose` | Reply renderer |
| `settledReply` | `components/chat/markdown/MarkdownPresentationContext.tsx`, `useMarkdownPresentation().settledReply` | `null` |
| `directory` | `components/chat/markdown/MarkdownPresentationContext.tsx`, `useMarkdownPresentation().directory` | Empty string passed to the reply renderer |
| `uiBlockComponent` | `components/chat/uiBlocks/useUiBlockComponent.ts`, result of `useUiBlockComponent()` | Show the source on image exports |
| `replyUiBlockComponent` | `components/chat/uiBlocks/useUiBlockComponent.ts`, result of `useReplyUiBlockComponent()` | Show the source in replies |

## Needs from other units

The harness uses `src/ui/ui-block.tsx` for `UiBlock` and `src/ui/reply-ui-block.tsx` for `ReplyUiBlock`. Both were pending at handoff.

The reference fixture serializes the real React block before preloading either renderer, so the fallback stays visible for layout capture. An unavailable renderer and one still loading draw the same source. The routing test supplies a renderer after mount and checks the arguments it receives. The disabled image-export button belongs to `UiBlock`; `MarkdownUiBlock` exposes no interactive control of its own.

## packages/nsh/harness/Harness.tsx

```tsx
import { MarkdownUiBlockFixture } from "./fixtures/markdown-ui-block";
  ["markdown-ui-block", MarkdownUiBlockFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { MarkdownUiBlockFixture } from "./markdown-ui-block";
  ["markdown-ui-block", MarkdownUiBlockFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/markdown/MarkdownUiBlock.tsx": {
      "module": "src/ui/markdown-ui-block.tsx",
      "exports": {
        "MarkdownUiBlock": "MarkdownUiBlock"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Markdown UI block | `packages/ui/src/components/chat/markdown/MarkdownUiBlock.tsx` | `src/ui/markdown-ui-block.tsx` | The host supplies the lazy renderer results and Markdown presentation values. The block shows its literal source while its selected renderer is unavailable. Parsing, controls and answers belong to the `UiBlock` and `ReplyUiBlock` units. |
```
