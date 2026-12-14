# Draw outside unordered list markers as shapes

`TextView` now paints unordered list markers with the same view primitives on
all graphical targets. A bullet takes the list text color and sits outside the
content, at its inline start. The first unordered level uses a disc, the second
uses a circle and deeper levels use a square. An intervening ordered list does
not count toward unordered depth. Numbered markers and task controls keep
their existing renderers.

Chromium 158 at device scale 1 paints the following disc bounds with the Linux
system UI font and a 23 px line box. Coordinates are relative to the inline
start and top of the item, in left-to-right text.

| Font size | Left | Top | Diameter |
| ---: | ---: | ---: | ---: |
| 12 | −15 | 10 | 4 |
| 13 | −16 | 9 | 5 |
| 14 | −17 | 9 | 5 |
| 16 | −18 | 9 | 6 |

The measured font ascents are 13, 14, 15 and 17 px. The engine uses the
corresponding system UI font proportions, then Blink's integer ascent math:
`offset = floor(2 * ascent / 3)`, `diameter = floor((offset + 1) / 2)` and an
outside inset of `offset + 7`. The top combines the line box's leading and
`floor(3 * (ascent - offset) / 2)`. The outline extends 1 px beyond the disc
box on each side. NSH uses these geometries in logical points and lets each
host rasterize the view.

The graphical marker's semantic text supplies the existing accessible and
copyable prefix without painting a font glyph. A long list's deferred runs
also keep the text needed for copying; graphical markers mount with their
visible rows. The terminal still renders its markers as text.
