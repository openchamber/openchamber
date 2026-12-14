# Workspace zone hosts

`src/ported/components/layout/zoneHosts.ts` keeps the separate body and toolbar
slots of each workspace zone. `ContextPanel` or the workspace layout supplies
their native `Bounds` in the pane layer's coordinate space and clears a slot
with `null` on detach. Equal measurements leave subscriptions undisturbed.

`context-surface-panes` and `movable-pane` consume the bounds. They keep panes
mounted in a common layer and place them over the current zone. The store
does not reparent native views or decide which zone contains a pane. The React
tests that seed this store assert retained panes, terminal targets, and guest
visibility in those consumers. There is no direct React test of the registry.
