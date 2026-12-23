# Chat turn projection

## Ownership

This module projects prepared message records into turns, activity summaries
and virtualized transcript rows. [Message preparation](../DOCUMENTATION.md)
owns context folding and notice classification. [Chat scroll](../scroll/DOCUMENTATION.md)
owns the viewport contract, including row identity, answer chunk spacing and
height estimates.

## Invariants

- Ordered messages establish turn ownership because assistant records have no
  parent ID. Replies before an opening message stay ungrouped, while a skipped
  wake notice after a finished reply still opens its turn even before the first
  user prompt in a partial window. Windowed projection follows the full
  projection's opening rules so turn IDs agree; a skipped notice that opens an
  earlier turn requires the full pass.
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
  live parts, the error and the footer belong to it. A notice or report row
  after the last group does not end it (`liveSegmentOf`): the group keeps its
  live rows until the next group or the answer replaces them.
- A preview step carries its group key so the engine can match outgoing
  steps to a group that still shows a preview. Once calls overflow, the
  incoming steps and their parts replace the outgoing calls in one frame.
- The running group has three views (`groupView`): the preview of its latest 7
  rows (the default, header open), every row, and closed. When the preview
  leaves rows out, a muted control at the end of the group's header line
  (`more` on the `turn-group` row) says "Show N earlier" and opens every row;
  with every row shown it says "Show less" and returns to the preview. That choice is the group's
  `groupAllKey` entry; the group's own key is the header: `false` closes it,
  also while it runs, and opening it again keeps the `groupAllKey` choice. Once
  the turn stops running the group reads its own key alone, as every finished
  group does (no entry: closed, `true`: every row).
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
  `lineKeys` names those enclosing folds from outside in, so clicking a line
  closes the corresponding group or reply.
- `keepEarlierReplies` folds nothing: replaced turns stay whole, with their
  wake rows.
- A line is unread when its answer finished after `readVisitBaseline`, the view
  watermark from before this visit; the visit's own views do not move it.
  A tool step's completion time never counts as an answer, even when a new
  prompt starts another turn while the agent is still working.
  The watermark outlives a remount of the list: leaving ends the visit a task
  later (`endSessionVisitSoon`), and a list that mounts again for the same
  session before that keeps it (`beginSessionVisit`). Ended at once, a session
  whose view mounts twice while it opens read its own fresh view as the
  watermark and showed nothing unread. `unreadReply.ts` names the first row of
  the first turn answered since that watermark for the entry landing
  (`lib/scroll/DOCUMENTATION.md`, "Why a session with unread replies opens at
  the first one").
- A report that wakes the agent after an answer opens the turn it starts, also
  when its call has a row of its own, so the turn's duration starts at the wake.
  A session result or workflow report the agent picks up while it works is a
  row inside that turn's work (`../attachSyntheticContext.ts`), so the turn
  folds once, at its answer, with the report rows among the folded items. A
  subagent report stays with its launch until the first explicit follow-up.
  Later reports follow the session result rule.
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
  held turn `buildTimelineRows` keeps the first work row it showed before and
  every item after it, so the six-item window does not drop a row from its
  start, and a turn whose answer lands keeps those rows above the answer. Once
  nothing holds the turn, the next row build returns it to the rule above.
- Answer chunk offsets are valid only when parsed Markdown blocks reconstruct
  the source exactly. Row cutting and size estimation agree with the parts
  MessageBody actually renders, including pages shown in place, so
  estimates describe the content the list measures. Only visible user prompts
  supply sticky headers; notice-opened turns have no prompt to pin.
- A settled answer is cut once per text part. Its offsets are kept in a `WeakMap` keyed by the part object, with the text they were cut from, so a row build parses only the answers it has not cut before, a part that holds another text is cut again, and the entry goes away with its part.

## Decisions

### Why reasoning starts at the first visible character

A provider can open and close a reasoning part without sending any text.
The message bodies, row estimates and group preview all skip invisible
reasoning before splitting a message into rows. Otherwise an empty trace
briefly lifts the transcript and pushes a real call out of a full preview.

### Why turn details are lazy and not eager

Summary, activity and changed files are derived on first read because a long
transcript mounts only a few rows. Hydrated turn inputs stay fixed and changed
messages produce another record, so cached getters remain valid; patch parsing
waits for a finished answer because changed-file details appear only there.

### Why answer cuts are kept per part and not in a bounded cache keyed by text

Every row build asks for the cuts of every settled long answer, in transcript order. A 64-entry map keyed by the text dropped its oldest entry when full, so once the chat held 65 long answers each lookup evicted the entry the next one needed, and every build parsed every answer again: 9.1 ms per build at 65 answers in V8 against 1.3 ms at 64.

A `WeakMap` keyed by the part has no count to outgrow and drops an entry with its part: a build at 200 answers takes 1.6 ms in V8. It relies on a live update keeping the objects of the parts it does not touch (`sync/DOCUMENTATION.md`); a part that comes back as a new object, after a reload or a refetch that changed any part of its message, is parsed once more. The length check runs before the lookup, so short texts take no entry, and the check for footnote and link definitions runs only when a text is cut, so a build that hits the cache scans none of the texts.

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
the last group), so a turn of 150 calls stays under a screen while it runs.
The settings that chose a mode and switched the
live preview are gone. A stored `activityRenderMode` is read only as a legacy
key: `text`, the Expanded mode, becomes `keepEarlierReplies`
(`parseKeepEarlierReplies` in `lib/settings/parsers.ts`).

