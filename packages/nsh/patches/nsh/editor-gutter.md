# Editor gutter widths

`lineNumberMinWidth` sets a lower bound on the line number column in points. It includes 8 points of padding on either side of the number. The column grows to fit more digits and keeps that padding. Leaving the prop unset preserves the unpadded width of at least two digits. The outer gutter, its decoration strip, and the fold column have their own widths.

The `gutter` part owns the outer padding and the divider beside the text. Its left and right padding default to 12 and 4 points, respectively. Set `styles.gutter.paddingRight`, `borderRightWidth` and `borderRightColor` for the end padding and divider. The `content` part owns the text inset in both wrapped and horizontally scrolling editors. Set `styles.content.paddingLeft` or `classes.content` to override the 4-point left inset.

The Files source editor enables `fileChangeGutter` to reserve a six-point Git change lane between the line numbers and folds. Loading a baseline or clearing the last change leaves the line numbers, fold targets, and text in place.

With `folding` enabled, `foldGutterWidth` sets the reserved width and pointer target of the fold lane. It defaults to one line height. The marker is centered by default and its drawn size still follows the line height. `styles.foldMarker.width` changes the painted box only. The editor draws a down chevron for an open fold and a right chevron for a closed fold. It finds folds by indentation unless `foldRanges` is supplied.
