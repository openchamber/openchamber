# hook: components/views/files/previews/useMarkdownLocalAssets

Port: `src/ported/components/views/files/previews/useMarkdownLocalAssets.ts`. Tests: `tests/ported/components/views/files/previews/useMarkdownLocalAssets.test.ts`. Source only, not run.

## Replaced

- `openMarkdownDocumentLink(event, assets)`: React's `MouseEvent<HTMLAnchorElement>` becomes `MarkdownDocumentLinkPress`, the press the native text view reports (`{ url, modifiers }`, as `src/ui/markdown-file-references.ts`'s `openLink` takes it), with optional `button` and `defaultPrevented` for React's guards. Any held modifier (Command/Super, Control, Shift, Alt) declines the press as before.
- A `#fragment`: React queries `h1..h6` inside the link's own `[data-markdown-content]` and calls `scrollIntoView({ block: 'start' })`. Here the press carries `headings()`, the pressing preview's own headings, each with `reveal()` (the preview implements it with `ViewRef.reveal({ vertical: "start" })`). The match is the same: the heading's id, else React's slug of its text (`markdownHeadingSlug`, exported for the preview). A fragment returns `true` whether or not a heading matched, as React does.
- `preventDefault`/`stopPropagation`: a native link press has no default to prevent; returning `true` is the handled signal the native view's `onLinkPress` uses.
- `useMarkdownLocalAssets`: unchanged (`useMemo` under `useHook`).

## Not ported

- `holdMarkdownBlocks(container, { sync: true })`: React's windowed Markdown keeps far blocks unmounted and holds them while it scrolls to a heading. The native preview lays out every heading, so nothing needs holding. If a consumer windows its blocks, its `headings()` must only list laid-out headings or materialize before `reveal()`.

## Tests

Ported from `useMarkdownLocalAssets.test.tsx`: sibling links, fragment within the own preview only, external link and modifier declines. The two hook cases (ownership returned / undefined when disabled or without a file) need a hosted `useHook` app and are not ported; the hook body is React's `useMemo` unchanged. The media resolution case belongs to `src/ui/markdown-media-owner.ts`, which has its own tests.

## Importers in packages/ui

`components/chat/markdown/markdown-media-context.ts`, `components/chat/markdown/MarkdownLink.tsx`, `components/views/PlanView.tsx`, `components/views/files/view/useFilePreviewRendering.tsx`. The native Markdown link press in the Files and Plan previews should call `openMarkdownDocumentLink` before `markdown-file-references`' `openLink`.
