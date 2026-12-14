# Review diff navigation

`unified-review-scope-view` should run this port under `useHook` and attach the returned `rootRef` to the native review surface. Pass stable native Find and changed-file stepping hooks, with the surface's focus reader and shortcut binder supplied to stepping. Supply the ordered files from the same expanded diff tree used by the wide view. Narrow stepping keeps the incoming file order.

Find and stepping remain dependencies of the review surface; this commit carries their wiring and does not provide their viewer or shortcut adapters. The original hook has no direct tests.
