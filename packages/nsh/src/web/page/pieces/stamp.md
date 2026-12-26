# Stamped rows

A long list whose rows are built from several components pays for every component of every row. `createStamp(draw)` in `stamp.ts` draws one sample row from the same JSX, once per mounted list, and copies the whole row for the others. All rows are still built at once.

- In the sample, `hole("name")` stands for what differs. As a test ID it names an element, and parts made from it (`row-label`) follow. As a text it names a text node.
- A copy gets the sample's look and facts, but no handlers and no refs. Give each named element its own through `stampTools().prop`, the way `stampedButton` and `stampedFieldRow` do beside the components they copy.
- Native apps have no page: call the copy only where `inPage()` is true.
- Read what changes in one `renderEffect` per row, and make the row untracked, so that a change writes into the row and never makes it again. The focus stays where it was.
- A button on one line that holds only a plain label takes the label's text itself in the copies (`.pg-w`), as React's buttons do, so a row has fewer elements to style.
- An element that sets its own props, such as a field or a scroll view, cannot be part of a sample: `createStamp` throws.
- A row that needs something the sample lacks, such as the "New" badge, is drawn from the JSX.

`loop pair tools/nsh-lab/loop/scenarios/page-settings-shortcut-rows.mjs` presses, clears, resets, edits and filters rows beside React.
