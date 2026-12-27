# A summary in its surroundings, and a heading in a summary

React's `<summary>` has no color of its own: in a quote it is as muted as the
quote, in an alert or a list it is as their text. TextView's app could only
give every summary one color. The new part `outerSummary` styles the summaries
outside quotations, alerts and lists, after `summary`.

`<summary><h3>Title</h3></summary>` was read as bold text. `Block::Details`
now keeps the heading's `level`, and the summary's text takes that heading's
parts inside the summary's line, without a heading's margins. The page's
Markdown reads the same `level`.
