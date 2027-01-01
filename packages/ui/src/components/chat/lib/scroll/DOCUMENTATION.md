# Chat scroll

The transcript is the engine's list (`components/chat/engine/transcriptList.ts`, rows in normal flow inside the chat scroll node), and `useChatTimelineScroll` owns how it scrolls. These files hold the scroll logic: anchoring, end-keeping, the follow while a turn runs, restore and the mobile keyboard glide.

## Invariants

- Reading-position memory is scoped to runtime, directory and session. A
  session left at its live end has no remembered anchor and reopens at the end;
  missing geometry during detach preserves an existing anchor.
- Electron saves the bounded reading anchors in the renderer profile. The
  desktop storage-flush event captures the visible transcript before its
  window goes away, so a new renderer can restore the same message and offset.
- Restore anchors name a message and its row slice as well as an offset.
  Pixel offsets alone become invalid as history windows and row measurements
  change. Restore reasserts alignment until measurements stabilize within its
  frame limit, because one write can be invalidated by the next measurement.
  An explicit jump to the end cancels the entry restore and any pending unread
  landing, and releases the earlier message's alignment in the timeline list.
  Keeping the end pinned while older history loads leaves the restore running.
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
- A following reader's end is written in the resize observer that saw the
  content change, before the frame paints. Nothing animates the scroll while
  following; motion on screen comes from rows changing height.
- The navigator's active turn is the owner of the last row above the reading
  line at half the viewport. This monotonic boundary avoids visibility-ratio
  flips inside long turns; its pinned zone matches the transcript's bottom
  spacer so the final prompt becomes active even if it cannot cross the line.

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
strip and composer shrink from the current end on every retarget, so the final
clamp adds no jump and a row that arrives during the hide is still followed.
Transform motion and sticky-header handover remain governed by
[the composer's mobile choreography](../../composer/DOCUMENTATION.md#webkit-rules-for-the-keyboard-choreography).

## Keeping the end

- **The end is where the scroll node ends.** Rows are in normal flow, so `scrollHeight` and the rows' measured bottoms agree in the frame they change; the list's state (`getState()`) reads them from the DOM. A width change re-wraps rows and the browser lays them out in the same frame; the end is `scrollHeight - clientHeight`, and the hook reaches it with `scrollToEnd()`, which first applies a pending touch correction.
- **The list footer counts.** The footer ends with a spacer (10vh on desktop, 40px on mobile); its size arrives through `onListMetricsChange` from a resize observer on the footer. Ignoring it leaves the viewport about 80px short of the end.
- **End-keeping is ours, not the list's.** A resize observer on the list content and on the scroll node, and a mutation observer for changes that move nothing a resize observer sees, call one pin. At rest it writes `scrollTop` to `scrollHeight - clientHeight` (`pinEndAtRest`). While a turn runs (the session works, a send's window, or the second after a turn ends) it asks the follow controller (`createLiveFollow` in `liveFollow.ts`, one per scroll node), which writes the same end in the same callback unless the follow stop below holds it. Either way the write lands before paint, so the end never trails what is drawn: a row that grows in at the end lifts the transcript with it frame by frame, and a full group preview replaces rows in place. Rows and text carry the motion (`engine/rowMotion.ts`, `native/assistant/partMotion.ts`); the scroll has none of its own. Scroll the node directly: `list.scrollToEnd()` per change goes through the list's programmatic-scroll bookkeeping and roughly doubles frame production.
- **A pin never animates.** A smooth scroll is only for a jump the reader asked for (the pill, a waiting page's reveal). A growth during such a jump pins to the end at once, so the jump finishes as a cut rather than chasing a moving end.
- **The list's state is the DOM's.** `getState()` reads `scrollTop`, `clientHeight` and `scrollHeight`, so a gesture handler sees a scroll the browser already applied: Chrome scrolls a wheel before the page's passive wheel listener runs. A gesture that finds the reader off the end therefore takes the pin off itself (`onManualNavigation`); a later at-end report would find nothing changed, and scroll-triggered history loading, which waits for the pin to go, never started. A native `scroll` listener that needs the current offset reads the node.
- **The follow stops at the start of a reply taller than the screen.** A long reply grows past the screen, and following its end would scroll away what the reader wants to read from the top. The stop is the start of the reply being written (`data-streaming-reply` on the assistant text part, the last one in the transcript, `findStreamingReply` in `followStops.ts`), with a 16 px gap. With the sticky user header setting on, the start lands under the turn's `data-turn-sticky-header` instead of the top edge, so the message stays on top, and the header counts against the viewport. Once pinning to the end would carry that start above the viewport and the reply is taller than the viewport minus the list footer (the band the composer covers), the controller writes only that far and releases the reader as a gesture would (`resolveFollowStop` in `followScroll.ts`, then `releaseFollowAtStop`), and the pill offers the end. Pinned up to that frame, the reader is already within a frame's growth of the start, so the stop does not move them; from then on the list keeps the reader's row in place. The work above the reply never stops the follow, however tall it is.
  - The open activity card lengthens the footer without ending the follow earlier: the room added for it (`readRoomAddedForCard`) doesn't count against the viewport. The follow can then be past the reply's start by up to that room when it stops, and stays where it is.
  - Each reply stops the follow at most once, and only one whose start was not yet above the top edge when the follow first saw it. The pill and a hand scroll to the end both resume the follow and pass the stop of the reply being written (`passStop`), so the reader follows that reply to its end.
  - A reply's last block lands in the same render that ends its streaming and drops `data-streaming-reply`. The follow frame after that still checks that reply once (the controller's `lastReply`), so a reply whose closing table, code block or held paragraph carries it past the screen stops at its start too.
  - That last block can land in the same commit that reports the session idle, or a beat after it, and growth at rest pins to the end without the stop. For `TURN_END_GLIDE_WINDOW_MS` (1 s) after a turn ends, growth still follows with its stop. Entering another session clears the window, so the entry pin stays one instant write.
  - After a stop, the list reporting the end does not bring the follow back while the turn runs (`isTurnRunning`, without the turn-end window). Once it ends, reaching the end does: the work folding away after the turn often carries a stopped reader there. The list reports reaching the end once, so `useTurnEndArrival` checks a stopped reader again in the frame after the turn ends. Without it, the pill stayed up under a reader on the end.
  - A downward wheel by a reader the stop released clears the stop's hold on end reports (`followStoppedAtGenerationRef`), so wheeling down to the end resumes the follow while the turn still runs. A touch drag or a scrollbar press away from the end is a gesture already and ends the hold the same way.
  - While the follow is active, growth that leaves the reader off the end is the follow's to close, and the pill stays hidden; `offerEndIfLeftBehind` runs only for a released reader.
  - A clamp is undone in the frame it happens. When a turn ends, its work rows leave the list and its answer is cut into new rows that start at estimates, so for one layout the content is shorter than it was and the browser pulls a reader on the end back (270 px in a stand run with `perf/agent-20tools-300cps`). The list measures the rows and reports the new total before paint, and `follow()` then finds the viewport above where the scroll event last left it with no gesture in between (`seenTop` in `liveFollow.ts`) and writes the earlier offset back, capped at the end, before it reads the end.
