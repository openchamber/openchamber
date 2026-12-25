# A browser inserts what cannot change without an effect

`insert` in the browser's renderer put an effect around every child, also around
a finished element, which can never change, and around an array, which gets an
effect of its own. QuickJS' renderer makes neither (`insert_value`).

Now a child that is not a function is shown at once. One that is keeps its
effect.

Drop this patch when NSH's `web/browser/dom.js` does the same.
