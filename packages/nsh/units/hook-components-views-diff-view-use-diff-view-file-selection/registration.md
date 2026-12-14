# Changes file selection

`src/ported/components/views/diffView/useDiffViewFileSelection.ts` takes a native `ScrollRef` and resets its vertical offset immediately when selecting another file in tree mode. Stacked mode preserves the caller's pin, target, expansion and scroll-nonce sequence.

The `diff-view` caller runs the hook under `useHook`. Pass the flattened, visible tree file order from the same tree model used to draw the sidebar. `diffFileTree` performs browser-dependent sorting, so this hook consumes its result directly instead of sorting again. The caller supplies a stable `useFileStepping` implementation from the separate Native Shell port of `useChangedFileStepping`, binding its native focus and keyboard scope. It receives the same files, current index, review callbacks and native root ref.

No test file is colocated with the original hook. The review rule is documented under *Reviewing files* in `packages/ui/src/components/views/diffView/DOCUMENTATION.md` and belongs in the DiffView integration proof.
