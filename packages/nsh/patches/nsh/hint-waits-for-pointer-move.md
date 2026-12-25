# hint-waits-for-pointer-move

A tooltip in the browser waits for the mouse to move on its trigger, as Base UI's does. A trigger that the page moves under a resting mouse shows none.

Browsers send `pointerenter` when a layout change puts a view under the mouse, and nothing in the event says that the mouse stood still. The core took each entry for the user pointing there: remove a row, and the next one slides under the mouse and shows its tooltip.

The page now marks every entry `unmoved` (`MouseEvent::unmoved`, not part of the app's event) and reports the first `pointermove` after it to the views just entered. The core starts the tooltip's delay at that move. When the mouse really comes to a view, the browser sends the move right after the entry, so nothing changes there. A tooltip without a delay, or one inside the grace period of another, still shows at the entry, also as in Base UI. The other platforms never set `unmoved`.

An entry within 300 ms of a scroll of a scroll view around the trigger is not marked. React's own row tooltips (`HoverTooltip`) open at the entry, so scrolling a list under a resting mouse shows the tooltip of the row that stops there. Base UI's do not open then; here they still do, as before this patch.

`onMouseEnter` and `hover:` still follow every entry.

Run `node --test crates/nsh-platform-web/web/mouse.test.mjs` on the materialized engine, and `loop engine-test nsh-core --features shader,declarations --lib resting_pointer`.
