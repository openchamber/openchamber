# base: Open and close a Tree's folders over a while

`reveal` slides the rows after a folder to their new places, but the folder's own rows come and go at once. A web file tree usually unfolds them.

With `expandDuration` (milliseconds), an edge runs down from the folder's row as it opens and back up as it closes. The folder's rows are cut at the edge and fade, and the rows below move with it, along CSS `ease-out`. `expandDuration` takes precedence over `reveal` when enabled. It defaults to `0` (instant) and is read when the tree is made.

Each row moves by native animations of its own, so no row is made again and only rendered rows move, however many the folder has. A folder's items that load after it opens unfold when they come, within a second and a half.

- A row below that only shows once a tall folder has closed is rendered as it starts, and comes up from out of sight.
- A closing folder keeps its rows in the list until the edge is back. They take no press and screen readers skip them.
- Rows that slide are pressed where they show: all six backends hit-test with each view's transform of that frame, and skip a row's hidden part.
- Expanding or collapsing again, or a change of the rows, ends it where the app is.
- Only the user's presses and keys animate. `revealItem`, the app's own changes, reduced motion and terminals don't.

The distance adds up each row's height: measured, else the list's estimate, as the list itself does. A folder's rows are measured only once it opens, so with rows of different heights the opening slide can start a little off; it always ends in place. Gaps between rows (`listClass`) aren't counted.

Needs `0005-list-kept-rows` and `0008-tree-scroll`. Applies after `0009-tree-horizontal`.

Tests:

- `a_folder_unfolds_and_folds_over_its_duration`: the rows below move from and to the right places, and the rows that go do so at the end.
- `with_reduced_motion_a_folder_opens_and_closes_at_once`
- `presses_while_a_folder_folds_reach_the_rows_that_stay`: a row that goes takes no press, the one below does.
- `a_folder_toggled_again_midway_ends_as_it_was_left`
- `a_large_folder_that_unfolds_makes_only_the_rows_in_view`: 2000 files, and the folder below comes up as they go.
- `rows_under_a_folder_are_those_its_items_show`, `a_folders_rows_show_and_hide_as_its_edge_passes_them`, `a_folders_rows_unfold_by_the_height_of_each`, `the_keyframes_go_along_ease_out`: the model.