- **Sending pins to the true end.** `scrollToBottomOnSend` passes the stop of the reply the follow last saw (the previous turn's, so the sent row pushing it up cannot stop the follow a few pixels into the send) and opens the send window (`SEND_GLIDE_WINDOW_MS`, 2 s), during which every growth follows to the true end. The sent prompt grows in at the end and lifts the previous answer with it; the prompt and the start of the reply end up whole above the composer. A reader who scrolled away is brought to the end with a jump (`jumpToEnd`), which checks the end again 150, 400 and 800 ms later, for a row built in a queued frame that grows the end.
- **Everything else that adds a turn follows the same rule.** A card or waiting page answered, a prompt from the queue, a prompt typed in another window and a wake turn have no scroll rule of their own: a reader on the end is followed, and a reader who scrolled away keeps their place.
  - That holds for a reader the stop released too. A queued prompt sent after the long reply does not bring them to the end: they are still reading the reply their own request got, and the pill takes them down when they are done. Treating it as a send was tried and declined by the maintainer.
- **Folded work above the reader closes without moving them.** When a turn folds (its answer finishes, or the reader closes its header), its work goes away above the answer. The fold's header is a row of its own and the work rows leave the list's data: the list keeps the reader's row in place when a row above it changes size, as it does for any row (see "A turn is several rows"). The close motion is the list's: the region below the header shrinks by height while the leaving rows stay mounted under it (`engine/rowMotion.ts`, asked for by `hooks/useFoldMotion.ts`), and a fold that closes by itself as its turn ends plays none when its header is above the viewport (`foldsAboveReader`, see "Why a self-closing fold above the reader plays no motion").
- **A gesture over a page frame releases the follow too.** The follow lets go only on gesture events the scroll node hears: a wheel up, a vertical swipe, a middle-button pan, an upward key. A wheel or swipe over an `openchamber_render` page scrolls the transcript around the frame, but its events stay inside the frame, so while a reply streamed the follow pulled the reader back to the end on every landing. The page reports each such gesture's direction, and its frame raises it as an `openchamber:frame-scroll` event (`dispatchFrameScroll` / `onFrameScroll` in `timelineScrollIntent.ts`) that the hook reads like touch: up releases, down releases only away from the end.
- **Opening a row lets go of the end.** A tool, an agent task, a reasoning block or the folded work opens below its header, and a long user message opens below its start ("Show more", or a click on the clamped text). Held on the end, the reader saw the viewport slide down by the whole row as it grew, and the header they clicked went off the top. The row raises `openchamber:row-expand` (`dispatchRowExpand` / `onRowExpand` in `timelineScrollIntent.ts`) from its element as it opens, before its state changes, and the hook takes it as a gesture: the follow is released, the header stays where it was, and the content opens below it. That also holds while a turn runs, as a scroll up would. A prompt the sticky user header holds on the top edge raises nothing: it opens over its turn, which does not move, and with the event the reply being followed below slid out of view. Two more pieces belong to it:
  - A release issues one scroll command to where the viewport already is, so a smooth jump still in flight stops.
  - Growth below a released reader fires no scroll event, so the list never reports them leaving the end. `onTimelineDataChange` measures it instead and offers the pill once the last row passes the visible bottom. Closing the row brings the end back to them just as silently, and the follow resumes once the content ends exactly at the viewport's bottom: a closing row animates, and within the usual 40 px band the follow came back mid-animation and pulled the closing header up for a few frames. That check, and any report of the end reaching a released reader (the list's scroll handler, the turn ending), waits for the frame after the list's pass (`confirmEndArrived`). Mid-pass the list can read as ending at the reader with screens still below: it reports its new total before it moves the viewport for rows above the reader that measured smaller than estimated, sometimes a frame later, and rows it has just added below count at their estimated height until measured. Judged at the report, scrolling up through short rows (a session of folded turns) jumped back 400 to 550 px every few screens, and a reader held at the start of a long answer was slid down to the end when the turn ended and the answer was cut into rows, short enough at their estimates that the browser clamped the scroll to them. A row that grew by less than the band never left the reader off the end, so no at-end change fires for it: the hook remembers that a row opening released the follow (`rowExpandReleaseRef`) and resumes it once that row has grown and the content ends at the viewport's bottom again. Without this, the next reply that did not start from this composer went by unfollowed and with no pill.
  - Closing a row raises nothing: the content below its header shrinks, and only a reader on the end moves, by what the browser clamps.
