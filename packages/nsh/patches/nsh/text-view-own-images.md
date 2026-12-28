# Style HTML images that stand in a Markdown document itself, and images in a line

`<img src="a.png">` alone between blank lines of Markdown has no element
around it: in a browser it is a child of the document, not of a paragraph. A
stylesheet that gives every child of the document a margin gives it to the
image, and because the image is inline that margin does not collapse with its
neighbours' as a paragraph's does. `TextView` read it as a paragraph, the same
as `![](a.png)`, so an app could not tell them apart.

- `Image::own_block` (`ownBlock` in JS) marks such an image. An image inside
  `<p>`, `<a>`, `<div>`, a list item, a quote, a footnote or a container is not
  marked. `OpenElements` follows every tag of the document's HTML blocks, so
  this also holds when blank lines split an element (`<table><tr><td>`, a blank
  line, the image). A growing text is not split while an element is open. It is
  left out of the JSON when false.
- `ownImage` styles the paragraph of marked images, after `paragraph`.
  `ownImageAfterHeading` and `ownImageAfterOwnImage` follow it, because the room
  above depends on what the block before already leaves.
- `image` now also applies to the view around the app's own image
  (`renderImage`) when it is in a line of text, so `align-middle` can put the
  image's middle on the text's, as Tailwind's preflight does. It did nothing
  there before. An image on its own does not take it.

Without classes or styles for them nothing changes.
