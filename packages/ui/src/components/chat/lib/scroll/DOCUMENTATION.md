# Chat scroll

The transcript is the engine's list (`components/chat/engine/transcriptList.ts`, rows in normal flow inside the chat scroll node), and `useChatTimelineScroll` owns how it scrolls. These files hold the scroll logic: anchoring, end-keeping, restore and the mobile keyboard glide.

## Invariants

- Reading-position memory is scoped to runtime, directory and session. A
  session left at its live end has no remembered anchor and reopens at the end;
  missing geometry during detach preserves an existing anchor.
- Restore anchors name a message and its row slice as well as an offset.
  Pixel offsets alone become invalid as history windows and row measurements
  change. Restore reasserts alignment until measurements stabilize within its
  frame limit, because one write can be invalidated by the next measurement.
- Anchor capture compares mounted messages by their visible positions because
  pooled DOM order can differ from timeline order. A sticky header touching the
  top edge reports its pinned position rather than its turn's true start, so
  it cannot supply that start. Remembered selection offsets are clamped when
  streamed text shrinks under an endpoint.
- Zero-height row measurements count as one pixel so existing rows cannot look
  like an empty transcript. End detection uses a narrow band so a reader well
  above the end remains free to read.
- An upward wheel consumed by a nested scroller leaves the timeline's follow
  state alone. Modified keys remain shortcuts. A middle-button press outside a
  nested scroller releases follow because platform autoscroll can move the
  transcript without further wheel events.
- The navigator's active turn is the owner of the last row above the reading
  line at half the viewport. This monotonic boundary avoids visibility-ratio
  flips inside long turns; its pinned zone matches the transcript's bottom
  spacer so the final prompt becomes active even if it cannot cross the line.
- A native glide gets a short start allowance because it can begin moving a
  frame or two after issuance. Spring writes read back the browser's rounded,
  clamped position so those differences cannot look like an outside scroll;
  spring timing keeps successive landed blocks in one continuing motion.

## Decisions

### Why retired scroll content clears in a microtask and not a frame

A scroll event target can retain an old timeline until Chromium renders again,
and a suspended webview may not render another frame. Cleanup waits for React
detach and Markdown cache capture in a microtask, then clears only a detached
node that is no longer current, because ref reattachment and Strict Mode can
reuse it during the commit.

### Why the scroll spy reads turn positions live

The active turn (`scrollSpy.ts`) is the last turn whose top is above the
reading line. The spy keeps its turn nodes in document order, which in normal
flow is vertical order, and finds that turn with a binary search over live
`getBoundingClientRect` reads: a few dozen reads per frame however many turns
are mounted. It used to cache every turn's offset, re-measure all of them
after any change below the scroll node and observe each turn's size; while
scrolling or streaming a long session that was about 9 ms/s of forced layout
reads on an M5. Only the scroll node's size and its mutations schedule a
check; a register or unregister re-sorts the nodes.

### Why keyboard glide targets wait for geometry

