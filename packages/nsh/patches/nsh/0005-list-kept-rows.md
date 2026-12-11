# core: Keep the rows an app names, and the row being dragged, rendered

A list renders the rows near its viewport and recycles the rest. The core already keeps a row that holds the keyboard focus, an open overlay or the end of a text selection. A row being dragged is not one of them: drag a file to the edge of a tree, let the list scroll, and the row goes, with the view that has the touches.

The row whose view holds the touches now stays too, and its native view with it: a component's responder or a JS one, whether it blocks native scrolling or not. Apps can name more rows with `keptIndices` on `List` (Rust `List::kept_indices`), for a row being renamed or animated. They are places among the items now, as `stickyHeaderIndices` are, so the app sets them again when its items change. Keep the set small. A place past the end keeps nothing, until the list is that long again. The core's rows and the app's are kept apart: one changing doesn't drop the other.

The core heard only of JS responders that block native scrolling, so JS now tells it of the others too (`SetJsResponder { block: false }`). The core sends that on to no platform.

A focused row past the end of a list that just got shorter was asked to render again, also before this patch. It no longer is.

Tests:

- `rows_the_app_keeps_stay_bound_out_of_the_window`: the named rows keep their cells far from the viewport, ignore indices past the end, and go when released.
- `the_core_and_the_app_keep_rows_apart`: releasing the focus's row leaves the app's, and the other way round.
- `a_row_holding_a_responder_stays_bound_until_it_lets_go`: a component's and JS's, blocking or not, scrolled far away and then released.
- `kept_rows_past_the_end_are_not_asked_for`
- `a_responder_that_lets_native_views_scroll_is_told_to_the_core` (`nsh-js`)
