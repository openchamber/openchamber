# markdown-renderer-impl registration

### packages/nsh/harness/Harness.tsx

```tsx
import { MarkdownRendererImplFixture } from "./fixtures/markdown-renderer-impl";
  ["markdown-renderer-impl", MarkdownRendererImplFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { MarkdownRendererImplFixture } from "./markdown-renderer-impl";
  ["markdown-renderer-impl", MarkdownRendererImplFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/MarkdownRendererImpl.tsx": {
      "module": "src/ui/markdown-renderer-impl.tsx",
      "exports": {
        "MarkdownContent": "MarkdownContent",
        "MarkdownRenderer": "MarkdownRenderer",
        "SimpleMarkdownRenderer": "SimpleMarkdownRenderer"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Markdown renderer | `chat/MarkdownRendererImpl.tsx` | `src/ui/markdown-renderer-impl.tsx`: `MarkdownContent`, `MarkdownRenderer`, `SimpleMarkdownRenderer` on NSH's native `TextView` (CommonMark and GitHub's tables, task lists, alerts, formulas, HTML when allowed, `streaming` for unclosed syntax), styled per part from React's `.markdown-content` CSS (14/23 prose in `markdown-prose`, 10.4 pt block rhythm, Streamdown's heading sizes, inline code chip, quote edge, alert colors; `tool` and `reasoning` at the meta size, reasoning dimmed); `mermaid`, `openui-lang` and `svg` fences are custom nodes drawn by `MarkdownMermaid`, `MarkdownUiBlock`, `MarkdownSvg`; a render failure falls back to the plain text; only invisible text draws an empty document | Media follows React's `MarkdownMedia` through `renderImage` and `markdown-media-owner.ts`; React's `MarkdownParagraph` cases are custom blocks of the document `TextView.parse` gives, passed as `document` only when one occurs: a settled reply's paragraph of several images is a wrapping row whose images share a height once all drew, a document's bare video URL paragraph plays (`isBareVideoUrl`). A document image with `srcset` or in a `<picture>` (with `patches/nsh-text-view-image-sources.patch`) draws the candidate a browser would: the first `<source>` whose `media` (`prefers-color-scheme` from `documentAssets.colorScheme` or the app's, `min-width`/`max-width` against the document's width) and `type` match, else `srcset` with `src` as 1x, at the screen's `pixelRatio()`. A failed video retries once per 10 s as React's (a local one resolved again, a remote runtime URL through the host's `refreshRemoteVideo`), resuming where it played. Other Streamdown HAST components (`markdownComponents`: `MarkdownLink`, `MarkdownCode`, `MarkdownTable`, `MarkdownBlockquote`) do not apply: `TextView` draws those parts itself, so the code block's copy, wrap and reply-command buttons, table expansion and export, guest links, repository references and emoji shortcodes are not drawn (their remark plugins have no `TextView` counterpart). `WindowedMarkdownBlock` (`windowed`) is not used: `TextView` updates only the blocks that changed. `MarkdownMediaProvider`, `MarkdownPresentationContext` and `MarkdownWindowContext` have no consumers here. `useProgramCheck` (loads the UI block checker) and `useMarkdownRendererToolPopup` with `ToolOutputDialog` (`hostsDiagramPreview`) are not ported. `FadeInOnReveal` is keyed by React on the part; here it wraps the body once. `singleTilde` is accepted and not applied (`TextView` has no option for it). Two engine patches outside the series carry React's inline code and image behavior: with `patches/nsh-text-view-code-press.patch` a settled reply's inline code that names a confirmed file reads as a link and opens it (`ref.inlineCodes()`, `pressableCodes`, `codeLink`, `onCodePress`), and with `patches/nsh-text-view-image-visibility.patch` an image resolves only near the screen (`onImageNear`, `context.key`); without them inline code is not pressable and every image resolves once the reply settles. With `patches/nsh-text-view-code-block-links.patch` on top of the code press one, a settled document's code blocks (`ref.codeBlocks()`) go through `confirmCode` (React's `confirmCodePaths`, 80 tokens a block) and their confirmed path tokens are `codeBlockLinks`: underlined over TextView's own highlighting, opened on a press through `onCodePress` (the platform modifier opens the file in the system). `MarkdownCode` is not drawn through `renderCodeBlock`, which would lose that highlighting: NSH has no highlighter on the JS side for its `highlightedLines` |
```

## Lifted props

| Prop | Of | Stands for | Absent |
|---|---|---|---|
| `directory?: string` | `MarkdownRenderer` | `useEffectiveDirectory()` (`hooks/useEffectiveDirectory`) | `""` |
| `parsedFrontmatter?: { frontmatter, body }` | `SimpleMarkdownRenderer` | The result of `splitFrontmatter(content)` (`components/chat/markdown/frontmatter.ts`, not in shared-modules.json), read only when `frontmatter` is set, as React does | The whole content is the body and no properties show, as React draws content that has no front matter |
| `onLinkPress?: (url: string) => void` | all three | What `MarkdownLink` does on a press (`markdownLinkActions`: open in the browser, a file, a session link) | `TextView` opens the link outside the app (`links="open"`) |

## Image labels

React's label is `align-text-bottom`: in 14/23 text it stands 2 px above the words and makes its line 25 px. NSH's `TextView` puts each image in a pressable view of its own, and a line reads `verticalAlign` only from the view placed in it, so the class on the label does nothing. `MediaLabel` has `pt-0.5 -translate-y-0.5` instead: 2 px of room above, and the label drawn up into it. Once `TextView` passes the alignment on, replace the pair with `align-text-bottom`.

## Drawing for a picture

With `purpose="image"` code always wraps, because a picture cannot scroll, and `purposeClasses` gives lists and tables the look of React's chat. Other uses keep `markdownClasses` unchanged.

## Needs from other units

- NSH `TextView` (`MarkdownOptions`): a single-tilde switch. React's `singleTilde` (true for `MarkdownContent` and `SimpleMarkdownRenderer`, false in chat through `MarkdownRenderer`) chooses whether `~text~` strikes; the unit cannot pass it, so the React tests "single tildes stay literal in chat and strike in host-authored Markdown" and its export twin have no NSH assertion and no state.

- markdown-mermaid, markdown-svg, markdown-ui-block: each takes Streamdown's custom renderer props `{ code, language, isIncomplete }`, as React's do.
- fade-in-on-reveal: `FadeInOnReveal({ skipAnimation, children })`.
- frontmatter-properties: `FrontmatterProperties({ frontmatter })`.
