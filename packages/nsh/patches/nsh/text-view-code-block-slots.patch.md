# base: Let apps place content beside a code block's actions and below its code

A code block's actions are the engine's own: an app cannot put its own
button in that row, before the wrap and copy actions, without drawing the
whole block itself (`renderCodeBlock`) and losing its selection, search and
highlighting. Nor can it draw content below the code inside the frame
(a command's output panel).

`TextView` now takes two render props, given each code block's key, language
and code:

- `renderCodeBlockBeforeActions`: content in the header row just before the
  actions (or before them in the floating actions when there is no header).
- `renderCodeBlockBelow`: content inside the block below its code.

Both apply only once the document has stopped streaming
(`MarkdownOptions::streaming` is false), so a streamed reply does not draw
controls for content still arriving. The code keeps its own text, selection,
search marks and highlighting.
