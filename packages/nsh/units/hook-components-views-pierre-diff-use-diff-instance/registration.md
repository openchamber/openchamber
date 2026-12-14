# `useDiffInstance`

`packages/nsh/src/ported/components/views/pierreDiff/useDiffInstance.ts` runs under `useHook`. The native renderer owns the diff model, rows, annotations and options as declarative props. The hook owns the suspension state: mount the rows only while `renderContent` is true, use `placeholderHeight` for the suspended slot, and attach `ref` and `onLayout` to the live content. The last positive layout height holds the slot while the content is suspended.

Pass the controlled selected range and the selection painter. The hook reapplies it on resume and passes `null` to clear it. A renderer with horizontal scrolling can feed `onCodeScroll` and implement `restoreCodeScroll`; the first positive layout after resume restores the saved offset once.

React's caller is `PierreDiffViewer.tsx`, unit `pierre-diff-viewer`. Its native port currently clips unwrapped lines and does not implement gutter selection, so those two callbacks need the corresponding renderer support. Pierre worker pools, shadow-root listeners and imperative virtualizer setup belong to the web renderer. Native rows and annotation rendering stay with the viewer. There is no colocated React test for the hook.
