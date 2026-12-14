# Fill the editor gutter through the viewport

The styled gutter box is at least as tall as a fixed-height editor, so the background and divider continue below the last line. Number and fold targets still end with the rows.

An editor with `minRows` or `maxRows` keeps its natural gutter height so the viewport cannot feed back into the measurement used to size the editor.
