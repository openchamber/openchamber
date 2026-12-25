# A spread never reads `children`

`<View {...props}>{props.children}</View>` built its content twice. The spread
reads every prop, and `children` is a getter that makes the elements. The
renderer dropped that value and the component then rendered its children itself.
It built them once more each time any other prop changed.

A spread now leaves `children` out, in a browser and in native apps. `View`,
`Text` and the other built-in components used as values leave it out too when
they render children themselves.

In a browser a spread that runs again now sets only the props that changed, as
native apps already did. Before, any change also put the spread's own handler
back over one set after the spread, so a long press on a button with a tooltip
could press it too. A tooltip given by a function is still set every time.
