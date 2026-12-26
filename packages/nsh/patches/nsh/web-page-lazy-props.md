# The page layer may take a prop's reader instead of its value

`bindProp(node, "tooltip", read)` made an effect that built the tooltip's
element for each trigger as it was drawn. A page with hundreds of triggers paid
for hundreds of tooltips that nobody asked for. For an element of the page
(`web-page-seam.md`) `bindProp` now asks `layer.bind(node, name, read)` first.
The layer takes the reader and answers true for the props it reads later
(`defineLazyProps`), and false for all others, which are bound as before.

Views of the engine never ask. Without a page layer nothing changes.

Drop this patch together with `web-page-seam.patch`.
