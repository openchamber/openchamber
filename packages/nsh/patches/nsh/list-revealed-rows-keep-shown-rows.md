# core: Keep the shown rows in place when rows a scroll reveals above them are measured

A list keeps what the user sees in place when a row above the viewport is measured, or one cut by its start. A row measured whole inside the viewport moves the rows below it.

A fast scroll towards the start can reach the screen before the rows it reveals are laid out. A wheel at 200 points every 16 ms, on a list whose rows bind a frame or two late, is enough. The revealed rows are then measured whole in the viewport, in the gap above the rows the user sees. Each one smaller or larger than the estimate moved those rows by the difference, and the scroll offset stayed. OpenChamber's transcript on macOS showed it: parked at the end (35,638), scrolled up 12,000 points and back, it stopped at 34,598. The offsets moved at the same rate up as down, so no scroll made up for the 1,040 points the content lost on the way up: the rows on screen moved by them instead.

A row now also counts as above the visible rows when its cell was not placed for it before this layout and it lies above every row shown in the viewport, with one of them below it. Measured, it scrolls by its change, as a row above the viewport does. The rows on screen stay put, and the scroll comes back to the end it left.

The guarantee is narrower than "the end never moves": the compensation needs rows from the previous frame still on screen to keep in place. A single flick, Page Up or jump longer than the viewport lands on rows none of which were placed, so nothing is anchored and the end still moves by the estimates' error. The measured case is covered: a wheel at 200 points every 16 ms moves well under a viewport (the transcript's is about 700 points) per frame, so each frame keeps rows of the frame before on screen.

"Shown" is the slot's `placed`. The core places a cell after the layout's measurements, so a cell placed for its row means a layout before this one put the row on screen.

## What stays as it was

- A row with a shown row above it in view moves the rows below it: a row inserted under the row being read, the rows a fold opens or closes under it.
- A shown row measured again keeps its start, a fold row refolding included.
- With nothing in view shown yet (the first layout, a jump to a row), measured rows do not scroll.
- A scroll command's pin still wins: `follow_pin` puts its target back after the anchoring scroll.
- Inverted lists and lists in their parent's viewport keep their own rules.
- Kept rows (`0005-list-kept-rows`: the focus's, an overlay's, a selection end's, a responder's and `keptIndices`) are placed wherever they are, so they count as shown. One far above the viewport measured again scrolls as any row above does. One the scroll brought into view before its neighbors keeps its place: an unplaced row revealed above it keeps it in place, and an unplaced row below it moves the rows below, as under any shown row.

## Tests

`cargo test -p nsh-core --lib rows_revealed_above_the_shown_rows_keep_them_in_place rows_below_a_shown_row_or_with_none_shown_move_the_rows_below kept_rows_placed_before_count_as_shown`, then the list's other tests: `cargo test -p nsh-core --lib core::list`.

OpenChamber's `tests/chat/list-scroll-anchor.test.tsx` jumps a list up by less than a viewport, onto rows never laid out above the placed ones, headless. `scripts/test-build/look.sh` scrolls the packaged app's transcript up 12,000 points and back (`list-end`).
