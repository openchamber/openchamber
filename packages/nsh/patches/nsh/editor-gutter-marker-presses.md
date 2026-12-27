# A mouse press on a gutter marker reaches the marker

With `lineNumberSelection` on, a mouse press on a fold chevron or on the mark of a Git change selected a line number instead. The gutter decides at the start of a touch whether it is on a number, from the touch's `location`, and that is a position in the view under the pointer. The chevron and the mark are views of their own, so their own few points looked like the number column, and the first row's at that: in the Files editor a press on a change's mark opened a comment on line 1.

The gutter now takes the mouse as a number's only where it is itself the view under the pointer. A press on a change's mark still reports to the gutter, so one that slips onto the numbers before it is let go must not pass for a finger's tap there: the press is still known as the mouse's. `a_mouse_on_a_marker_of_the_gutter_selects_no_line_number` in `tests/base/editor.rs` presses a chevron, slips from it onto a number, and then presses a number.
