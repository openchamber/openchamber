# testing: text in `nsh test` is as wide as in a browser

The headless host laid text out with `ApproxTextEngine`: every character 0.55 of the font size wide, lines broken wherever the width ran out. Real text in a proportional font is about a tenth narrower and breaks at words, so a paragraph in a test often had one line more, or one less, than on screen. A test that compares a box's height with a browser's then failed on correct code, or passed only while its text happened to wrap alike under both rules.

`open` of `nsh/test` now uses `MeasuredTextEngine`:

- Each character has its own width: the advances of Noto Sans, which Chromium on Linux resolves `system-ui` to, Regular below weight 600 and Bold from there, for Latin, Cyrillic and common punctuation. Monospace families use one width. Arabic letters have two widths, joined to the next letter and not, fitted to 457 texts Chromium measured (median difference 0.6%).
- Lines break after spaces, hyphens, dashes and around CJK characters. A word longer than its line breaks inside. Spaces at the end of a wrapped line take no room.
- Lines, carets, hits and selections follow the laid-out lines; the old engine reported one line for any text.

Over 10,175 single lines Chromium measured in the regular weight, the median width differs by less than 0.01%. Kerning and the shaping of other scripts are left out, so a line can differ by a few percent.

A line's height, baseline and an attachment's place on the line come from `ApproxTextEngine` as before. `Headless::start`, `start_with_link` and the crates' own Rust tests keep `ApproxTextEngine`. Nothing in the app contains either engine.
