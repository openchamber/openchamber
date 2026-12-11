# base: Say what a press on a Tree's row does

A file tree opens a file on one click and keeps it open on two. `Tree` couldn't express it: `onSelectedChange` also reports every row the arrows pass, `onAction` doesn't tell a double press from Return, and a press listener on a row's content takes the press away from the tree.

Now the row owns its presses, and reports them in order: the selection, the expansion, `onItemPress`, then `onAction` for a double press. A control the app draws in the row (a menu button) takes its own press and the row neither selects nor expands; that was true before, and is now documented and tested.

- `onItemPress({ id, clickCount, modifiers })`: each press on an enabled row.
- `onAction` gives a `reason`: `"doublePress"`, `"return"` or `"accessibility"`. A screen reader's press comes once, so on a leaf it now acts; before, it could only select.
- `onSelectedChange` gives a `reason`: `"press"` or `"key"`.
- `inert` on an item: a row to read, such as "Could not load" with a Retry button. Keys, typeahead and presses pass over it, it isn't dimmed, and its controls work.

The pinned CLI types these two events without `reason`. TypeScript module augmentation cannot replace the handler prop types. Annotate the event parameter as `TreeSelectedChangeEvent` or `TreeActionEvent` to read `reason`, for example `onAction={(event: TreeActionEvent) => …}`.

For Rust apps this changes two events: `TreeEvent::SelectedChange` and `TreeEvent::Action` have a second field, so their listeners get the event instead of the id.

The accessible press is a press event without a pointer (`clickCount` 0). A backend that reports a tap without its click count would act on one tap; the platforms here all report it.

Tests:

- `a_nested_control_takes_its_press_and_the_row_stays_unselected`
- `a_press_reports_in_order_and_a_double_press_acts_once`
- `return_and_a_double_press_give_their_reasons`
- `an_accessible_press_on_a_leaf_acts`
- `an_inert_row_is_passed_over_and_its_control_works`
- `inert_rows_are_passed_over_as_disabled_ones_are`
