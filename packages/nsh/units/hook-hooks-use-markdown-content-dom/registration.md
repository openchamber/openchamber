# useMarkdownContentDom

`markdown-renderer-impl` (`components/chat/MarkdownRendererImpl.tsx`) imports this hook from `src/ported/hooks/useMarkdownContentDom.ts` and calls it under `useHook`.

- Pass `bindContainer` to the native `TextView` ref. `container.current` is that view's handle. The renderer's selection or context-menu action calls `copySelection` for the owning text view. An absent or empty selection and disabled copy leave the clipboard alone. The copy preference determines the text representation, with HTML when available. Changes to the bound view, content, or enabled state invalidate in-flight reads.
- The optional fourth argument is the native block-window owner's `update(content)` adapter. When windowing is enabled the returned `blockWindow` is that owner; otherwise it is null. Use the native scrolling and block-layout events to drive that owner. The hook does not attach the DOM `MarkdownWindow` or duplicate its viewport and block retention logic. Without a native window owner, the caller presents a normal `TextView`.
- `copySelection` is an explicit action instead of document-wide event interception. The renderer must route native Copy and menu Copy to the active selection owner. A selection owned by an outer selectable view must be handled there. Code-only selection formatting depends on the native renderer's selection representation.

There is no colocated React test of this hook. The Markdown window and selection have separate tests and owners.
