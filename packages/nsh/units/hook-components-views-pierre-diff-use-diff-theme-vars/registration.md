# Diff theme colors

`src/ported/components/views/pierreDiff/useDiffThemeVars.ts` preserves the layout-effect inputs and color mapping. Instead of querying `diffs-container` and its shadow `<pre>`, it updates a renderer ref whose `setDiffPalette` method receives the two complete palettes and the active theme. Apply that snapshot to the diff surface and its syntax-highlighted text together. An undefined terminal accent leaves the renderer's default accent in use.

The caller is `pierre-diff-viewer`. Its native renderer or webview adapter needs to supply the ref; native views have no CSS custom properties. A ref installed after the hook first runs should change `diffThemeKey` when the renderer becomes ready. There is no colocated React test.
