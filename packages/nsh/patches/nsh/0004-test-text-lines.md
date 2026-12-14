# testing: Report a text view's laid-out lines to a test agent

A test agent outside the host can ask where a range of a text is (`text_bounds`) but not how the text was laid out: where each line's baseline is and which font draws each run. Comparing a native screen with a browser's needs both. A browser reports a text's box from the font's ascent above the baseline to its descent below, so a box built from the line's height sits a few points off, and a glyph the primary font lacks comes from a fallback font that only the run knows.

This adds `SceneQuery::TextLines { id }`: for each line its character range, box and baseline, and for each run on it its characters, the font's description (with its file when Fontconfig knows it), ascent, descent, direction, whether it is an ellipsis, and the color, weight and italic it is drawn with. `Native::text_lines` returns `None` by default; the Linux host fills it from the layout it draws. Other platforms can follow with the data their layouts already keep.

I dumped a monospace diff and a right-to-left label on GTK with it: the baselines and run fonts match what the host draws, and boxes built from them equal Chromium's inline boxes for the same text.
