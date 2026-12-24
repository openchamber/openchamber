# VS Code sidebar resize

`src/ported/components/layout/useVSCodeSidebarResize.ts` keeps a preview between native responder grant and release or termination. It reads physical `pageX`, reverses the delta in RTL, and clamps widths to 196–520 points. Only the end of the gesture persists the width. An unrelated pointer cannot change the active preview.

`vs-code-layout` should run this hook under `useHook`, passing whether the handle is mounted. Wire `onStartShouldSetResponder` to accept the start on the handle, and the returned handlers to responder grant, move, release and terminate. `handleRef` accepts a native `ViewRef`. Attach it as `ref={(node) => resize().handleRef(node)}`: in a conditional branch, `ref={resize().handleRef}` rebuilds the handle on every width change and the drag loses its finger. Call it with `null` from the handle owner's cleanup when the owner can detach independently of the `shown` argument. The hook also commits on teardown.

The ported tests check preview, persistence and rehydration, removing the handle, loss of the responder, foreign pointers and mirrored bounds.
