# Native transcript Markdown

## Ownership

`NativeMarkdownView` builds transcript Markdown from Streamdown's sanitized
HAST. The transcript owns the view's message/part lifetime and publishes
island changes after a render pass. Hosts supply `onAsyncUpdate` to publish a
change triggered by an endpoint change or the on-demand OpenUI program check.
Preview, file and other Markdown surfaces keep `MarkdownContent`.

## Invariants

- The first update picks the mode for the view's lifetime, unless the caller
  already knows it. An unsettled persisted part chooses streaming mode even
  before it has live text. Stream settlement updates the mounted tree.
- Streaming snapshots cannot shrink the displayed source. HAST is requested
  only for new or changed blocks. An unchanged prefix retains its exact nodes,
  including when blank suffix lines become the separator before the next block.
- Native and React Markdown share Streamdown's repair, split, cached parser and
  plugins. HAST nodes returned by the cache are read-only. Math is rendered
  from the post-sanitizer KaTeX tree with MathML and SVG namespaces.
- File confirmations and code highlighting have the lifetime of a block and the
  current runtime. Async completions cannot change a replaced block or open a
  file after an inline tap target was removed. The view delegates navigation
  and selection copy to the same helpers as `MarkdownContent`.
- Widget mount points carry `data-oc-island` and `display: contents`.
  Markdown edge spacing, table measurement and rich clipboard normalization
  account for those mount points. The existing code action wrapper is reused
  as its island mount point.

## Decisions

### Why reuse the patched Streamdown compiler

Streamdown applies special handling for incomplete syntax, HTML literals and
code metadata before the application's rehype policy. The patch exposes that
same compiler so the native view does not fork it or repeat its parse work.
Its exports are `parseMarkdownTree` for the cached HAST, `renderMarkdownTree`
for Streamdown's overrides and fence context in an island,
`prepareStreamingMarkdown` for its Remend pass, and `hasIncompleteCodeFence`
and `suppressMarkdownCaret` for its streaming metadata. The public React
components don't expose these intermediate values or private providers.

### Why one island groups a part's widget portals

The media owner batches the part's image grants and coordinates the gallery.
One provider groups the code actions, tables, diagrams and media portals while
keeping their stable hosts in the native tree. Plain prose needs no island.