- **A page waiting for the reader's answer comes into view.** An `openchamber_render` page with `awaitAnswer` blocks the turn until the reader answers. After a reply taller than the screen, the follow has stopped at the reply's start, and a page at its end lands below the visible area: the reader does not see the question. The page's block raises `openchamber:page-waiting` (`dispatchPageWaiting` / `onPageWaiting` in `timelineScrollIntent.ts`) when it appears and whenever its height changes, and the hook brings it into view (`resolvePageRevealTarget` in `followScroll.ts`): whole, ending at the band the composer covers, when it fits, else aligned with the top margin. This happens only for a reader no gesture released: one still following, or one a follow stop left with no gesture since (a stop in another session does not count). A reader who scrolled away keeps their place, and the pill's status label says the agent waits. Each page comes once; its height arriving later moves it again for `PAGE_REVEAL_SETTLE_MS` unless the reader scrolls, because a frame off screen reports its size only once it is scrolled into view (measured in Chromium: it stayed at 48 px below the fold). The scroll is aimed in the next frame and again on the list's growth: aimed in the same pass as the height change, it stopped at the list's old end, short of the page's bottom. A page that ends the content (aimed within the 40 px band of the end, its top still in view there) is shown with the end, and the follow comes back as the pill would bring it, so no pill is left offering an end the reader is already on. One aimed further up releases the follow, as a stop does, so growth does not carry it off again.
  - "Open session" on the page's toast asks for the page whatever the reader did before (`revealWaitingPage` in `sync/request-reveal.ts`). The timeline skips the remembered position on entry, returns to the end as the pill would, and brings the page in again even if it came once. Selecting the session alone reopened it at the remembered position, screens above the page. The request names the session, because the call id on the wire does not name the block in the chat. It goes to the end first, because a waiting page blocks the turn and so lies there, and a block far above the viewport is not mounted to be found. A question or a permission lives in a dock above the composer that shows at any scroll position, so its toast keeps the reader's place.
  - With questions set to show in the chat, each waiting form is a block at the end of the transcript too (`TranscriptForms`, named by session and form id, `formWaitingBlockId`, because a parent and its child can hold questions with one form id). The dock's line and the form's toast name that block with the session (`revealWaitingPage(sessionId, blockId)`), and the hook picks the block by name (`findWaitingPage`): the first block of the transcript can be an earlier waiting page or secret card, and revealing it would leave the question out of sight. A named card is the reader's own request, like Next on Tabs, so it comes into view for a reader who scrolled away too; an unnamed page request keeps the rule above.
  - Such a block sits inside the list footer, above the footer's tail spacer (`data-tail-reserve`), so the band its reveal subtracts from the viewport is that spacer alone: the whole footer would count the form against itself, and any form with a few questions read as taller than the screen. A form that does not fit shows its end, where Submit and Cancel are, above the composer. Scroll up to reach the first question. Its end is the content's end, so the follow comes back and keeps the buttons in place while the agent keeps working.

