# Markdown presentation context

`src/ported/components/chat/markdown/MarkdownPresentationContext.tsx` provides the native Markdown presentation and SVG failure contexts. The presentation retains the shared domain types. Mermaid's toolbar slot is now a setter that accepts native JSX; the preview renders the slot signal, and the diagram publishes and clears its toolbar over its lifetime.

Use the native provider in `MarkdownRendererImpl` and the native transcript's Markdown islands. `MarkdownLink`, file-reference and highlight hooks, code, SVG, diagrams, tables, media, body components, and UI blocks must import from that same provider module. Read `MarkdownPresentationContext()` for optional context use and `useMarkdownPresentation()` when the provider is required.

The original context has no direct tests.