Two switches came back on top of the one view, both off by default, because the
fold hid things readers used. `keepStepNotes` keeps the text the agent writes
between its steps: `unifiedRows` pins every depth-0 message row whose parts are
all text, so those rows stay while the turn runs and after it folds, and calls
and reasoning fold as before. Pinned rows are outside the six-item window and
the hidden count, as pages are. `expandAllSteps` opens every turn with all its
steps, which is what an Alt-click on a turn's header does for one turn:
`withAllStepsOpen` (`stepExpansion.ts`) fills the expansion map for turns the
reader has not toggled, and a turn they closed stays closed. The raw expansion
state has no entry for a turn shown open that way, so a click reads what is
shown (`toggleFromShown`) and asks for a close; a group's header is read from
its row for the same reason. A mode selector with three choices was asked for
again and declined: the switches change which rows a turn shows, and the view,
its lines and its scroll rules stay one.

### Why groups split by phase and not only by text

Most turns of 20 to 50 calls write nothing between them, so groups cut only by
text come out as one line. Up to 5 look-ups between two edits belong to the
edits, or every edit would be its own group.

### Why a turn that ends in a line has no gap before another line

The last row of a turn carries the turn-end gap (8 px). In a lead session many
turns are one line (a report with no reply) or end in one (a report, then
"Ran 1 command"), and the next turn opens with a line too, so the gap landed
after some lines and not others: 8, 0, 8 down a run of rows that look alike.
`turnRows` leaves the gap out when the turn's last row is a line (a notice
head, a group header, a fold header, or the row of a final message that shows
nothing) and the next entry opens with a notice, a prompt another session sent
included, since it is drawn as the same "From session" line.
The gap stays after an answer's text and before the user's own prompt, where it
separates something.

### Why a turn a prompt cut into keeps its work in view

A prompt sent while the agent works is admitted between two steps and opens a
turn, so the turn before it stops being the last one. Its live group then
closed and its work folded at once: several rows left above the new prompt, the
chat moved by their height, and a moment later the new turn's first rows pushed
it back. `buildHistoryEntries` marks that turn `carriesOn` while the session
works, its last step ended in tool calls, and the turn after it has no finished
answer; `timelineRows` then treats it like the last turn for the live group and
the six-item window. It folds when the next turn's answer is complete, a moment
after that turn's own work folds at the answer's first block: the timeline
entries read the turn record, which does not carry the text being streamed.
Folding it at delivery was the old
behavior; never folding it would leave an answerless turn open for good.

### Why a record waiting in the inbox is not the last turn

A report from a child session or a steer prompt that arrives while a step runs
waits in OpenCode's inbox until that step ends, and the transcript keeps it
below everything already there (`sync/message-ordering.ts`). As the last turn it
would take the live subscription, the live fold and the working state away from
the turn whose reply is streaming above it. `liveTurnIndex` (`waitingTurns.ts`)
steps back over trailing turns that are a pending record with no reply, as long
as the turn before them has a step in flight; that turn is `lastTurnId`, and
`useTurnRecords` hands the waiting ones to `useTimelineRows` as plain entries
after the live one. At delivery the record is the last turn again, in the same
place, and the next step lands under it.

