# Transcript engine (prototype)

An exploration on `explore/transcript-engine`: the chat transcript rendered by
a DOM engine instead of React. It is off unless the page has
`localStorage['openchamber.transcriptEngine'] = '1'` when it loads
(`engineFlag.ts`); with the flag off nothing here runs.

## Ownership

The engine owns the transcript's rows inside the chat scroll node: building
them from the directory store, updating them as parts stream, revealing a
reply a block at a time, and following the end while a reply grows.
`EngineTranscript` (React) owns the scroll node itself, the list header and
footer (React siblings around the engine's list node), and the theme's syntax
variables. Sync, the store and the event pipeline are
unchanged: the engine reads the same per-session change feed
(`subscribeDirectorySessionMessages`) the React hooks read.

## Invariants

- A streamed flush costs a lookup per changed message. A row updates only when
  its message record or its parts array changed identity; a part view writes
  DOM only when what it shows changed (a tool row compares status, title and
  description; a text part reveals at most every 400 ms).
- A reply is revealed with the React path's policy: `commitStreamedText` (the
  last finished block, at most 1500 characters held) on a 400 ms throttle,
  never shrinking while it streams, and the whole text once the part ends.
- Markdown is parsed only from the start of the last block. Blocks before it
  keep their DOM. A sealed last block (a closed fence, a heading, a rule) is
  not parsed again; a paragraph, list or table can take more lines and is.
- The DOM carries the same classes and `data-*` contracts the React rows write
  (`data-message-id`, `data-turn-id`, `data-turn-row`, `data-chat-quote-root`,
  `data-streaming-reply`, `data-oc-code-source`, `data-streamdown`), so the
  stylesheet, search highlighting, quoting and the profilers read it unchanged.
- Rows off screen skip style, layout and paint with
  `content-visibility: auto` and keep their last measured size
  (`contain-intrinsic-size: auto`). Text stays in the DOM, so native selection,
  Cmd+F and the accessibility tree keep working.
- The follow glide is the production spring (`lib/scroll/followGlide.ts`), aimed
  once per frame in which text grew; new rows land as instant jumps, as the
  React path's list hold does. A reply taller than the viewport stops the
  follow at its start (`resolveFollowStop`), and the landing finishes on its
  own state. A wheel up releases both; returning within 40 px of the end
  resumes following.
- Links get an `href` only for `http`, `https` and `mailto`.
- Streaming text never shrinks on screen: a reveal shows a commit only when it
  extends what is shown.

## Decisions

### Why a DOM engine and not more memoization

On the stand (`perf/agent-20tools-300cps`, headed Chrome, M5) the renderer
process used 11% of a core while a turn streamed, after the React-level work
in the `perf(chat)` commits. Of that, the main thread was about 5%, of which
React's render and commit were about 1.7%, and V8's garbage collector threads
another 3 to 4%: the allocation the store, React fibers and per-flush
derivations make 10 times a second. Memoization cannot remove the commit and
the allocation of a component tree that is asked to render; an engine that
compares part identity and writes a text node does not allocate per flush.

### Why parsing restarts at the last block and not at the delta

Commonmark is not incremental at the character level: a line can turn the
paragraph above it into a heading (setext) or a list item into a loose list.
Every construct that can change is inside the last top-level block, so
re-parsing that block is exact and costs the length of one block.

### Why `content-visibility` and not unmounting rows

Unmounting off-screen rows is what LegendList does, and it is what costs a
scroll through history: each remount restyles, lays out and parses Markdown
again (`lib/scroll/DOCUMENTATION.md`, "Scrolling A Long Transcript"). Skipping
rendering keeps the DOM and its text, which Cmd+F, selection and the
accessibility tree need. Memory then grows with loaded history; the history
loader already bounds it to a window of turns.

### Why the header and footer stay React

They hold interactive, stateful UI (Load older, session errors, forms in the
chat, the composer inset spacer) that changes rarely. They render as React
siblings of the list node rather than portals into detached nodes: the
footer's composer inset reader registers on mount and has to be connected
then. Interactive parts inside rows (tool expansion, permission prompts, UI
blocks) are the case for portals into engine-owned row nodes.

## Prototype gaps

Not drawn yet: reasoning parts, file and image parts, the turn footer
(model, agent, duration), expandable tool rows and their output, the table
controls and the code block's wrap toggle, user message actions beyond the
timestamp, Activity Grouped and Collapsed folds, sticky prompts, the
scroll-to-bottom pill and session scroll memory (the column's scroll hook is
not registered), "Load older" paging, the revert cutoff (a staged revert
does not hide reverted turns), the external-link confirmation, streaming
state from the streaming store (the engine reads `time.completed`, so a
record a hard stop left open keeps its last paragraph held), and the
follow stop for a reply whose final block makes it too tall. The plan for each is in the report
that introduced this module.
