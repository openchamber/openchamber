# Working diff navigation

`unified-working-changes-body` calls the hook under `useHook` and passes its find controller. The controller builds the working-tree sources and owns git reads and revision invalidation; use `useDiffViewFind` for native reveal and scroll routing. The working rows namespace find operations by repository and stage and receive only reveals for the correct section and path.

Bind the existing next-file, previous-file and review-next-file shortcuts to `step` and `reviewAndAdvance` within the active diff surface. Leave editable controls, dialogs and other find surfaces to their own handlers. Pass the focused row to `reviewAndAdvance` when available; otherwise it uses the current entry. `restoreSurfaceFocus` replaces the browser focus adjustment when the old row is about to move out of view.

There is no co-located React test. Native shortcut and find-controller integration is still needed.
