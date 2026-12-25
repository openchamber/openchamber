# Keep the first character before an ellipsis

A one-line clamp narrower than its first character and the ellipsis drew the ellipsis alone. With `text-overflow: ellipsis` browsers always keep the first character or inline attachment of the line, so a very narrow model name reads `C…`, not `…`. The box clips what does not fit.

The web text engine now does the same. A line that starts with a space still shows the ellipsis alone. A clamped line wider than its box runs past the end edge, which is the left one in a right-to-left paragraph.

`truncate` clips its box. `line-clamp-*` sets no overflow in NSH, so add `overflow-hidden` where such a text can get this narrow.

The web text-engine tests check boxes narrower than one character, a character of two code points and a right-to-left line.
