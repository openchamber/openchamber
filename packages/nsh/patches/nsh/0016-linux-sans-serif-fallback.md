# linux: a sans-serif font list falls back as Chromium's does

On Linux, a `fontFamily` list resolves every system family (`system-ui`, `sans-serif`, `-apple-system`) to the desktop's UI font. Two things then differ from Chromium:

- The UI font can name a family that is not installed (`Cantarell`). Pango skips it in a list and takes the next named family, where Chromium takes the font Fontconfig substitutes. The engine now resolves the UI font to the family Fontconfig draws it with once, when the text engine starts.
- A character the UI font lacks (Hebrew or U+2212 in Noto Sans) comes from Fontconfig's first font that has it (DejaVu Sans). Chromium takes it from its default sans-serif font on Linux, Arial, which Fontconfig gives as Liberation Sans. A list with an unquoted `sans-serif` now ends with `Arial`.

Latin text keeps the UI font. Text with no `fontFamily` and text inputs are unchanged.
