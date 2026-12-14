# Changes view refresh

`src/ported/components/views/diffView/useDiffViewRefresh.ts` replaces the
browser Git hint bus with `onGitRefreshHint`. `diff-view` supplies that
subscription and the store operations and runs the hook under `useHook`.
The hook keeps deferred hints for its current runtime and directory. Hidden
views collect paths and remember whether a pathless hint arrived; resuming
refreshes both in one pass.

`captureScrollAnchor` supplies the visible file and offset, with the view's
last known anchor as fallback. `restoreScrollAnchor` replaces the scroller
and section DOM refs. The view can use shared `getRestoredDiffScrollTop`
with native layout and scroll measurements; it owns waiting for the
matching layout, checking for newer navigation, and recording the
successfully restored anchor. Keep these callbacks stable for a given view.
No React test directly imports this hook.
