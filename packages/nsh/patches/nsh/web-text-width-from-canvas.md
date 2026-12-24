# Measure text on canvas where canvas agrees with the DOM

The web text engine measured each new string in a hidden span and forced a
layout of the page for it. A click in Settings forced about 110 of them.

`measureText` on canvas forces no layout but does not always give the width
the DOM draws. It has no numeric variants, it can place hinted glyphs in
another way, and it draws the system font of Apple's platforms at another
optical size from about 18 px on.

`canvasWidth` in `nsh.js` therefore lays out a few lines in each font once per
script and pixel ratio, and compares them with canvas. When all of them agree,
canvas measures the later strings of that script in that font. A font that
loads makes it compare again.

These still use the hidden span:

- fonts whose lines differ, such as Helvetica on macOS with its kerning
  around spaces
- text above 17 px
- text with numeric variants or font features
- scripts other than Latin and Cyrillic, and Cyrillic beside brackets or a
  slash, which canvas shapes apart from the letters

Chrome rounds a run up to 1/64 of a device pixel. Canvas widths are rounded
the same way, and can be off by that one step.
