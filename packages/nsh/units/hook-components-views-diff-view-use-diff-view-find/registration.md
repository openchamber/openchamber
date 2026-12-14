# Diff view find

`diff-view`, `unified-review-scope-view` and `unified-working-changes-body` can use this hook under `useHook`. It translates a find key (including a nested repository match) to the displayed row, selects the proper tree entry and staged state, cancels the prior scroll hold, expands the row and initiates line navigation.

The supplied `diffFind` owns query state and source loading by scope, including batch reads, revisions and full-context refresh. `onFullContextChange` updates that owner's source revisions. The supplied `surface` owns viewer registration, highlight application, find input focus and pending line scrolls when rows mount; native shortcut handlers belong to that surface instead of a DOM root. Without these owners the hook still reveals explicit file locations, but has no search, highlights or line scrolling.

There is no co-located test. The find state machine, source loaders and native surface still need to be connected in the callers.
