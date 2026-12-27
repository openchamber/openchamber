# core, base: A menu without room at its edge lines up with its trigger's other edge

React places its menus with Base UI (floating-ui). Its `flip` changes a menu's alignment before `shift` moves it: a menu aligned with its trigger's end that runs past the window's or the dialog's left edge lines up with the trigger's start. NSH's overlays only moved along the side, so the menu lined up with neither edge. The machine menu in Settings, 320 points wide with a long machine name, opened at x 69 instead of at its button's x 160.

`collisionAlign` (`OverlayConfig::align_collision`, `AlignCollision`) is Base UI's `collisionAvoidance.align`. `"shift"` is the default and keeps what overlays did. `"flip"` takes the other edge when the overlay runs less past its area there, then moves what is left. Base UI's `flip` keeps one point more than the collision padding, and so does this. A centered overlay never flips, nor does one with `collisionSide` `"none"`: Base UI runs no `flip` for it. With `"shift"` it flips along the side and still only moves across it, which is what Base UI does for context menus (`crossAxis: "alignment"` without `mainAxis`).

`Menu` and `ContextMenu` take the prop. The app passes `"flip"` to both, as Base UI's default is. Before, a context menu opened near the window's right edge slid over the pointer, and its first row lay under it.

`anchorInset` (`OverlayConfig::anchor_inset`) lines an overlay above or below its anchor up with a point that far in from the anchor's start edge. Browsers open a menu from the keyboard at a point inside the focused element, so Base UI turns it about that point. NSH knew only the element's corner on the web and the whole element in the desktop app. With an `alignOffset` standing in for the inset, a flipped menu ended on the wrong side of the point.

`onPosition` also reports `align`, the edge the overlay went on, beside its `placement`. An overlay that grows from its trigger can then grow from the right corner after either flip (Base UI's `--transform-origin`). The declarations have no place for it, so a listener takes it as an optional field.

Tests: `cargo test -p nsh-core --lib overlay::`.
