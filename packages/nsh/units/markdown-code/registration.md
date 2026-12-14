# markdown-code registration

### packages/nsh/harness/Harness.tsx

```tsx
import { MarkdownCodeFixture } from "./fixtures/markdown-code";
```

```tsx
  ["markdown-code", MarkdownCodeFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { MarkdownCodeFixture } from "./markdown-code";
```

```ts
  ["markdown-code", MarkdownCodeFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/markdown/MarkdownCode.tsx": {
      "module": "src/ui/markdown-code.tsx",
      "exports": {
        "MarkdownCode": "MarkdownCode"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "text-wrap",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_text_wrap from "./text-wrap.svg";
```

```ts
  "text-wrap": icon_text_wrap,
```

### packages/nsh/DOCUMENTATION.md

```md
| Markdown code block | `chat/markdown/MarkdownCode.tsx` (with streamdown's `CodeBlockContainer`/`CodeBlockHeader` and the `[data-streamdown="code-block*"]` rules of `index.css`) | `src/ui/markdown-code.tsx`: the card (16 pt radius, `border-border/80`, `bg-surface-elevated`, 10.4 pt block margin), the header (language lowercased, `text`, Proposal, Suggested change; 84 pt end padding, 116 with a run button), the wrap toggle (pressed while `codeBlockLineWrap`, writes `useUIStore`) and copy (Copied for 2 s) with their tooltips, numbered lines in a 44 pt gutter with the `border/50` rule, wrapped or scrolled sideways, highlighted token colors, a `diff` or `suggestion` fence through `MarkdownDiff`, no actions for an export, the export callback | Line numbers are views beside each line, not CSS counters; the settled HTML injection (`useSettledCodeLines`, `codeBlockHtml`) has no counterpart: lines are views from the start. Highlighting (`useMarkdownCodeHighlight`, shiki) comes in as `highlightedLines`; until then the source shows plain, as React's first frame does, and an `ansi` fence is not stripped of its escapes (`shownCode` is not shared). A file reference token opens on a press only (`activateMarkdownFile`'s drag and selection guards read the DOM); the press's open-externally modifier opens it in the system, as React's does. `htmlStyle` and `htmlAttrs` other than the file reference are dropped. The copy feedback is NSH's `Clipboard` with React's 2 s timer, since `useMarkdownCopyFeedback` is not a shared module. The pressed wrap toggle takes only `PRESSED_CLASS`'s text color: `index.css` forces the action buttons' background transparent |
```

## Lifted props

- `presentation?: MarkdownCodePresentation` (`directory`, `fileNavigation`, `purpose`, `uiBlocks`, `svgFences`, `settledReply`, `onExportCode`): `useMarkdownPresentation()` (`components/chat/markdown/MarkdownPresentationContext.tsx`). Absent: no directory, no navigation, no purpose, no UI blocks or SVG fences, no settled reply (React throws without the provider).
- `surface?: ChatSurfaceMode`: `useChatSurfaceMode()` (`components/chat/useChatSurfaceMode.ts`).
- `incomplete?: boolean`: streamdown's `useIsCodeFenceIncomplete()`.
- `highlightedLines?: HighlightToken[][]`: `useMarkdownCodeHighlight` (`hooks/useMarkdownCodeHighlight.ts`, with the presentation's `code` plugin). Absent, the source's lines as plain tokens.
- `suggestion?: { excerpt } | null`: `MarkdownSuggestionContext` (`components/chat/markdown/markdownSuggestion.ts`; the module's functions are shared, its context is React's).
- `replyCommandCode?: (props) => JSX.Element`: `useReplyCommandCode()` (`components/chat/markdown/markdownCodeSource.ts`), the `ReplyCommandCode` render-prop component of the `reply-command` unit.
- `renderDefaultCode?: (props) => JSX.Element`: streamdown's `defaultComponents.code`, which draws mermaid, `openui-lang` and SVG fences through their plugins; `onSvgFailure` stands for `MarkdownSvgFailureContext`.
- `canRenderMarkdownSvg?: (source) => boolean`: `canRenderMarkdownSvg` (`components/chat/markdown/markdownCodeSource.ts`). Absent, an SVG fence draws as code.
- `openMarkdownFile?: (raw, path, external) => void`: `useOpenMarkdownFile()` (`components/chat/markdown/markdownFileReferences.ts`).
- Copy uses the native clipboard by default. `MarkdownClipboard` lets the fixture deliver deterministic results and count reset timers; an explicit `failed` result and a completion after disposal do not show feedback or schedule a reset. `requested` is accepted on platforms that cannot confirm a write.

## Needs from other units

- `markdown-diff` (`./markdown-diff`): `MarkdownDiff` with React's `source` and `incomplete`.
- `action-toolbar`: the landed unit does not export React's `PRESSED_CLASS`; this unit writes the part `index.css` leaves of it (the selection foreground) as its own class string.
- `markdown-renderer` / `markdown-body-components`: call `MarkdownCode` with `className` (`language-<lang>`), the hast `node`, and the lifted props above.