- **Next on a waiting form's Tabs brings the next question's start into view.** Next sits at the end of a tab, and the form takes one screen or more, so after it the new tab's start could lie above the viewport or a growing tab could carry it off with the end. Tabs raise `openchamber:tab-step` (`dispatchTabStep` / `onTabStep` in `timelineScrollIntent.ts`) after the new tab has drawn, and the hook aims at their element through the waiting page's reveal: `resolvePageRevealTarget`, the same end and release rules, and the same settle window on the list's growth, which a gesture ends. The press is the reader's own request, so it moves a reader who scrolled away, unlike a page that appears. Like a row opening, it issues one scroll command to where the viewport is, so a smooth jump still in flight stops. The reveal carries no page id, so a height report from the page does not take the aim back to the whole page. Focus keeps `preventScroll`: the browser's own scroll would land on an edge of the tab and race this one.

- **The list header never changes height.** The "Load older" header in `ChatContainer.tsx` is a fixed 48 px slot that is always there; only the button inside it toggles (shown while older history exists and the viewport is within two viewport heights of the top, `nearContentStart` from the hook). The list compensates only rows that change size above the reader, never the header, so a header that came and went moved the whole transcript by its height (after a revert, the send hid it). Anything else rendered above the rows has to keep its height for the same reason.

- **Room the activity card takes back leaves the reader where they are.** The tail spacer shrinks as the card closes or folds, and the browser clamps a reader less than that above the end, which moves their text down by the difference. `createCardRoomHold` (`cardRoomHold.ts`, one per scroll node) adds the lost room as padding below `.oc-transcript-content` before the spacer shrinks, and after that keeps only what the reader's position still needs. Scrolling up and content that grows below use it up, and nothing but the card's room raises it. It is an amount and not a position, so growth above the reader, which the list makes up for in `scrollTop`, leaves it alone.
  - In a chat shorter than the view it first makes up for what the chat lacks, and at the top it is gone. If the whole chat fits the view then, the reader is at its end and follows again, because there is nothing left to scroll to.
  - More than 40 px of empty space always comes with the pill, in the frame the card closes (`onGap`, in a microtask after the room changed, because the pill's render observes the scroller anew, which raises a loop error inside an observer's pass), also for a reader who was within 40 px of the end and had none. It stays until they reach the end. Taken away again at 40 px, it would switch a waiting question between the dock and reading.
  - Otherwise it changes nothing about the reader: the follow stays off and the pill stays. Counted as at the end, they would no longer be kept in place by the list, opening the card again would move them, and a waiting question would open. The list measures the card's room too, so the controller doesn't ask it meanwhile (`decidesEnd`), neither for its reports nor on the reader's own scroll or as the chat is left. With no space left and more than 40 px to the end, the list decides again.
  - At the real end they follow, without the pill: when they scroll there, when something other than the card clamps them to it, such as a keyboard that goes, and when nothing is left to scroll. Content that happens to end there, grown or folded, counts once the layout has been still for 150 ms, because the follow would take the text along with the rest of a growth.
  - Someone who stood at the very end goes down with it as the card closes. A command's line that gets shorter can bring a reader a few pixels above to the same place, so what counts is whether they got there by themselves (`wentToEnd`). The observer stays connected for that, also without a card.
  - A chat that is left gives the space up, but remembers the message the reader was on and not the end (`rememberOutgoingPosition`, `markShownPlace`).
  - The padding doesn't resize the content box the hold observes, so content that grows into the space raises no `ResizeObserver` loop error.
  - A reader who follows has no such padding. `resumeFollow` drops it, so the pill, a sent message and a waiting page lead to the real end. End and Cmd+Down would stop in the gap, where the browser's own scroll ends, so they take the same way.
  - It is worked out in a resize observer, which runs after the list's, and in the last scroll listener, so that no other one measures the layout again after it writes the padding. On a scroll it waits for that observer if the content's length has changed since, because the list hasn't yet made up for growth above the reader.
  - It is 10 px more than needed. The list takes a scroll that lands within 1 px of an end that just moved up for a clamp, and would undo one frame of a coasting touch scroll. The other 8 px are the chat's line for a command, which gets that much shorter when the command ends, just before the card gives its room back.
  - After a reflow (a turned phone, a narrower window, a new text size) or a clamp at the very end, the list can want the reader's row further up than the end allows, and a card that opens or content that grows below would take them there later. Once the layout has been still for 150 ms after the card's room changed, before it changes under a reader at the very end, and as the end is the list's to decide again, the list keeps the place they have now and reports the end anew (`keepPlace`), because its last report can come from a distance that included the padding.
  - The card's room also doesn't push a reader within 40 px of the end away from it: no pill appears and a question that just opened stays open, until they scroll up by more than 40 px in all. Growth above them doesn't count as their scroll.