The next frame observes the keyboard strip, composer slot and tail spacer after
their geometry lands. Showing follows the current end and retargets growth
within the time left; hiding keeps geometry until settlement and subtracts the
strip and composer shrink from its destination, so the final clamp adds no jump.
Transform motion and sticky-header handover remain governed by
[the composer's mobile choreography](../../composer/DOCUMENTATION.md#webkit-rules-for-the-keyboard-choreography).

## Keeping the end

- **The end is where the scroll node ends.** Rows are in normal flow, so `scrollHeight` and the rows' measured bottoms agree in the frame they change; the list's state (`getState()`) reads them from the DOM. A width change re-wraps rows and the browser lays them out in the same frame; the end is `scrollHeight - clientHeight`, and the hook reaches it with `scrollToEnd()`, which first applies a pending touch correction.
- **The list footer counts.** The footer ends with a spacer (10vh on desktop, 40px on mobile); its size arrives through `onListMetricsChange` from a resize observer on the footer. Ignoring it leaves the viewport about 80px short of the end.
- **End-keeping is ours, not the list's.** `MessageList` passes `maintainScrollAtEnd={false}`: the library's option did not keep the viewport pinned while one tail row grew during streaming. At rest the hook's pin is a same-frame `scrollTop` write, and it holds the measured end through a width resize. While a reply streams, `followEnd` glides instead (the reply lands a block at a time, at most every 400 ms, see `lib/streamTextCommit.ts`): once per frame it aims the follow glide (`followGlide.ts`) at the end, and jumps to one screen above the end first when the viewport is further behind. The glide is a critically damped spring that writes `scrollTop` once a frame, and a new aim keeps its speed, so landing after landing reads as one motion. Readers with `prefers-reduced-motion` get an instant scroll instead of the glide. Scroll the node directly: `list.scrollToEnd()` per chunk goes through the library's programmatic-scroll bookkeeping and roughly doubles frame production.
- **The glide yields to other writers.** A glide that finds the viewport moved by anyone else (the list keeping a row in place, a wheel, a resize) stops where it is and checks where it stands as a landing would (twice at most between two growths); the next growth aims it again.
- **The list's state is the DOM's.** `getState()` reads `scrollTop`, `clientHeight` and `scrollHeight`, so a gesture handler sees a scroll the browser already applied: Chrome scrolls a wheel before the page's passive wheel listener runs. A gesture that finds the reader off the end therefore takes the pin off itself (`onManualNavigation`); a later at-end report would find nothing changed, and scroll-triggered history loading, which waits for the pin to go, never started. In the follow frame, a glide still moving toward an end that has not moved is left to finish (`isHeadingTo`). Where it lands is checked only as a last resort: a gap of up to 4 px (`FOLLOW_LANDING_SNAP_MAX_PX`) closes with an instant write, too small to see, and anything larger goes through the follow rules again instead of a visible second glide. A native `scroll` listener that needs the current offset reads the node.
- **The follow stops at the start of what outgrew the screen.** A live turn grows past the screen, and following its end would scroll away what the reader wants to read from the top. `findFollowStops` names where the follow may stop, top first: with Activity Default set to Collapsed, the end of the reader's message (the start of the live turn's work, the topmost of the turn's rows after its prompt row, `[data-turn-row]`, so the compact work and the answer land right under the top edge; Grouped draws the work at full height, and a stop there left the reader at the turn's top while new groups arrived below); in both modes, the start of the reply being written (`data-streaming-reply` on `AssistantTextPart`, with a 16 px gap). With the sticky user header setting on, both starts land under the turn's `data-turn-sticky-header` instead of the top edge, so the message stays on top; when an answered question card of the turn (`data-question-sticky`) stands above the start, it has taken the prompt's place at the top and the start lands under the card instead, and "taller than the viewport" below counts the header against the viewport. Once gliding to the end would carry such a start above the viewport and the turn or reply itself is taller than the viewport minus the list footer (the band the composer covers), `followEnd` glides only that far and drops live follow as a gesture would (`resolveFollowStop` in `followScroll.ts`). The landing is checked against that start until it arrives: a write that is not a release gesture (a downward wheel, the list holding a row, a resize) is answered by aiming at the start again, and growth keeps answering it while the check is pending, though growth that leaves the start in place lets the running glide finish (a native smooth scroll restarts its animation on every command, even to the same offset); a release gesture, a row opened during the landing (by keyboard too, with no pointerdown), a replaced row, a return to the end, a waiting page's reveal (also one already in view, which needs no scroll) or another session ends it. When a resize puts the start where the viewport already is, or the start stops being a stop, the check ends and the glide still heading to the old start stops where it is; on the native `scrollend` path an instant write to the current offset cancels the smooth scroll in flight. The rest lands below, the pill offers the end, and reaching the end follows again. Each place stops the follow at most once, and only one whose start was on screen when the follow first saw it; a reader who returns to the end themselves has passed the current ones (`retireFollowStops`). Expanded keeps following the work until a long answer, since that is what a reader who picks it wants to watch.
  - The latest turn owns the row lowest in the content, measured (`[data-turn-id]` or `[data-turn-row]`: a long turn's prompt row may be unmounted far above). The list places rows in pooled containers, so document order is not timeline order, and the last match in the document was often an older turn.
  - A send retires the stops it finds, before the sent row commits, so they are the previous turn's. A previous turn that never outgrew the screen kept its stop eligible, and the sent row pushing it up stopped the follow a few pixels into the send.
  - A reply's last block lands in the same render that ends its streaming and drops `data-streaming-reply`. The follow frame after that still checks that reply once (`lastStreamingReplyRef`), so a reply whose closing table, code block or held paragraph carries it past the screen stops at its start too.
  - That last block can land in the same commit that reports the session idle, or a beat after it, and growth at rest snaps to the end without the stops. For `TURN_END_GLIDE_WINDOW_MS` (1 s) after a turn ends, growth still follows with its stops. Entering another session clears the window, so the entry pin stays one instant write. The same window also sees the turn footer and the banners docked on the composer arrive. They also carry a start off the top on the way to the end, and before the height rule they stopped the follow and left the pill up under a reader who was on the end.
  - After a stop, the list reporting the end does not bring the follow back while the turn runs (`isTurnRunning`, without the turn-end window). Once it ends, reaching the end does: the work folding away after the turn often carries a stopped reader there. The list reports reaching the end once, so a report held while the turn ran is checked again when it ends. Before this, the pill stayed up under a reader on the end.
- **Folded work above the reader closes without moving them.** When a turn settles in the Collapsed activity mode, its work folds away above the answer. The fold is a row of its own and opens and closes at once, without a height animation: the list keeps the reader's row in place when a row above it changes size, as it does for any row (see "A turn is several rows").
- **Sending glides to the true end.** `scrollToBottomOnSend` asks for a follow glide at once (a snap with reduced motion), and for the send window (`SEND_GLIDE_WINDOW_MS`) every growth glides to the true end, so the sent row and the start of the reply end up whole above the composer. A reader who scrolled away is brought back with a jump, as before. The jump checks the end again 150, 400 and 800 ms later, for a row built in a queued frame that grows the end with auto-follow off; a check that finds the follow glide still heading to the current end leaves it, or it cut the send's glide short with a second jump.
- **A gesture over a page frame releases the follow too.** The follow lets go only on gesture events the scroll node hears: a wheel up, a vertical swipe, a middle-button pan, an upward key. A wheel or swipe over an `openchamber_render` page scrolls the transcript around the frame, but its events stay inside the frame, so while a reply streamed the follow pulled the reader back to the end on every landing. The page reports each such gesture's direction, and its frame raises it as an `openchamber:frame-scroll` event (`dispatchFrameScroll` / `onFrameScroll` in `timelineScrollIntent.ts`) that the hook reads like touch: up releases, down releases only away from the end.
- **Opening a row lets go of the end.** A tool, an agent task, a reasoning block or the folded work opens below its header, and a long user message opens below its start ("Show more", or a click on the clamped text). Held on the end, the reader saw the viewport slide down by the whole row as it grew, and the header they clicked went off the top. The row raises `openchamber:row-expand` (`dispatchRowExpand` / `onRowExpand` in `timelineScrollIntent.ts`) from its element as it opens, before its state changes, and the hook takes it as a gesture: the follow is released, the header stays where it was, and the content opens below it. That also holds while a turn runs, as a scroll up would. A prompt the sticky user header holds on the top edge raises nothing: it opens over its turn, which does not move, and with the event the reply being followed below slid out of view. Two more pieces belong to it:
  - A release issues one scroll command to where the viewport already is, so a writer still aiming at the end stops.
  - Growth below a released reader fires no scroll event, so the list never reports them leaving the end. `onTimelineDataChange` measures it instead and offers the pill once the last row passes the visible bottom, as it does with auto-follow off. Closing the row brings the end back to them just as silently, and the follow resumes once the content ends exactly at the viewport's bottom: a closing row animates, and within the usual 40 px band the follow came back mid-animation and pulled the closing header up for a few frames. That check, and any report of the end reaching a released reader (the list's scroll handler, the turn ending), waits for the frame after the list's pass (`confirmEndArrived`). Mid-pass the list can read as ending at the reader with screens still below: it reports its new total before it moves the viewport for rows above the reader that measured smaller than estimated, sometimes a frame later, and rows it has just added below count at their estimated height until measured. Judged at the report, scrolling up through short rows (a session in the Collapsed activity mode) jumped back 400 to 550 px every few screens, and a reader held at the start of a long answer was slid down to the end when the turn ended and the answer was cut into rows, short enough at their estimates that the browser clamped the scroll to them. A row that grew by less than the band never left the reader off the end, so no at-end change fires for it: the hook remembers that a row opening released the follow (`rowExpandReleaseRef`) and resumes it once that row has grown and the content ends at the viewport's bottom again. Without this, the next reply that did not start from this composer went by unfollowed and with no pill.
  - Closing a row raises nothing: the content below its header shrinks, and only a reader on the end moves, by what the browser clamps.
