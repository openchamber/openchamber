# Keep an editor block's content when only its height changes

`Editor` rendered a block (`renderBlock`) again whenever its `height` changed. A comment field that grows with its text was therefore replaced at every new line: it lost the focus, the caret, its undo history and keys pressed meanwhile.

The content now stays when only the height or the line changes, and the block's room follows the new height. A new `placement` still renders it again.