- **A strip above the transcript keeps the reader's place.** The lead strip and the phone's pinned row sit between the header and the scroll node, so one appearing or leaving changes the node's height at its top. The scroll offset stayed as it was, and a reader mid-history saw the text jump by the strip's height (36 px on a phone, measured with the lead strip). `holdPlaceThroughTopEdge` (`topEdgeHold.ts`) observes the node, reads its top against the column (`[data-composer-bound]`) and moves the scroll by the measured change before paint, so the same message stays at the same place. The top is read against the column, so the whole column moving (a keyboard, a rotation) changes nothing. A reader the end pin holds is left to it: the pin already keeps the end on the same resize. "Held by the end pin" is read from `isPinned`, which a session entry sets with the rest of the entry state; left stale after a switch from a chat the reader had scrolled up in, it let the hold move a reader who was at the end. A transcript with no box (`display: none`) reads a top of zero, so the hold skips it and takes a new starting top when the transcript is shown again.

- **A side column's width animation holds the end on every frame and defers the rest to its end.** While the session sidebar or the right slot animates its width (`lib/layoutAnimation.ts`, 180 ms), the chat's wrapper keeps one width (`usePinWidthThroughLayoutAnimation`, `components/layout/DOCUMENTATION.md`), so the transcript re-wraps once, on the click. The pinned-end write runs on every resize the animation brings, through the same measured end as a window resize, offset by where the reader sat relative to the end last drawn before the animation began (zero for a reader on the end once the list is measured; a list still on estimates differs). The click's own commit can already have re-wrapped the text by then: measured against the new end, closing the session sidebar held the whole chat one or two lines low until the animation ended. Deferred to the end of the animation, as it once was, the end slid down out of view (over 1000 px as a 640 px panel opened beside a long reply) and jumped back when the animation ended. The check that offers the end to a reader whose last row went below the view (`offerEndIfLeftBehind`) waits out the animation too: the list reports the re-wrapped height before the resize reaches the scroll node, the check read the reader as left behind and released the end, and every write of the animation was skipped, so opening a panel showed the text a screen lower for its 180 ms. The measured end (`resolveRealContentEndOffset`) is the scroll node's own end computed from the rows: list header, rows, footer, minus the viewport. It once left the header out and counted the status row's reserve again on top of the footer, came out 8 px short, and the write 350 ms after a width change (window resize, toggle, drag held still) moved a reader on the end down by that much until the next write put them back. The active-turn spy and the scroll-shadow check each forced a transcript layout per frame; they queue with `runWhenLayoutSettled` and run once, at the final width, one frame after the animation ends, and the end is asserted once more then. Markdown tables refit their columns on every width change, from natural widths measured once (`MarkdownTable`), in the same frame the pinned wrapper takes its end width (`data-final-width`), so they move with the prose; without a pin they wait for the animation to end; their cells re-render only when a column starts or stops being capped.
- **A drag holds the same state for as long as it lasts, and skips the off-screen messages.** Dragging the session sidebar or a context zone holds the layout animation (`holdLayoutAnimation`) until a frame after the release, so everything above applies on every pointer frame. Most of the text the list has mounted is off screen (4 percent of 34,000 characters was visible in a 120-turn session when a row was a whole turn; 8 percent since a turn is several rows), and re-wrapping the rest cost most of each frame's layout and, with an accessibility client on, rebuilt its accessibility nodes (25 dropped frames per drag). While a width drag lasts the timeline carries `data-columns-moving`, and every message off screen skips layout at the size it last had (`content-visibility: auto` with `contain-intrinsic-size: auto`, index.css); on release they re-wrap once. Only whole messages skip: a skipped element is contained, its children's margins stop collapsing through it, and markdown blocks grew as the flag turned on (21 px for a code block, 28 for display math); a message's text already sits in a layout-contained root. The flag is not set for the 180 ms toggle animations: with an accessibility client on, turning the skip on and off rebuilt the messages' accessibility nodes, 60 to 100 ms, more than such an animation saved, and toggles dropped 3 to 4 frames more. With the skip in place, what a drag still costs is re-wrapping the rows on screen: removing four fifths of the mounted text (every block more than a viewport away) or emptying every row outside the viewport left a drag's layout and accessibility time unchanged (about 250 ms each per gesture), and only emptying the whole transcript cut them to about a third. Windowing or unmounting off-screen text is no lever for resize cost; it pays off when a session opens (see "A turn is several rows").