- **A page waiting for the reader's answer comes into view.** An `openchamber_render` page with `awaitAnswer` blocks the turn until the reader answers. After a reply taller than the screen, the follow had stopped at the reply's start, and the page landed below the visible area: the reader did not see the question. The page's block raises `openchamber:page-waiting` (`dispatchPageWaiting` / `onPageWaiting` in `timelineScrollIntent.ts`) when it appears and whenever its height changes, and the hook brings it into view (`resolvePageRevealTarget` in `followScroll.ts`): whole, ending at the band the composer covers, when it fits, else its top under the top fade. This happens only for a reader no gesture released, with auto-follow on: one still following, or one a follow stop left with no gesture since (a stop in another session does not count). A reader who scrolled away, or who turned auto-follow off, keeps their place, and the pill's status label says the agent waits. Each page comes once; its height arriving later moves it again for `PAGE_REVEAL_SETTLE_MS` unless the reader scrolls, because a frame off screen reports its size only once it is scrolled into view (measured in Chromium: it stayed at 48 px below the fold). The scroll is aimed in the next frame and again on the list's growth: aimed in the same pass as the height change, it stopped at the list's old end, short of the page's bottom. A page that ends the content (aimed within the 40 px band of the end, its top still in view there) is shown with the end, and the follow comes back as the pill would bring it, so no pill is left offering an end the reader is already on. One aimed further up releases the follow, as a stop does, so growth does not carry it off again.
  - "Open session" on the page's toast asks for the page whatever the reader did before (`revealWaitingPage` in `sync/request-reveal.ts`). The timeline skips the remembered position on entry, returns to the end as the pill would, and brings the page in again even if it came once; with auto-follow off it only returns to the end. Selecting the session alone reopened it at the remembered position, screens above the page. The request names the session, because the call id on the wire does not name the block in the chat. It goes to the end first, because a waiting page blocks the turn and so lies there, and a block far above the viewport is not mounted to be found. A question or a permission lives in a dock above the composer that shows at any scroll position, so its toast keeps the reader's place.
  - With questions set to show in the chat, each waiting form is a block at the end of the transcript too (`TranscriptForms`, named by session and form id, `formWaitingBlockId`, because a parent and its child can hold questions with one form id). The dock's line and the form's toast name that block with the session (`revealWaitingPage(sessionId, blockId)`), and the hook picks the block by name (`findWaitingPage`): the first block of the transcript can be an earlier waiting page or secret card, and revealing it would leave the question out of sight. A named card is the reader's own request, like Next on Tabs, so it comes into view with auto-follow off too; an unnamed page request keeps the rule above.

