# Native commit celebration

`git-view` and `mobile-changes-surface`, including their shared `useCommitBox` caller, should import `useCommitCelebration` from `packages/nsh/src/ported/components/views/git/useCommitCelebration.ts`. Call it in the native component's owner scope so it can read the landed `FireworksProvider` and subscribe to the native locale. It keeps the `committed` and `pushed` callbacks and their return values.

The `origin` argument is a native `BurstOrigin` instead of an `HTMLElement`. The caller measures the optional triggering view through its `ViewRef` and passes its window-relative bounds to the landed `burstOriginOf` helper; a null origin uses the default burst. The hook remains synchronous so `committed` can pass the deletion marker to the publish call.

The admitted localized copy files are reused and loaded on locale changes, with plain translated success messages while a locale loads. Count formatting, plural selection, and the push clock use the native i18n formatters; the push occasion and deletion cutoff follow React. There is no direct React test for this hook. Native tests cover the threshold, named toast, burst coordinates, and commit-and-push timing; the broader copy and calendar tests remain with their modules.
