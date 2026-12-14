# linux: a space between fallback characters takes the first family's space

In a paragraph of Arabic or Hebrew set in a family list whose first font lacks those scripts (Noto Sans), the letters come from a fallback font (DejaVu Sans, Liberation Sans). Pango itemizes the spaces between those words with the letters, so they take the fallback font's space, which is wider: an Arabic line came out 9.7 pt wider than Chromium's and a Hebrew line 1.5 pt. Chromium falls back per character, and a space is in the first font, so it takes that font's space.

A span whose text is not ASCII now gives its runs of U+0020 a font description with only its first family. Spaces in Latin text already took that font; nothing changes there.
