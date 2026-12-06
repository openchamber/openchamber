# Chat turn projection

## Ownership

This module projects prepared message records into turns, activity summaries
and virtualized transcript rows. [Message preparation](../DOCUMENTATION.md)
owns context folding and notice classification. [Chat scroll](../scroll/DOCUMENTATION.md)
owns the viewport contract, including row identity, answer chunk spacing and
height estimates.

## Invariants

- Ordered messages establish turn ownership because assistant records have no
  parent ID. Replies before an opening message stay ungrouped. Windowed
  projection follows the full projection's opening rules so turn IDs agree;
  a skipped notice that opens an earlier turn requires the full pass.
- Re-projecting a single turn preserves its first non-assistant record as its
  opener, even when that record is a notice whose preceding answer lies outside
  the input. Full ordered records retain hidden user prompts merged into the
  turn, so their replies keep their ownership.
- Live-tail resolution reads live parts for every assistant message in the
  turn. A previous step's record can lag after the stream advances, and using
  it drops completed tool parts before remounting them with another reveal
  animation. An empty live array is ambiguous and cannot erase populated
  record parts; attached notice rows retain their placement around live parts.
- Unchanged message/live-parts pairs, history entries and timeline rows retain
  their object identity, and unchanged row arrays retain theirs. Display
  normalization and row memoization depend on these references. Earlier
  assistant text is cached by its settled parts array so live updates do not
  reread every completed step; the last assistant record carries that text for
  whole-reply copy and export.
- Projection cache entries hold weak references because projections contain
  message and part references and must not retain evicted transcripts. Cache
  versions use each message's info reference and parts-array reference; store
  updates replace these objects, so in-place mutation invalidates the contract.
- A queued prompt alone does not retire the preceding live turn. Final-answer
  lookup skips trailing compaction, synthetic, skill and shell records and
  uses assistant completion, because intermediate summary text is not proof
  that the turn finishes.
- A busy/retry status or explicit retry notice suppresses only the latest
  same-session assistant error with OpenCode `retry` evidence when its completed
  time, or retry time when completion is absent, is newer than that session's
  last idle time. A missing idle marker means no settled boundary is known, so
  active retry evidence is accepted. Busy alone adds no fallback; only explicit
  retry notices retain fallback or synthetic notices. The display copy retains
  its parts and leaves the stored error alone; previous and unmatched errors
  remain terminal.
- A turn containing only subagent calls or session notices keeps those rows
  visible without a fold. Pages, proposed workflow runs and earlier
  text containing a UI block remain visible in chronological order; the final
  answer's text remains the answer. An `openui-lang literal` fence stays a code
  sample.
- A turn's work is drawn one way (`unifiedRows` in `timelineRows.ts`): its
  parts in order, with runs of calls of one phase (`activityGroups.ts`) behind
  one line. Text, notices, subagents, questions, background commands and what is
  shown in place stand alone. A group's key is its first part, so it stays open
  while it grows. While the turn runs, the last phase draws its latest 7 rows
  below its line (cut inside a message when needed: whole messages made its
  height jump), and the last piece of the last message always draws, because
  live parts, the error and the footer belong to it.
- A turn still running, or the last turn left without an answer, shows its
  latest six items (a group line with its rows, or a standalone row); a turn
  with an answer or a later turn shows none. What is hidden sits
  behind the turn's fold header, a `turn-fold` row that is one line and draws
  nothing else. It is there from the turn's second item on, so the fold that
  closes the turn has a row to close into and a seventh item replaces the first
  without adding a line. The row carries `live` (the last turn while the session
  works and no final answer exists) and `hiddenItems` (how many items the window
  left out). The line says Working while `live`, then Worked and the summary,
  and ends with the count of folded items when there are any. The final
  answer, pages and UI blocks shown in place, and the last row of a turn
  without an answer (it holds the error) are never hidden: they stay rows at
  the place they ran, and no row moves to the answer. The fold's state is
  kept per turn by `useTurnExpansion`: no entry (the rule above), open (`true`,
  every item) and closed (`false`, the header alone), in that order on click.
  An Alt-click opens the turn with every group open too (`deepExpansionKey`),
  groups that arrive later included, for a reader who wants each call in
  order; a group the reader toggled by hand keeps its own state, and closing
  the header drops the deep state.
  A turn with one item has no header: the header would replace one line with
  another and add a click.
- The Steps setting (`activityDisplay`) changes only what the rules above hide
  by default. Compact is those rules. Show notes pins every top-level row that
  holds assistant text (`noteRows` in `timelineRows.ts`), so neither the
  six-item window nor the fold after the answer hides what the agent wrote
  between steps; calls, and the reasoning absorbed into their groups, fold as
  in Compact. A note right above the final answer carries `beforeAnswer`,
  which leaves a gap under it, so the answer does not read as one more note. A pinned note does not release a held turn's window (see the
  held turn below). When
  the answer lands under Show notes, kept notes sit between the calls that
  leave, so the settled fold skips its motion: it moves every row below the
  header by the height of one block under it. Expanded opens every turn and
  group the reader has not toggled: a missing entry reads as open. The fold
  row carries `open`, and its header click asks for the opposite
  (`{ open: !row.open }`), so the first click on a turn open by default closes
  it; a group's motion takes its direction from the same flag. An open fold
  hides nothing, so revealing a message never opens it again
  (`useTimelineRowIndexes`).