- **Next on a waiting form's Tabs brings the next question's start into view.** Next sits at the end of a tab, and the form takes one screen or more, so after it the new tab's start could lie above the viewport or a growing tab could carry it off with the end. Tabs raise `openchamber:tab-step` (`dispatchTabStep` / `onTabStep` in `timelineScrollIntent.ts`) after the new tab has drawn, and the hook aims at their element through the waiting page's reveal: `resolvePageRevealTarget`, the same end and release rules, and the same settle window on the list's growth, which a gesture ends. The press is the reader's own request, so it moves a reader who scrolled away or turned auto-follow off, unlike a page that appears. Like a row opening, it issues one scroll command to where the viewport is, so a writer still aiming at the end stops. The reveal carries no page id, so a height report from the page does not take the aim back to the whole page. Focus keeps `preventScroll`: the browser's own scroll would land on an edge of the tab and race this one.

- **The list header never changes height.** The "Load older" header in `ChatContainer.tsx` is a fixed 48 px slot that is always there; only the button inside it toggles (shown while older history exists and the viewport is within two viewport heights of the top, `nearContentStart` from the hook). The list compensates only rows that change size above the reader, never the header, so a header that came and went moved the whole transcript by its height mid-glide (after a revert, the send hid it). Anything else rendered above the rows has to keep its height for the same reason.

- **A side column's width animation holds the end on every frame and defers the rest to its end.** While the session sidebar or the right slot animates its width (`lib/layoutAnimation.ts`, 180 ms), the chat's wrapper keeps one width (`usePinWidthThroughLayoutAnimation`, `components/layout/DOCUMENTATION.md`), so the transcript re-wraps once, on the click. The pinned-end write runs on every resize the animation brings, through the same measured end as a window resize, offset by where the reader sat relative to that end when the animation began (zero for a reader on the end once the list is measured; a list still on estimates differs): deferred to the end of the animation, as it once was, the end slid down out of view (over 1000 px as a 640 px panel opened beside a long reply) and jumped back when the animation ended. The measured end (`resolveRealContentEndOffset`) is the scroll node's own end computed from the rows: list header, rows, footer, minus the viewport. It once left the header out and counted the status row's reserve again on top of the footer, came out 8 px short, and the write 350 ms after a width change (window resize, toggle, drag held still) moved a reader on the end down by that much until the next write put them back. The active-turn spy and the scroll-shadow check each forced a transcript layout per frame; they queue with `runWhenLayoutSettled` and run once, at the final width, one frame after the animation ends, and the end is asserted once more then. Markdown tables refit their columns on every width change, from natural widths measured once (`MarkdownTable`), so they move with the prose; their cells re-render only when a column starts or stops being capped.
- **A drag holds the same state for as long as it lasts, and skips the off-screen messages.** Dragging the session sidebar or a context zone holds the layout animation (`holdLayoutAnimation`) until a frame after the release, so everything above applies on every pointer frame. Most of the text the list has mounted is off screen (4 percent of 34,000 characters was visible in a 120-turn session when a row was a whole turn; 8 percent since a turn is several rows), and re-wrapping the rest cost most of each frame's layout and, with an accessibility client on, rebuilt its accessibility nodes (25 dropped frames per drag). While a width drag lasts the timeline carries `data-columns-moving`, and every message off screen skips layout at the size it last had (`content-visibility: auto` with `contain-intrinsic-size: auto`, index.css); on release they re-wrap once. Only whole messages skip: a skipped element is contained, its children's margins stop collapsing through it, and markdown blocks grew as the flag turned on (21 px for a code block, 28 for display math); a message's text already sits in a layout-contained root. The flag is not set for the 180 ms toggle animations: with an accessibility client on, turning the skip on and off rebuilt the messages' accessibility nodes, 60 to 100 ms, more than such an animation saved, and toggles dropped 3 to 4 frames more. With the skip in place, what a drag still costs is re-wrapping the rows on screen: removing four fifths of the mounted text (every block more than a viewport away) or emptying every row outside the viewport left a drag's layout and accessibility time unchanged (about 250 ms each per gesture), and only emptying the whole transcript cut them to about a third. Windowing or unmounting off-screen text is no lever for resize cost; it pays off when a session opens (see "A turn is several rows").

