# Markdown window registration

Native module: `packages/nsh/src/ported/components/chat/markdown/markdownWindow.ts`.

## Host binding

- Pass the Markdown container's `ViewRef` to `attach`. Supply a `MarkdownWindowSource` if it scrolls. Without a source all blocks are rendered; with a source that has not yet laid out, the initial 24 stay mounted. Call `detach` when the container is disposed.
- Feed `MarkdownWindowSource.read` with the Markdown content width and blocks sorted by vertical location, with both block tops and viewport top expressed in the same vertical coordinate space. Use `onLayout` for the block size and its resolved edge margins and the scroll host's `onScroll` for the viewport. The source subscription publishes only after the matching layout snapshot is ready; a hidden viewport reports height zero. Placeholder boxes remain in the list but never overwrite measured sizes.
- `associate(ref, index?)` registers an explicit native alias in place of walking DOM parents or descendants. Register each block's ref and index and, for a one-document file preview, register the preview's own ref so its outline, find, assets, and scroll logic can acquire the same owner. Dispose each alias when it goes away. An independent Markdown instance in the transcript owns its own aliases.
- Feed selection boundaries from the native selection owner to `setSelection`, using `null` to clear and `null` endpoints for a boundary outside the container. Keep interacted-with disclosure blocks through `keepBlock(key)` and mark blocks with playing media in the source snapshot. `holdMarkdownBlocks` retains a whole document or the named block; its listener notification is already synchronous and does not call `flushSync`.

## Importers

- `markdown-renderer-impl` owns the provider; `windowed-markdown-block` consumes the context and attaches its layout and identity. `useMarkdownContentDom` needs a native ref/source adapter rather than a DOM reader.
- `markdown-preview-outline`, `markdown-preview-search`, and the hosts of `useMarkdownLocalAssets` and `useFilePreviewScrollPosition` can acquire holds from their associated preview/block refs. This unit does not use selectors or assume an ancestor owns exactly one Markdown instance.

## Tests

`packages/nsh/tests/ported/components/chat/markdown/markdownWindow.test.ts` ports the viewport, hidden view, outgoing block measurement, holds, discovery, disclosure, and selection tests. Its source exposes the input already computed by native layout/scroll events, replacing DOM test geometry. It also asserts the initial 24-block cap, coexisting holds, and the retained rectangle of a playing media block.