- A turn folds to its header when its final answer lands, with the fold's
  close motion (`settledFold` in `hooks/useFoldMotion.ts`): the maintainer's
  decision is one line above the answer, and a motion that shows the work
  folding instead of the answer jumping up. The motion plays when the fold
  row's `live` goes from true to false and rows of its turn leave in the same
  change.
- An exchange (`exchanges.ts`) runs from what the user wrote to what they write
  next. Only its newest finished answer stays whole; earlier turns become lines.
  A turn without a finished answer replaces nothing;
  of failed turns after it only the last stays whole. What opens an exchange (a
  prompt, a digest or page reply, a compaction) keeps its own row above its line. A turn showing a page, a
  waiting form or a UI block never becomes a line, and neither does a turn of
  the latest exchange that offers a command (a runnable fence) nobody has
  started: it is addressed to the reader as a card is. Once the reader writes
  next, the exchange is behind them and such a turn folds. A prompt of another session
  stays inside the exchange, except in a session that works for another one.
- Nothing folds under the reader: a turn seen unreplaced during the visit stays
  open until attention leaves, the user writes next, or the session is opened
  again, and a selection or open comment in it holds it longer
  (`timeline/useSupersededTurns.ts`). A line the user opened stays open.
- `depth` counts the folds a row sits in (an opened group or reply line);
  `NestedRow` draws its indent and lines. The turn's fold adds no depth: the
  rows it shows stay at the turn's indent, with no side line. Turn rows keep
  that wrapper at depth 0, so a live call joining a group is not remounted.
- `keepEarlierReplies` folds nothing: replaced turns stay whole, with their
  wake rows.
- A line is unread when its answer finished after `readVisitBaseline`, the view
  watermark from before this visit; the visit's own views do not move it.
- A report that wakes the agent after an answer opens the turn it starts, also
  when its call has a row of its own, so the turn's duration starts at the wake.
  A report the agent picks up on the way stays with its call.
- Text is drawn only in the row of the message that wrote it, text holding a
  UI block included, so a message's quote roots are that message's own rows.
  A quote root's stream leaves out the quote roots nested in it
  (`lib/chatQuoteAnchor.ts`).
- The scroll anchor is a message, by id and slice (`MessageViewportAnchor`).
  It lives in memory only (`lib/scroll/sessionScrollMemory.ts`), so no stored
  anchor from another build is ever read.
- Answered forms normally fold like completed steps, but a form after retained
  text keeps its answered-summary line so the question still separates that
  passage from the reply. Settled secret cards have no such summary and fold.
- Tool metadata parsing accepts only fields with meanings established by the
  edit and patch renderers, including older MCP and plugin field names.
  Malformed fields cannot discard unrelated valid calls. Tool paths are already
  resolved and assistant messages supply no working directory; a write without
  a result diff still obtains its path from the input. Renames preserve an
  already touched file's identity and first-touch order.
- A turn's work stops leaving the view while the reader acts on its text. A
  turn is held while a selection is anchored in one of its rows or a row of it
  holds an editor (`isTurnHeld` in `timeline/useSupersededTurns.ts`: a
  `textarea` or a `contenteditable`, such as the inline comment box). For a
  held turn `buildTimelineRows` keeps the first unpinned work row it showed
  before and every item after it (a pinned row such as a page or a kept note
  says nothing about where the window started, and the rows hidden above the
  window stay hidden), so the six-item window does not drop a row from its
  start, and a turn whose answer lands keeps those rows above the answer. Once
  nothing holds the turn, the next row build returns it to the rule above.
- Answer chunk offsets are valid only when parsed Markdown blocks reconstruct
  the source exactly. Row cutting and size estimation agree with the parts
  MessageBody actually renders, including pages shown in place, so
  estimates describe the content the list measures. Only visible user prompts
  supply sticky headers; notice-opened turns have no prompt to pin.

## Decisions

### Why turn details are lazy and not eager

Summary, activity and changed files are derived on first read because a long
transcript mounts only a few rows. Hydrated turn inputs stay fixed and changed
messages produce another record, so cached getters remain valid; patch parsing
waits for a finished answer because changed-file details appear only there.

### Why file pills open the turn diff and not a tool-only diff

The file list and available line counts come from the turn's own edit, write
and patch calls. Pills open the snapshot-based session turn diff, which can
also describe write results and delegated edits absent from those call patches.

### Why retry suppression checks the current assistant and idle time