- **The scroll node keeps `min-width: 1px`** (`CHAT_SCROLL_STYLE`): at 0 px the rows have no area, the browser reports no scrollable height and resets `scrollTop`, and a reader at answer 31 of 40 came back at answer 6. At 1 px the rows re-wrap tall, the list keeps the reader's row in place, and the place returns with the width.

- **A turn is several rows.** A list row is one piece of a turn (`lib/turns/timelineRows.ts`): its prompt row (`turn-head`, the only one carrying `data-turn-id`, `id="turn-…"` and `data-scroll-spy-id`), the fold's header in the Collapsed activity mode, the pages a turn without an answer showed, and its messages. A message is cut into several rows before every 24th part it draws, and a finished text of 3,000 characters or more is cut between Markdown blocks into pieces of about a screen (`answerChunks.ts`); every row but the prompt carries `data-turn-row`, and a message's later rows carry `data-message-slice`. The list keeps the row the reader looks at in place and moves the viewport for every row above it that changes size (`maintainVisibleContentPosition.size`, on once the reader leaves the end), so nothing inside the transcript holds the reader's place on its own. When a row was a whole turn, a change inside it above the reader (a long answer's block drawn for the first time, a fold closing, a window of steps mounting) moved the text, and each such change carried its own compensation, which disagreed with the list's now and then: one jump of 38 to 145 px in about a hundred scroll steps. Opening a 120-turn session mounts a few screens of rows, not four whole answers of four to seven screens each.
- **A row starts at an estimate of its own height.** A row far from the viewport is a shell that holds an estimate built from what the row draws (`lib/turns/rowSizeEstimate.ts`: tool and reasoning lines, text wrapped at the column's width, a patch's file rows, the pages a fold hoists), or the height measured in an earlier list of the same session while that estimate is unchanged; a built row off screen keeps its last size through `content-visibility`. When a row above the reader is built or changes size, the list moves the viewport by the change once the reader left the end (`components/chat/engine/DOCUMENTATION.md`). With one estimate for every row (320 px) each tool step a reader scrolled past was off by 284 px, and scrolling up through an agent's turn on an iPhone shook: on iOS a scroll write lands while the momentum runs in another thread, which takes part of it back. On touch layouts the corrections therefore wait until the scroll stops: while the user scrolls the content is shifted by the correction instead, and one scroll write 150 ms after the last scroll event undoes the shift; within two viewports of the start the correction is made at once.
  - A piece starts only at a paragraph or a heading. Its top margin is then the whole gap the answer had there (no block's bottom margin is larger), so the first block of a later piece keeps it (`[data-answer-continues]` in index.css) and the rows stack to within a pixel of the whole answer. A text with footnotes or link definitions stays whole: they resolve across the document. A text still streaming stays one row and is cut once it finishes; the first row keeps its key, so it keeps its React tree.
  - The rows of a message share its record: the first draws what comes before the cut and the message's header, the last its footer, error and actions (`MessageSliceContext`, read by `MessageBody` and `ChatMessage`). Copying and the image export take the message's text from the record, not from the DOM. Navigation and restore find a message by its first row (`[data-message-id]:not([data-message-slice])`); an anchor taken in a later row names that row (`MessageViewportAnchor.slice`). Text kept in view outside the message that wrote it (a UI block) is an anchor only when no message is in the viewport (a stuck prompt or a message mounted below it does not count), and names the row drawing it (`data-row-key`) and its part (`MessageViewportAnchor.kept`); restoring it leaves the fold closed (turn projection).
  - The rows of one answer read as one text. Rows are in DOM order, so a selection the reader makes crosses rows in reading order. The selection menu of the row a selection starts in takes one that ends in a later row of the same message (`ownsSelection` in `TextSelectionMenu.tsx`); copying serializes each row's part as Markdown and joins them (`data-answer-part`, `getMarkdownSelectionText`). A quote counts in the message's stream: the text of its mounted rows joined in reading order (`findChatQuoteRoots`), as one root's was before the answer was cut, so quotes taken before then still resolve; a root's text leaves out the quote roots nested in it (text another message wrote, drawn inside the answer); a quote crossing rows is painted with a Range per row. Revealing a quote in a row not mounted steps down through the message's rows (`data-message-continues`), after asking the navigation hold on its first row to let go (`openchamber:navigation-release`).
  - Every row of the live tail reads the tail's entry with the newest parts from one store (`LiveTailSource` in `timeline/LiveTailSource.tsx`), computed once per publish, so a streamed part re-renders the tail's rows and nothing else. The rows themselves are built from the timeline's record, which in Grouped and Collapsed takes the kinds and states of the live parts (`timeline/useLiveRowEntry.ts`), since the message record lands only once a step ends and a Collapsed fold would otherwise appear only then, after its first step had shown as a row of its own. A row reads whether its turn is folded from the row (`underFold`), so the rows of a live turn agree on it while the record lags the stream.
  - The sticky prompt is the turn-head row with `position: sticky` inside its turn's group (`[data-transcript-turn]`), so the browser keeps it on top until the turn's last row passes and it leaves with its turn. An answered question card is a sticky row of its own (`[data-sticky-row]`, `data-question-sticky`), so the prompt's span ends where the card sticks; the list publishes how far it moved the card (`--sticky-row-offset` and a `stickyrowoffset` event) so the card's bar appears.
- **A selection keeps its rows.** While a selection in the transcript lasts, every row from the one holding its anchor to the one holding its focus stays built (`useTranscriptSelectionHold` in `hooks/useTranscriptSelectionHold.ts`, a holder of the list's counted `hold`), the way `MarkdownWindow` holds the blocks a selection spans in a file preview. Two things broke a selection whose start scrolled off on Android, and the fix needs both:
  - Chrome on Android places the end that stays put again from its spot on screen each time a handle drag starts. In a page that scrolls as a whole that spot holds the same text; in the transcript, an inner scroller, it lies outside the list once that end is scrolled out, and the anchor landed at the top of the page (the list header): the highlight and the native copy grew to everything mounted above. Either end can be the one that stays put, so dragging the start handle up lost the end the same way. The hook remembers the ends in rows of the last selection anchored in one. When the anchor leaves the rows while the focus stays in one, it puts back the remembered end farthest from the focus, the one the reader is not dragging, if the screen no longer shows it at its spot: scrolled out, or under the composer or the selection panel (`setBaseAndExtent`). Chrome takes the anchor from the DOM for the rest of the drag, so this happens once per drag. The first step of such a drag can put the anchor in the list header and the focus in the selection panel, outside the list; only a selection with both ends outside the list ends the hold. Measured in Chrome and the app on an Android 15 emulator: without it, the anchor jumped on the first drag after the start left the screen; with it, the selection grew through three rows of one answer and into the next message, in either direction and with the start handle dragged after the end one.
  - The rows hold the anchor's node. Released, the row lost it, the anchor fell to the list's container, and the selection stopped growing. Rows in between stay too, so the copy carries their text.
  The held rows only grow while the selection lasts, so an end in the list's header or footer, which is in no row, releases nothing. A collapsed selection releases them all.
- **A Mermaid diagram lets the wheel through.** The diagram once stopped a plain wheel at its host, and the timeline's gesture handler never heard it: a reader who scrolled up over a diagram stayed in follow, and the next change to the content pulled them back to the end. The diagram's viewer zooms only on a modified wheel and stops that one itself.

### Why the follow draws its own glide

The follow used to issue a native smooth `scrollTo` for every landed block. Chromium starts each programmatic smooth scroll from rest on an ease curve of about 250 ms, so with a block every 400 ms the viewport moved, stopped, and moved again: measured per frame in the desktop app's engine, 16 starts from rest over a seven-second agent turn. The spring in `followGlide.ts` keeps its speed when re-aimed, so blocks landing one after another read as one motion. It is the spring Gecko animates `scroll-behavior: smooth` with (spring constant 250, critically damped), whose retargeting keeps the speed too: the follow looked smooth in Firefox and stepped in the desktop app, and now moves the same in both.

The spring follow stays. Landing each block at once was measured as 7 to 9% less renderer CPU on a stream, landed, and judged broken in use by the maintainer; it was removed with its opt-in setting. Native smooth scroll steps (above). Do not propose replacing the follow glide with a jump or a native smooth scroll again; stream CPU work goes elsewhere.

iOS and iPadOS WebKit keep the native smooth scroll (`native` in `followGlide.ts`, chosen by `-webkit-touch-callout` support): there `scrollTop` moves in whole pixels from the main thread, and a position written every frame steps visibly (`performance-engineering`, `references/ios-webkit.md`). The native glide is left to finish while it still moves toward an unchanged end, because re-issuing it restarts the animation.

## Connected scroll work

Effect cleanup cancels follow frames and clears their scheduling sentinel, and
clears the return-to-end reassert timers. Retained hook state can schedule a new
frame after setup without changing the reader's follow intent. A cancelled
follow callback cannot consume a later connection's pending frame.

History navigation belongs to the controller's current connected lifetime as
well as its session identity. Cleanup retires that lifetime, releases local
render waiters and stops the mobile prepend watchdog. An authoritative loader
request already sent may still publish its page, but its obsolete local search
cannot request another batch or finish navigation after reconnect. MessageList
owns one pending navigation alignment loop; replacement navigation, input,
session change and layout cleanup cancel its frame and listeners.

### Why cleanup retires navigation without cancelling the loader

The loader owns shared history coverage and request reconciliation. A viewport
owns only its navigation continuation, so ending that viewport's effects stops
local movement and subsequent demand without discarding a valid shared read.

### Quote source navigation

Clicking a quote loads older history before scrolling to its source. A source
already loaded needs no request. Before paging, the client checks whether the
source still exists. A confirmed 404 stops the search and shows the
missing-message notice. Other lookup failures leave its existence unknown, so
history loading still runs. Pending quote reveal stops on user scroll input,
including while history is loading, or when the chat changes sessions or unmounts.

Assistant replies without `parentID` are absent from the controller's turn
index. Quotes use the rendered message list's own index to reach these replies.
The controller's turn indexing stays unchanged.

### Why quote reveal waits for text

Message navigation opens folded Activity before aligning the source. Its body
and lazy Markdown can mount after the scroll completes, so quote reveal observes
source mutations until the renderer is ready. Lazy Markdown fallbacks carry
`data-chat-quote-pending`, including the raw-text mobile fallback. Once the source
has mounted without a fallback, an unresolved anchor ends the search. Mutations
inside unrelated messages do not schedule another lookup. A new reveal, user
input, scroller/session change or unmount disconnects that observer. There is no
per-frame polling while waiting.
Legacy quotes use GFM with chat's double-tilde rule and preserve the renderer's
structural whitespace and code headers before matching the rendered text stream; a repeated
fragment without context remains ambiguous. Saved modern anchors stay literal.

## Session list retention

`ChatViewport` keeps up to four `MessageList` subtrees, including the visible
one, through `KeepAlive`; the mobile surface keeps only the visible one, because
a phone's web view is killed under memory pressure. Entries are keyed by
session ID: the composite session key also carries the directory, which settles
after a session opens, and keying the pool by it retained a hidden second copy
of the open session. Inside an entry the list still remounts on a session key
change. The shown selection drives the LRU; loading, error,
empty and draft placeholders hide the pool without replacing its host. Leaving
the chat column releases the pool. Each stored JSX entry supplies its own
`ChatColumnSessionContext`, so hidden messages retain their session identity.

The scroll hook and timeline controller remain shared by the column. List
registration names the composite session key; a late detach from a hidden list
cannot clear the selected list. MessageList's imperative ref cleanup clears
only its own handle, and DOM navigation resolves only its own scroller.
Scroll-shadow cleanup clears the outgoing node's attributes because hidden
scrollers remain siblings of the shared fade and still match its CSS selector.
Restoration and reveal continue through the existing column logic.

The UI pool does not pin histories or change loader retention. Returning to an
entry supplies current authoritative messages through its existing props.
Loader request generations do not control UI identity: a tail refresh can
advance them without replacing history. Runtime changes replace the pool. Hidden JSX
can retain old message references until LRU eviction or column teardown, so
the entry limit is a count bound, not a byte budget.

### Why the pool sits at MessageList

This is the existing session-keyed replacement point. Retaining it preserves
the list, turn state and mounted Markdown without duplicating the composer or
the column's scroll controller. KeepAlive renders entries in stable key order;
LRU promotion changes visibility without moving retained iframe DOM.

### Why reading position capture precedes hiding

`ChatViewport` connects KeepAlive's `onBeforeHide` snapshot to the shared scroll
hook. It captures the outgoing session's message and offset before React's DOM
mutations hide the list or its placeholder host. Ref cleanup alone can run after
the list is hidden, when no visible anchor can be measured, including on the
first leave when no previous record exists. Capture runs only at the visibility
transition, with no ongoing measurement while reading or hidden.

A measured anchor replaces the old position. A confirmed end clears it. An
unavailable anchor away from the end preserves the previous record, and an
unknown end measurement cannot by itself clear it. A restore in progress keeps
its original target until alignment completes or the reader intervenes.

## Row identity

- **A row keeps its view when it becomes or stops being the live tail.** Every row is drawn by one `RowView` (`components/chat/engine/native/rows/rowView.ts`); only the tail's rows read the streaming parts. The tail moves on every send and on a revert. When the tail had its own component type, the moving row remounted and its state reset (a long user message lost its "Show more" link, 28 px), and the row below sat that much too high until a later re-measure. Anything that rebuilds or resets state inside a built row has the same effect.
- **The gap under an answer belongs to the turn, not to the answer.** The 8 px between an answer and the row after it is the bottom padding of the turn's last row (`gapBelow` in `timelineRows.ts`), on every turn except one a hidden prompt continues, from the moment the turn is sent. It used to be the bottom padding of the answer's last step, and the last step changes while a turn runs: Claude opens a step's text block empty and the first paragraph is held until it ends (`lib/streamTextCommit.ts`), so a new step row added 8 px with nothing on screen and the follow lifted the sent message; dropping it on such a row instead shrank the transcript by 8 px whenever a step after tool calls began, moving the whole chat down. Giving the gap only once a next row exists made the settled turn above a new prompt grow, and the list measured that a frame late: the sent message dropped 8 px for a frame. So the live turn carries it too, at the content's end, and so does a turn that got no answer. Lists without turns (the BTW panel) keep it under the answer.
- **An answered question's card is a sticky row, and the row kind is set by the cut.** `timelineRows.ts` cuts a question call into a row of its own (`questionPartId`) and marks it `questionSticks` only once it was answered; `stickyRowIndicesOf` pins it, and `endsStickySpan` makes it end the prompt's span, so the next prompt (or the next answered question) pushes it up. The card is that row's body (`ChatMessage`'s body slot), so the row keeps the message's anchor and the message's error, actions and facts under the card. The copy a closed fold lifts out of it is a row with a key of its own (`lifted-question:`), not a second render of the same row.

### Why a batch of questions leaves a bar instead of sticking

A card that asked one question is about a prompt's height, so it sticks like the prompt itself. A batch holds several questions with their answers, often taller than the screen: pinned, it would cover the reply the reader is reading. It scrolls away with its turn and, once under the chat's top, draws a one-line bar of the answers. The card draws itself back by the offset the list publishes (`--sticky-row-offset`), so it scrolls away although its row is pinned, and the bar takes over once less than `BAR_HANDOVER_PX` of the card is still in view (`useStickyRowCovered`). The row stays the list's sticky header throughout; the bar is what it draws once covered. Its container keeps the card's full height at the top while the card is drawn away, so while a question row is the pinned one `pushStickyHeader` sets `pointer-events: none` on that container and the card, the bar and the message's tail set them back: a click on the transcript showing through below the bar reaches the transcript. Without the published offset the batch stayed pinned at full height over the reply.

The full-width surface behind that row is the same sticky-header paint the prompt uses, and that paint fades over its last 36 px. The row therefore reserves 36 px below the card (`pb-9`, `pb-4` on mobile), the way the one-question card's sticky wrapper does. Without the reserve the fade sat inside the card's own height: the surface stayed solid only behind the card's upper part, and the transcript scrolling under the pinned row showed through beside and below the card, so the card read as a bubble floating over text instead of a band covering it.

A click on the bar opens the card under it. The bar stays mounted as the disclosure it was pressed as, so its `aria-expanded` names the card's state, and the card's Show less closes it; focus moves to the card's Show less when it opens and back to the bar when it closes, or to the card's own Show more when the row has already returned to its place and the bar is gone. Replacing the pressed control with the card left the state unannounced. The card opens in the row's flow under the bar, held there until Show less, rather than in the bar's absolute overlay: an absolute card does not grow the row the list measures, so it was cut at its first option group and Show less sat behind the reply below. In the row's flow the container grows with the card and the list measures it, so the whole card and its Show less stay in view. Scrolling the transcript back to the card instead was undone by the chat's scroll owner while it follows the end.

### Why an answered question's row changes its key

LegendList makes a container sticky only when it assigns an item to it. A question answered while its row is on screen turns `questionSticks` on for an item that already has a plain container: the list made that item the active sticky one and pinned nothing, so neither the card nor its prompt stayed on top until a reload. An answered card's row key ends in `:answered`, so the list mounts it as a new, sticky item.

### Why the "Load earlier" anchor needs every row's message id

The timeline dialog restores the reader's place after an older page arrives by remembering the first visible row's message id and scrolling that row back to the same offset. A question row jumps to a message too, so it carries `data-timeline-message-id`; without it a question row as the first visible row left the anchor empty and the list jumped when the page landed.

## Measuring

Scroll measurements from a background or occluded tab lie: such a tab runs about one frame per 500 ms. Measure with a headless CDP probe that logs `scrollTop`, the maximum and the last row's bottom per frame (see `scripts/perf/DOCUMENTATION.md`, "Running An Isolated Copy"); a resize fix holds when `scrollTop` equals the maximum on every logged frame. For streaming cost, `profile:session` compares builds; also sample the distance from the end, because a build that stopped following looks faster.

The mobile keyboard side (`keyboardFollowGlide.ts`) is documented with the composer: `components/chat/composer/DOCUMENTATION.md`, "Mobile".
