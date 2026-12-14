# Workspace zone drag

`context-panel`, `context-panel-rail`, and `context-surface-panes` should supply native layout frames for the workspace row, chat column, open bottom panel, and open cards. All frames and gesture positions must share the root surface coordinate space. Use the workspace's logical direction for `rtl`. The native drop overlay reads the same drag store, target frames and hovered zone.

Direct zone drags use `beginZoneDrag`, `updateZoneDrag`, and `finishZoneDrag`. A sortable rail or terminal tab starts `startZoneDragGesture`, forwards captured moves, and calls `finish` on release or `cancel` on termination/unmount. An active gesture consumes release even if no zone was hit. The pure geometry and context-panel mutations still use the shared modules. No direct tests exist for the original gesture module.