- **The scroll node keeps `min-width: 1px`** (`CHAT_SCROLL_STYLE`): at 0 px the rows have no area, the browser reports no scrollable height and resets `scrollTop`, and a reader at answer 31 of 40 came back at answer 6. At 1 px the rows re-wrap tall, the list keeps the reader's row in place, and the place returns with the width.

- **A turn is several rows.** A list row is one piece of a turn (`lib/turns/timelineRows.ts`): its prompt row (`turn-head`, the only one carrying `data-turn-id`, `id="turn-…"` and `data-scroll-spy-id`), the fold's header, a line per group of calls, and its messages. A message is cut into several rows before every 24th part it draws, and a finished text of 3,000 characters or more is cut between Markdown blocks into pieces of about a screen (`answerChunks.ts`); every row but the prompt carries `data-turn-row`, and a message's later rows carry `data-message-slice`. The list keeps the row the reader looks at in place and moves the viewport for every row above it that changes size (`maintainVisibleContentPosition.size`, on once the reader leaves the end), so nothing inside the transcript holds the reader's place on its own. When a row was a whole turn, a change inside it above the reader (a long answer's block drawn for the first time, a fold closing, a window of steps mounting) moved the text, and each such change carried its own compensation, which disagreed with the list's now and then: one jump of 38 to 145 px in about a hundred scroll steps. Opening a 120-turn session mounts a few screens of rows, not four whole answers of four to seven screens each.
- **A row starts at an estimate of its own height.** A row far from the viewport is a shell that holds an estimate built from what the row draws (`lib/turns/rowSizeEstimate.ts`: tool and reasoning lines, text wrapped at the column's width, a patch's file rows, a page shown in place), or the height measured in an earlier list of the same session while that estimate is unchanged; a prompt counts two lines of text and its Show more link while prompts collapse (`collapsibleUserMessages`), because counted at full length each long prompt was hundreds of pixels over, 2,300 px across 32 prompts of one session, and that error is what a scroll up on a phone accumulates as a correction; a built row off screen keeps its last size through `content-visibility`. When a row above the reader is built or changes size, the list moves the viewport by the change once the reader left the end (`components/chat/engine/DOCUMENTATION.md`). With one estimate for every row (320 px) each tool step a reader scrolled past was off by 284 px, and scrolling up through an agent's turn on an iPhone shook: on iOS a scroll write lands while the momentum runs in another thread, which takes part of it back. On touch layouts the corrections therefore wait until the scroll stops: while the user scrolls the content is shifted by the correction instead, and one scroll write 150 ms after the last scroll event undoes the shift; within two viewports of the start the correction is made at once.
  - A piece starts only at a paragraph or a heading. Its top margin is then the whole gap the answer had there (no block's bottom margin is larger), so the first block of a later piece keeps it (`[data-answer-continues]` in index.css) and the rows stack to within a pixel of the whole answer. A text with footnotes or link definitions stays whole: they resolve across the document. A text still streaming stays one row and is cut once it finishes; the first row keeps its key, so it keeps its React tree.
  - The rows of a message share its record: the first draws what comes before the cut and the message's header, the last its footer, error and actions (`MessageSliceContext`, read by `MessageBody` and `ChatMessage`). Copying and the image export take the message's text from the record, not from the DOM. Navigation and restore find a message by its first row (`[data-message-id]:not([data-message-slice])`); an anchor taken in a later row names that row (`MessageViewportAnchor.slice`). Text kept in view outside the message that wrote it (a UI block) is an anchor only when no message is in the viewport (a stuck prompt or a message mounted below it does not count), and names the row drawing it (`data-row-key`) and its part (`MessageViewportAnchor.kept`); restoring it leaves the fold closed (turn projection).
  - The rows of one answer read as one text. Rows are in DOM order, so a selection the reader makes crosses rows in reading order. The selection menu of the row a selection starts in takes one that ends in a later row of the same message (`ownsSelection` in `TextSelectionMenu.tsx`); copying serializes each row's part as Markdown and joins them (`data-answer-part`, `getMarkdownSelectionText`). A quote counts in the message's stream: the text of its mounted rows joined in reading order (`findChatQuoteRoots`), as one root's was before the answer was cut, so quotes taken before then still resolve; a root's text leaves out the quote roots nested in it (text another message wrote, drawn inside the answer); a quote crossing rows is painted with a Range per row. Revealing a quote in a row not mounted steps down through the message's rows (`data-message-continues`), after asking the navigation hold on its first row to let go (`openchamber:navigation-release`).
  - Every row of the live tail reads the tail's entry with the newest parts from one store (`LiveTailSource` in `timeline/LiveTailSource.tsx`), computed once per publish, so a streamed part re-renders the tail's rows and nothing else. The rows themselves are built from the timeline's record, which takes the kinds and states of the live parts (`timeline/useLiveRowEntry.ts`), since the message record lands only once a step ends and the fold and the group lines would otherwise appear only then, after the step had shown as one row.
  - The sticky prompt is the turn-head row with `position: sticky` inside its turn's group (`[data-transcript-turn]`), so the browser keeps it on top until the turn's last row passes and it leaves with its turn.
- **A selection keeps its rows.** While a selection in the transcript lasts, every row from the one holding its anchor to the one holding its focus stays built (`useTranscriptSelectionHold` in `hooks/useTranscriptSelectionHold.ts`, a holder of the list's counted `hold`), the way `MarkdownWindow` holds the blocks a selection spans in a file preview. Two things broke a selection whose start scrolled off on Android, and the fix needs both:
  - Chrome on Android places the end that stays put again from its spot on screen each time a handle drag starts. In a page that scrolls as a whole that spot holds the same text; in the transcript, an inner scroller, it lies outside the list once that end is scrolled out, and the anchor landed at the top of the page (the list header): the highlight and the native copy grew to everything mounted above. Either end can be the one that stays put, so dragging the start handle up lost the end the same way. The hook remembers the ends in rows of the last selection anchored in one. When the anchor leaves the rows while the focus stays in one, it puts back the remembered end farthest from the focus, the one the reader is not dragging, if the screen no longer shows it at its spot: scrolled out, or under the composer or the selection panel (`setBaseAndExtent`). Chrome takes the anchor from the DOM for the rest of the drag, so this happens once per drag. The first step of such a drag can put the anchor in the list header and the focus in the selection panel, outside the list; only a selection with both ends outside the list ends the hold. Measured in Chrome and the app on an Android 15 emulator: without it, the anchor jumped on the first drag after the start left the screen; with it, the selection grew through three rows of one answer and into the next message, in either direction and with the start handle dragged after the end one.
  - The rows hold the anchor's node. Released, the row lost it, the anchor fell to the list's container, and the selection stopped growing. Rows in between stay too, so the copy carries their text.
  The held rows only grow while the selection lasts, so an end in the list's header or footer, which is in no row, releases nothing. A collapsed selection releases them all.
- **A Mermaid diagram lets the wheel through.** The diagram once stopped a plain wheel at its host, and the timeline's gesture handler never heard it: a reader who scrolled up over a diagram stayed in follow, and the next change to the content pulled them back to the end. The diagram's viewer zooms only on a modified wheel and stops that one itself.

### Why the follow came back, with one stop

The maintainer's decision, after users rejected the alternative: while a turn runs, a reader on the end is followed, and the follow stops only at the start of a reply taller than the screen. The rejected alternative placed each sent prompt at the top of the viewport over a spacer as tall as the screen and followed nothing. It emptied the screen on every send, hid the previous answer the reader was replying to, and left no way to watch a long turn. Scrolling up is how a reader turns the follow off, so the follow has no setting of its own. A second stop at the end of the prompt was rejected too: whenever the work did not fit the screen it left the reader behind the turn they were watching.

### Why the follow pins and the content moves

A following reader's scroll is written to the end in the same resize-observer callback that saw the content grow, and nothing animates it. A row or a part that arrives grows from nothing to its height on a spring (`engine/rowMotion.ts`, `native/assistant/partMotion.ts`), a row that leaves shrinks on the same spring, and a reply's completed paragraph opens to its height the same way (`native/assistant/assistantTextPart.tsx`). A full group preview exchanges calls at their natural height so the transcript above it stays still.

The alternative it replaced animated the scroll instead: rows arrived at full height at once (revealed by a mask), each paragraph of the reply appeared at its full height, and a critically damped spring (`followGlide.ts`, with a pacing mode for steady reveals, and native smooth scroll on iOS) chased the end, landing after landing. It trailed the end by up to about 210 px, and every case where the content changed under it needed its own correction: a row leaving while another arrived, the landing snap, the jump ahead when far behind, the stop's landing check. The maintainer judged it jumpy next to a timeline that pins and grows its content. Landing each block at once without content motion was tried before that and rejected too; content motion is what makes pinning read as smooth. Do not bring back a scroll glide for the follow; tune the content motion instead.

### Why a self-closing fold above the reader plays no motion

A turn's work folds by itself as the turn ends. The close motion springs the height of the rows under the fold's header to zero. When the header is above the viewport, the rows below it include the one the reader is on: a reader the follow had stopped at the start of a long answer saw that start slide off the top (189 px in a stand run with `perf/agent-20tools-300cps`). Without the motion the list moves `scrollTop` by the folded height in the same frame, as it does for any row above the reader that changes size, and the answer's heading stayed 16 px under the top. `useFoldMotion` therefore asks for no motion for such a fold (`foldsAboveReader`); a fold whose header is on screen, or one the reader closes, keeps it.

### Why a session with unread replies opens at the first one

A reply often finishes while the reader is in another session. Opened at its
end, a reply longer than the screen put them in the middle of new text with no
sign of where it began. The entry landing is one decision with this order: a
message link, then the start of the first unread reply, then the remembered
reading position, then the end. The unread start is the first row after the
prompt in the first turn answered since the view watermark from before this
visit (`findUnreadReplyRow` in `lib/turns/unreadReply.ts`, the same watermark
that marks unread lines), and it is a target only when the stretch from that row
to the last row is taller than the viewport minus the list footer
(`unreadStartTarget`); a shorter stretch is whole on screen at the end already.
The list's own row positions answer that, so the test waits for no measurement
pass and scrolls nothing a second time. The target is aligned and held like a
remembered position, by row key (`rowKey` on the anchor), because the row can
be a fold header with no message of its own.

A page that just loaded, or a session whose cached messages are older than the
server's, mounts its list before the unread turn arrives, and the entry finds
nothing. The hook then keeps the entry open (`lateUnreadRef`) and takes the
same target from the first data change that offers one
(`takeLateUnreadTarget`), also over a remembered position the stale rows
offered first. A gesture, a running turn, a send, a jump to the end, a message link, a
waiting page's reveal or another session ends that wait, so a reply the reader
watched arrive never moves them: it can only land a reader who opened the
session and touched nothing. The turn a working session is still running is
never the unread reply (its finished steps carry completion times too); an
earlier unread one is. Mark as read ends the visit's watermark instead of
keeping one, so a session read from the sidebar opens with nothing unread.

Rejected: landing on every unread reply. A short one is read at the end, and a
jump away from the end there would hide the composer's context for no gain.

### Why a release tells the list at once

The list keeps the reader's row in place only once the end is released, and it learned of a release from a prop, one render later. The rows that changed size in between (the previous answer cut into rows, shells built in idle time) moved the text, and the anchor taken afterwards made the shift permanent: a wheel up from the end skipped several messages. A gesture and `releaseFollowAtStop` call the list's `releaseEnd`, which takes the anchor then.

## Connected scroll work

Effect cleanup cancels the pending follow, page-reveal and end-arrival frames
and clears the return-to-end reassert timers. Each frame slot is reset as it is
cancelled, so retained hook state can schedule a new frame after setup, and a
cancelled callback cannot consume a later connection's pending frame.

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
- **The gap under an answer belongs to the turn, not to the answer.** The 8 px between an answer and the row after it is the bottom padding of the turn's last row (`gapBelow` in `timelineRows.ts`), on every turn except one a hidden prompt continues, from the moment the turn is sent. It used to be the bottom padding of the answer's last step, and the last step changes while a turn runs: Claude opens a step's text block empty and the first paragraph is held until it ends (`lib/streamTextCommit.ts`), so a new step row added 8 px with nothing on screen and the follow lifted the sent message; dropping it on such a row instead shrank the transcript by 8 px whenever a step after tool calls began, moving the whole chat down. Giving the gap only once a next row exists made the settled turn above a new prompt grow, and the list measured that a frame late: the sent message dropped 8 px for a frame. So the live turn carries it too, at the content's end, and so does a turn that got no answer. A list without turns keeps it under the answer.

## Measuring

Scroll measurements from a background or occluded tab lie: such a tab runs about one frame per 500 ms. Measure with a headless CDP probe that logs `scrollTop`, the maximum and the last row's bottom per frame (see `scripts/perf/DOCUMENTATION.md`, "Running An Isolated Copy"); a resize fix holds when `scrollTop` equals the maximum on every logged frame. For streaming cost, `profile:session` compares builds; also sample the distance from the end, because a build that stopped following looks faster.

The mobile keyboard side (`keyboardFollowGlide.ts`) is documented with the composer: `components/chat/composer/DOCUMENTATION.md`, "Mobile".
