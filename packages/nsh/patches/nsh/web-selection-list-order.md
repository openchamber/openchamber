# web-selection-list-order

A selection across the rows of a list, in the browser.

- A browser selects from one end to the other in the DOM's order, and a list's recycled cells are in the order they were made. A press that can start a selection puts the cells of the lists around it in their rows' order, and keeps them so while something is selected. The cells the press and the selection's ends are in stay where they are, as moving one ends the selection; the others go around them.
- `onSelectionChange` of a selectable view reports `anchor` and `focus` (the list item each end is in) as on the desktop: the page sends the ends' text views and offsets, the core names their items, and the browser runtime answers with the item's key (`listItemKey`).

The app keeps the rows between the two ends mounted (`keptIndices`), so a selection scrolled out of view still copies whole.

`web/browser/bootstrap.js` is generated from `web/browser/list.js`; both carry the same edit.

`web/selection-browser.test.mjs` covers the order of the cells and the reported ends.
