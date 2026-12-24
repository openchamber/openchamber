# web-measure-keeps-text-node

Undo in a browser's own text fields takes back a run of typing at once.

Chrome ends the step that Ctrl+Z takes back when any node leaves the page, not only one near the field. The engine measured each new word by setting `textContent` on one hidden span, which replaces its text node. Every word typed into a field that filters a list was new to the list's or the label's layout, so a search typed as "abc def" came back in more steps than in a plain page.

The span now keeps its text node and changes its data. An app still has to keep its own elements in place while the person types: rows that stay should be keyed.
