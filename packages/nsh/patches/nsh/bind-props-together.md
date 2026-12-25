# Several changing props share one effect

Each prop that can change got an effect of its own (`bindProp`), so an element
with a changing name, class and label made three.

`bindProps([node, name, ...], read)` follows all of them with one effect.
`read()` gives the values in order, and only a value that changed is set.
Both renderers have it: QuickJS (`dom.rs`) and the browser (`dom.js`). The JSX
compiler calls it for the plain props of one piece of markup once it is patched
too; until then nothing does.

Drop this patch when NSH's renderers have `bindProps`.