A retry status can overlap the failed assistant message's saved error, and a
stopped message can retain retry metadata. The latest same-session message's
completion or retry time and the session idle marker share OpenCode's event
clock. The message time must follow the authoritative idle time; without an idle
marker, active retry evidence has no settled boundary to compare against.
Clearing only the display copy's error preserves sync state, partial content and
terminal notices for unmatched messages.

### Why a whole-call patch replaces per-file counts

A top-level patch describes the whole call, so adding its counts to per-file
numbers double-counts edits. Its counts belong to a single file only when the
call touches one file; multi-file calls retain unknown per-file numbers.

### Why one view and not Collapsed, Grouped and Expanded

Three modes meant three height behaviours for the scroll rules to serve, and
only Collapsed kept a long turn short enough for its answer to land on screen.
The single view takes Grouped's lines (the maintainer's preference for how work
reads) and Collapsed's bound on height (at most six items and the live rows of
the last group), so a turn of 150 calls stays under a screen and the transcript
needs no scroll while it runs. The settings that chose a mode and switched the
live preview were removed with the modes; the Steps setting (below) brings
opt-in Show notes and Expanded back on top of the single view. A stored
`activityRenderMode` is read only as a legacy key: `text`, the Expanded mode,
becomes `keepEarlierReplies` (`parseKeepEarlierReplies` in
`lib/settings/parsers.ts`).

### Why a Steps setting and not only the single view

Compact hides the text the agent writes to the user between steps once the
answer lands, and that text often holds findings and decisions the answer
builds on. Compact stays the default, and Show notes and Expanded are opt-ins
for a reader who would rather pay the height. Show notes pins text and not
reasoning: reasoning is absorbed into the groups, and pinning it would split
them at every thought of a model that reasons between calls. The setting is a
new key, `activityDisplay`: `activityRenderMode` still derives
`keepEarlierReplies`, so reusing it would turn that setting on by accident.

### Why groups split by phase and not only by text

Most turns of 20 to 50 calls write nothing between them, so groups cut only by
text come out as one line. Up to 5 look-ups between two edits belong to the
edits, or every edit would be its own group.

### Why the fold's header is a line and not a preview of the work

The alternative was a header with a body of its own: while the turn ran it
drew a trimmed window of the latest rows inside the fold's row and moved the
turn's pages out of their steps to sit under it. That body needed a height
floor, a glide and a selection hold of its own, apart from the ones the list
has for rows. The work is drawn as list rows like any other, and the six-item
window is a rule of the row build, so the header draws one line and the list
measures the rows and keeps the reader's place among them.

The line says Working while the turn runs. Once it settles it says Worked and
counts the turn's calls the way a group line does; a settled turn with no call
to count held only thinking, so it says Thinking. The word Activity said
nothing about the work.

### Why the close motion keys on the fold's `live` flag

Rows also leave a turn when the window moves on as a seventh item arrives and
when the reader closes the header, and neither is the turn settling. `live`
turns false in the same row build that finds the final answer, on a fold row
that keeps its key, so comparing it between two builds names that moment
without reading message state. A stopped turn turns `live` false too, but it
keeps its window, no row leaves, and nothing plays.

### Why a summary has five fixed words and not a count per tool

A fold or group line says what the calls did in at most five words, in this
order: changed files, commands run, subagents used, explored codebase,
searched the web (`countActivityGroup`). A command is anything that acts: a
shell call, an MCP tool, a code mode script. Reading and searching the code
is one fact without a number, and calls that keep the agent's notes or ask
the user (todo, question, plan, memory) are not counted. A line of counts per
tool and per MCP name ran past the row and ended in an ellipsis at every
width, and failures stay inside the steps. A run of only uncounted calls says
how many steps it took, so a line is never empty.

### Why a replaced turn reads like the event that woke it

A line that showed only the reply hid that background work caused the turn and
that it was not the final one. It has the shape of a finished subagent or session
row, names its cause first and then, after an arrow, how the agent replied. The
answer to the message that opened the exchange is no event: it has a bubble and
its muted text only. Every fold shows its kind at rest (a stacked sheet with
what the calls did for a group, the bubble for a reply) and its chevron on hover or when open: chevrons at
rest on every row filled the transcript.

### Why one answer stays whole and not the direct answer too

The reader sees the direct answer until something newer arrives. Keeping it as a
second rule left two open replies of which the first was often out of date.

### Why a reply folds out of sight and not when a newer one finishes

The newer one often finishes while the reader is inside the older one. Folding on
the same attention signal that decides what counts as read keeps the two in step.

### Why the fold yields while the reader acts on its work, and not the other way round

Both automatic behaviours remove rows: a settled turn keeps only its header
above the answer, and the live window drops the items older than its newest
six. The inline comment editor lives in the message body it quotes, so folding
under it closed the box and lost what was typed. Holding the rows keeps one
comment surface and one draft where moving the editor into the composer would
make two, and it keeps a plain text selection mounted while the reader copies
it. The hold keeps the window's first row where it was and does not open the
whole turn, because letting the dropped rows back in would move the content
the reader is pointing at.
