# A paragraph with code or links keeps the pieces that did not change

The browser host updated a text in place only while it was plain. With a
background (inline code) or a link in it, every change removed all its spans
and boxes and made them again: each piece of a streamed answer, and each code
that turns into a link.

The boxes and the spans of plain text now stay and take their new place and
text. The spans of links are still made again.

Drop this patch when NSH's `web/nsh.js` does the same.
