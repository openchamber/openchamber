# Markdown

`markdown.tsx` registers `TextView` and the chat's `PartText`. Rust parses (`MarkdownPages` in `ext/openchamber-native/src/page_markdown.rs`) and answers with the number of leading blocks that did not change and the blocks after them, so a token costs one block and not the reply. For a streamed part the text never crosses into JavaScript as a whole. `markdown/` draws:

- Pieces are followed by place and kind. Text that got longer is appended to its text node, so a selection in it stays. A block that changed kind is drawn anew, a finished one is never touched.
- `css.ts` has the engine's defaults for a `TextView` without classes. Its rules have no specificity (`:where`), so any utility from `classes` wins. New `classes` other than the root's draw the document anew.
- Tables take React's `fitColumns`. All tables of a layout are read before one is written. While a reply streams, a table is laid out by the browser alone.
- What the app draws (`renderCustom`, images, code and table actions) sits in slots, with owners that end with their block. The object it gets stays the same and its fields follow the text.
- A find uses the CSS Custom Highlight API and changes no element. Like the engine it counts matches in each run of text and in a code block as a whole, and skips a text whose lowercase has another length.
- A growing block keeps its own height, which the app measures, and takes less room by a negative margin.
- Looks of code tokens come from Rust (`tokenLooks`), and types that look alike share a class.
- What can be pressed is a link: `view.press` sets the handler and the role together, because the events piece writes the role itself. `openUrl` decides what may open and rejects `javascript:`, `data:`, `file:` and paths; `href` is set for http, https, mailto and `#` only.

A formula shows its TeX as code (`lacks`). `loop pair tools/nsh-lab/loop/scenarios/page-markdown.mjs` checks streaming, selection, search, links and tables in Chrome.
