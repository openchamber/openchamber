# core: Keep the rows an app names, and the row being dragged, rendered

A list renders the rows near its viewport and recycles the rest. The core already keeps a row that holds the keyboard focus, an open overlay or the end of a text selection. A row being dragged is not one of them: drag a file to the edge of a tree, let the list scroll, and the row goes, with the view that has the touches.

The row whose view holds the touches now stays too, and its native view with it: a component's responder, or a JS one that blocks native scrolling (the default of `onResponderGrant`). Apps can name more rows with `keptIndices` on `List` (Rust `List::kept_indices`), for a row being renamed or animated. They are places among the items now, as `stickyHeaderIndices` are, so the app sets them again when its items change. The core's rows and the app's are kept apart: one changing doesn't drop the other.

A JS responder that lets native views scroll doesn't reach the core, so it keeps no row.

Tests:

- `rows_the_app_keeps_stay_bound_out_of_the_window`: the named rows keep their cells far from the viewport, ignore indices past the end, and go when released.
- `the_core_and_the_app_keep_rows_apart`: releasing the focus's row leaves the app's, and the other way round.
- `a_row_holding_a_responder_stays_bound_until_it_lets_go`: a component's and JS's, scrolled far away and then released.
- `a_dragged_row_keeps_its_widget_while_the_list_scrolls` (GTK, under Xvfb): scrolling keeps the same widget in its parent and doesn't end the drag.