### Why the answer ends the work when it is on screen, not when it starts

The reply's text is drawn by whole blocks while it streams
(`lib/streamTextCommit.ts`), so its first characters put nothing on screen. The
work used to fold on the first character: its live rows left, the chat moved
down by their height, and the reader waited a paragraph for anything to appear,
then the chat moved up again. `segmentActivity` leaves the live message's text
out until `hasShownStreamedText` says a block is shown, `buildSameRows`
(`liveRowParts.ts`) rebuilds the rows at that moment, and the text part paints
it without waiting for its reveal interval, so the fold and the first block land
in one frame. A text part that has ended, or whose message has, is never held.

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

### Why a running group keeps its preview behind a header control and not behind header clicks

The header once cycled the running group through its views: a click opened
every row, the next closed it, the next opened every row again, so the preview
never came back, and a close was ignored while the turn ran because the live
rows drew whatever the header said. A proposal to drop the preview and start
running groups closed was declined: the preview is how the reader follows the
work without a click. The header now only closes and reopens, and the peek at
earlier rows and the way back sit in one control at the end of the header, so
the reader clicks the same spot to go and to return. It sat in its own row at
the top of the group first, but that row was a live row: each new call slid
the group's rows up and the row slid with them and appeared again.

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

### Why a fold label moves by its parts and is not replaced whole

A live group or turn line changes with every call ("Ran 1 command" to "Ran 2
commands · Explored codebase", "Working…" to "Worked · …"), and swapping the
text made the line flicker and the control after it jump. The maintainer's
decision is that clauses come and go smoothly but a number changes at once:
the digits used to roll in masked wheels with a gliding width, written about
44 frames a second for a value that changes once per call, and the maintainer
never asked for counters to move. The views describe
the label as clauses built from the summary's tokens (`ActivityPhrase`: its
i18n key and count), not from the English text, and `diffFoldLabel`
(`engine/native/rows/foldLabel.ts`) compares two updates: a count whose
template keeps its text before the number is the same clause and is swapped
in place with no motion; a translation that moves the number (`Виконано 1 команду` to
`Виконано команд: 2`) is a change of words. A new clause is revealed toward the
line's end behind a 16 px feather with its separator, a clause that leaves
fades and closes, and new words at the head of the label cross-fade the whole
label while its width glides. `FoldLabelMotion` draws this in the native DOM on
one shared frame loop (geometry read once per update, then springs written),
retargets a running motion when the next update lands instead of queuing it,
and puts the label's plain markup back when the motion settles, so a resting
line keeps the parity markup and costs nothing. Reduced motion, a locale
switch, a first paint and a line outside the document replace the text at once.
Parsing the English sentence was the alternative and was rejected: it breaks
in every other locale and in right-to-left text.

### Why a replaced turn reads like the event that woke it

A line that showed only the reply hid that background work caused the turn and
that it was not the final one. It has the shape of a finished subagent or session
row, names its cause first and then, after an arrow, how the agent replied. The
answer to the message that opened the exchange is no event: it has a bubble and
its muted text only. Every fold shows its kind at rest (a stacked sheet with
what the calls did for a group, the bubble for a reply) and its chevron on hover or when open: chevrons at
rest on every row filled the transcript.

### Why a wake reply takes the footer and does not join the turn

A lead woken many times wrote a column of short replies, each closing with the
same model, agent and duration line. A turn whose answer is followed by a wake
turn (opened by a background event or a prompt another session sent, not the
user's own prompt, a compaction or the user's reply; in a session that takes its
prompts from its lead, as `planExchanges` reads it, a prompt from there is the user's) that the same agent, model and variant answer hands its footer on
(`footerMovesOn` on the entry, `buildHistoryEntries`), so the line shows once at
the end of the chain. It hands it on only once the wake reply draws a footer of
its own (a final answer with text, or an error), so a running reply or one that
ends without text never leaves the chain with none. A different replier keeps both footers: the change is the
news. The turns themselves stay split: joining them would rewrite the fold,
the pinned answer, unread landing and the wake lines, all of which assume one
answer per turn.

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
