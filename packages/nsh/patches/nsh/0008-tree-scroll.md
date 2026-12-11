# base: A Tree's scroll position

An app can't tell where a `Tree` is scrolled, put it back where it was, or keep a row from being recycled.

- `onScroll({ offset, contentSize, layoutMeasurement })`: when the offset, the rows' size or the viewport's changes, a folder expanding included. It uses the core's scroll watch, which a built-in scroll bar already uses, so nothing new runs while the tree rests.
- `scrollOffset()` and `setScrollOffset()` on the ref, and `initialScrollOffset`. Set while the tree isn't laid out (a panel that is shut), the offset applies once it is.
- `estimatedItemSize`, as `List` has: without it every row not rendered yet counts as 50 points, and an offset restored in a tree of shorter rows lands on the wrong ones.
- `revealItem(id, { position: "center" })`.
- `keptItems`: rows that stay rendered. While the tree has the focus, the row the keys act on and the selected one stay too. The tree's root has the focus, not a row, so the core didn't keep them, and a screen reader's focus on a row went to whatever file its recycled cell showed next.
- `scrollbar` and `scrollbarTheme`.

Needs `0005-list-kept-rows`. For Rust apps `TreeApi::reveal_item` takes options as a second argument.

Tests:

- `scrolling_reports_the_offset_and_the_sizes_once_each`
- `set_scroll_offset_before_the_first_layout_applies_at_it`
- `an_initial_scroll_offset_is_where_it_starts`
- `expanding_a_folder_reports_the_new_content_size`
- `reveal_item_centered_puts_a_hidden_row_in_the_middle`
- `the_cursors_row_stays_mounted_while_the_tree_has_focus`
- `kept_items_stay_mounted_and_are_released`
