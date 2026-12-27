# A copy on the web carries HTML

The web player wrote only `text/plain` on Ctrl/Cmd+C, so links, lists, tables
and code pasted into a document as bare text. The runs are positioned boxes, so
the markup of the page says nothing of the structure they draw.

- `Element::copy_as(…)` (internal, `Prop::CopyAs`) names what a view is in a
  copy: `p`, `h1` to `h6`, `ul`, `ol`, `li 3`, `li checked`, `td ROW COLUMN SPAN ALIGN`,
  `pre LANG`, `hr` and so on. It draws nothing and changes no role. The
  Markdown view sets it on its blocks.
- `copyText` in `web/nsh.js` builds `text/html` from it (`copiedHtml`). Bold,
  italic, struck and code text come from the look of each run, links from the
  drawn `a`. Controls, classes and styles are left out.
- A copy of code alone gets no HTML, as in OpenChamber's React app.
- `within NAME`: a copy that stays inside the view is wrapped in an element
  with that attribute. The Markdown view uses `data-openchamber-copy`, by which
  OpenChamber's composer pastes the plain text.

It also takes the line numbers of code out of the plain copy: they are chrome,
and digits alone are no list marker.

The native apps' own `SelectionModel::html` is unchanged.

Tested: `web/selection-browser.test.mjs` ("a copy gives the structure its views
name as HTML") and `selection.rs` (`a_line_number_is_no_marker`).

Drop this patch when the engine writes `text/html` for a copied selection with
its lists, tables and code.
