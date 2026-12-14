# base: Give a TextView's app the `srcset`, `sizes` and `<picture>` sources of an image

A README or an HTML page often ships its images for several screens: `<img src="a.png" srcset="a@2x.png 2x">`, or a `<picture>` with a `<source media="(prefers-color-scheme: dark)" srcset="dark.png">` before its `<img>`. A browser picks the candidate for the screen's density, the layout's width and the appearance. A `TextView` keeps only `src`: the HTML reader drops `srcset` and `sizes`, and `<source>` is one of the elements it drops, so an app drawing the images itself (`renderImage`) can't pick either, and a dark-mode logo shows its light variant.

This adds to `Image` (`TextViewImage` in JS), read from HTML (an HTML document, or HTML in Markdown):

- `srcset` and `sizes`: the `<img>`'s attributes as written.
- `sources`: the `<source>`s before the `<img>` in the `<picture>` it is in, in order, each with its `srcset`, `media`, `type` and `sizes` as written (a source without a `srcset` is left out). Empty outside a picture.

All three are absent from the JSON when empty, so documents without them serialize as before, and an app that does not read them sees no change. The view itself still draws `src`: picking a candidate needs the screen's scale and the layout's width, which the app has. An app tells a patched engine from an older one by the fields being present on an image that has them.

Before submitting, verify:

- `<img src="a.png" srcset="a.png 1x, a@2x.png 2x" sizes="50vw">` gives `srcset` and `sizes` as written; Markdown's `![](a.png)` gives neither.
- `<picture><source media="(prefers-color-scheme: dark)" srcset="d.png"><source type="image/avif" srcset="a.avif"><img src="l.png"></picture>` gives the image `l.png` with both sources in order, `type` as `type` in JSON; a `<source>` after the `<img>` is not in it.
- The JSON tests of `Image` still pass unchanged (empty fields are skipped), and the TS declaration lists `TextViewImageSource`.
