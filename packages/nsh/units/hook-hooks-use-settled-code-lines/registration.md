# Settled code lines

Use `useSettledCodeLines(lines)` from `src/ported/hooks/useSettledCodeLines.ts`
as the `Each` props in `markdown-code`. Call it in the reactive JSX expression,
and render native text runs from each `line()` accessor.

`Each` keeps rows by index and updates only accessors whose items changed.
Appending and truncating leave the preceding rows in place. The native list
does not need the element ref, the HTML formatter, or the initial-render
snapshot used by the React hook. It has no React state, so it needs no `useHook`
host. No React test directly imports the hook. Native selection retention
across line updates remains part of the Markdown code unit's runtime proof.
