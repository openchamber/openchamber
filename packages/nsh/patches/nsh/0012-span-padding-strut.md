# linux: A span's padding no longer grows its line

A styled span with horizontal padding (an inline code chip) adds an empty attachment at each end. With a fixed paragraph line height, each attachment reserved its span's own box: the span's smaller font with the line height spread evenly around it, as Pango spreads it. That box sits lower than the paragraph's strut, so every line holding a padded chip grew by 1 to 2 pt (23 pt lines measured 24.28 with a 12 pt mono chip in 14 pt text). The span's text itself is already moved onto the strut (`natural_line_heights`).

An empty attachment (a span's padding) now reserves only the paragraph's strut when the paragraph has a fixed line height, as CSS inline padding takes no room in the line box. Attachments with content keep reserving their span's box.
