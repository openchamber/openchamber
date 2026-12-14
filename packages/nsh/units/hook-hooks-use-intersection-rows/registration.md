# Intersection rows

`stacked-diff-window` and `unified-working-changes-body` call this hook under `useHook`; `working-change-row` registers its persistent wrapper view and unsubscribes when that view is removed. Supply a stable `subscribeToLayout` adapter that invalidates on scroll, viewport visibility and size changes, and row layout changes. A newly registered row also schedules a measurement.

`ViewRef.measure()` replaces `IntersectionObserver` and keeps the vertical overscan in surface coordinates. At most one measurement pass is in flight. When the viewport has no layout, the hook preserves each row's last known visibility; the next visible layout invalidation measures all current rows again.

There is no co-located React test. Native callers still need to connect their viewport and row invalidations.
