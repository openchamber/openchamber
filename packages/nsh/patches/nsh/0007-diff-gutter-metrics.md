# base: Gutter padding, separator height and gutter tints of a diff

A `DiffView`'s gutter pads its numbers with a fixed 8 points on each side, leaves room for a bar indicator even when there is none, starts each line's text 8 points after the gutter, and draws separators one line tall. The gutter's tint for an added or deleted line is the built-in green or red at 12%, with no part to restyle it. A view that matches a web diff with other metrics or theme colors can't get there through classes or styles.

This adds four props and two parts, all off by default:

- `numberPaddingStart` and `numberPaddingEnd` (points): the room before the widest number and after it. Given either, a gutter with one number column is the numbers' digits plus the two, and keeps room for a bar only with `indicators: "bars"`.
- `textPadding` (points): where a line's text starts after the gutter.
- `separatorHeight` (points): a separator's row height when taller than a line.
- `gutterAdded` and `gutterDeleted`: the gutter cell behind an added or deleted line's number, so its tint can differ from the line's.

Without them, the gutter, the text and the separators are as before.
