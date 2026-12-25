# core: Keep a list's unused cells inside its content

A list moves a cell without a row out of sight only when it stands in the render window. Any other one stays where its last row was, hidden or left behind by the scroll. When many rows go at once, such a cell can stand far past the new end. A browser counts it in the scroll view's `scrollHeight` even when it is hidden, so the reader could scroll thousands of points past the last row, into nothing.

OpenChamber showed it in a lead chat. The history arrived after the first rows were drawn from the cache, about half of the rows went, and the content became 7,926 px long. Cells hidden at 14,844 px kept 7,016 px of blank space below the last answer.

A cell without a row that ends past the content is now moved out of sight too, wherever the window is. Every other cell outside the window stays in place as before, so scrolling moves no extra views. A frame may pass the end by one point for rounding.

## Tests

- `rows_gone_from_the_end_leave_no_cell_past_the_content`: a list scrolled far down loses most rows, and no cell ends past the content.
- `spare_list_cells_are_hidden_until_placed_again` now expects every cell past the new end to move, not only those in the window.
