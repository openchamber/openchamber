# Chat scroll

The transcript is the engine's list (`components/chat/engine/transcriptList.ts`, rows in normal flow inside the chat scroll node), and `useChatTimelineScroll` owns how it scrolls. These files hold the scroll logic: anchoring, end-keeping, restore and the mobile keyboard glide.

## Invariants

- Reading-position memory is scoped to runtime, directory and session. A
  session left at its live end has no remembered anchor and reopens at the end;
  missing geometry during detach preserves an existing anchor.
- Entry landing is one decision: a message link, else the start of the first
  unread reply when the stretch from it to the last row is taller than the band
  above the footer and its tail reserve, else the remembered position, else the
  held anchor, else the end. The unread start is another `PositionTarget`, so it
  shares the hold and commits no second scroll; its height comes from the list's
  positions, with the same estimates the live follow stop uses until rows build,
  so an entry never waits for a measurement pass that would scroll a second
  time.
- Electron saves the bounded reading anchors in the renderer profile. The
  desktop storage-flush event captures the visible transcript before its
  window goes away, so a new renderer can restore the same message and offset.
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

### Why the turn spacer gives the keyboard's strip back

In the native mobile shell the keyboard's strip is bottom padding on the scroll
node (`--oc-kb-scroll-inset`), and the spacer under an anchored turn is as tall
as the room the closed keyboard leaves. Added together they put the end one
strip below the anchored prompt, so a keyboard opened after a short answer
glided the transcript into the empty spacer, and a send with the keyboard up
ended on a blank screen. The spacer's `min-height` therefore subtracts the same
variable (`syncTurnAnchor`; the spacer is one of its readers in
`lib/mobileKeyboardInsets.ts`): strip and spacer change in one style pass, and
the end stays on the prompt for as long as the turn fits above the keyboard.

A hide keeps the strip until the keyboard has left, so the glide aims at the
end the transcript will have then: the present end, minus the strip and the
composer's shrink, plus what the spacer grows back (`spacerGrowthAfterKeyboard`).
Every retarget of a hide uses that same destination. Retargeting to the present
end, as a show does, once chased the spacer: a send with the keyboard up left
the glide one pixel short of the anchor after rounding, the retarget aimed a
strip further, the spacer's reader-end room read the glide's transform as the
reader's place and grew, and the transcript ran thousands of pixels past the
prompt in a few frames. For the same reason the spacer keeps the reader-end
room it had (`holdRoom`, the room stored on the spacer) while the glide holds
the transcript: that measurement cannot tell the glide's transform from the
reader's scroll. A prompt that arrives meanwhile is still anchored.

## Keeping the end

- **The end is where the scroll node ends.** Rows are in normal flow, so `scrollHeight` and the rows' measured bottoms agree in the frame they change; the list's state (`getState()`) reads them from the DOM. A width change re-wraps rows and the browser lays them out in the same frame; the end is `scrollHeight - clientHeight`, and the hook reaches it with `scrollToEnd()`, which first applies a pending touch correction.
- **The list footer counts.** The footer ends with a spacer (10vh on desktop, 40px on mobile); its size arrives through `onListMetricsChange` from a resize observer on the footer. Ignoring it leaves the viewport about 80px short of the end.
- **End-keeping is ours, not the list's.** At rest the hook's pin is a same-frame `scrollTop` write, and it holds the measured end through a width resize. While a turn runs nothing keeps the end (see "A sent prompt appears at the top"). Scroll the node directly: `list.scrollToEnd()` per change goes through the list's programmatic-scroll bookkeeping.
- **The list's state is the DOM's.** `getState()` reads `scrollTop`, `clientHeight` and `scrollHeight`, so a gesture handler sees a scroll the browser already applied: Chrome scrolls a wheel before the page's passive wheel listener runs. A gesture that finds the reader off the end therefore takes the pin off itself (`onManualNavigation`); a later at-end report would find nothing changed, and scroll-triggered history loading, which waits for the pin to go, never started. A native `scroll` listener that needs the current offset reads the node.
- **A sent prompt appears at the top, and nothing follows the reply.** The transcript moves once per send, in the frame the sent prompt appears. `scrollToBottomOnSend` only records the send; when the sent turn's group appears, `applyTurnAnchor` names it the list's anchor (`data-anchor-turn` on the list node, `turnAnchor.ts`) and gives the last turn group a `min-height` of the visible band (viewport minus list footer, minus a 12 px gap) less its distance from the anchor's top. The footer's reserve for the composer is subtracted in CSS (`calc(<room>px - var(--chat-tail-reserve))`, see "Why the spacer subtracts the composer's reserve in CSS"). The end of the scroll range is then the position with the anchored prompt at the top, so the hook writes that position once (`placeTurnAtTop`), before the prompt's first paint, from the mutation observer's callback while a send is pending. The work and the reply then fill the space below without changing `scrollHeight`. The jump is followed by a short slide (`slideFromJump`, see "Why a jump ends in a slide"): the list is drawn up to 240 px short of its place and eases into it over 280 ms.
  - Once the content outgrows that space while the turn runs, the reader stays where they are: `offerEndIfLeftBehind` releases them as a gesture would (`releaseFollowAtStop`) as soon as the end is more than 1 px away, and offers the pill once the last row passes the visible bottom. Reaching the end with the pill or a scroll does not bring a follow back; the next growth releases again. At rest the 40 px band and the rest pin apply as before.
  - While the anchored turn still fits its space, the end is the anchored position, and the hook keeps it through the turn (`holdAnchoredTurn`), because the rest pin is off while a turn runs. Two things grow above an anchored prompt: rows that measure differently after it is placed (a session just opened builds them in idle time), and the reply a steered prompt interrupts, whose text keeps streaming in the turn above until the steer is delivered. The hold runs in the callbacks that report the growth (the list's size report and the content's resize observer), which fire after layout and before paint, and it only writes `scrollTop`. Run a frame later, as it once was, the prompt was painted pushed down on every streamed flush, and the check for a turn outgrowing its space ran first, read the growth above as growth below and released the reader for good two seconds after the send. Once the turn outgrows the space the end is no longer the prompt, and nothing is kept.
  - A prompt sent while the session works (a steer, Send now from the queue) is anchored like any other send, wherever the reader is: its bubble appears at once. For the same reason a send recorded while the session works expires after its two-second window: a command that sent nothing (a `/redo` with nothing to redo) otherwise stayed recorded for the whole turn and anchored a prompt typed in another window for a reader who had scrolled away. Until OpenCode delivers it, new messages of the interrupted reply land under it and move above it on delivery; the anchor and the hold keep the prompt in place through both.
  - On Electron each chat column records its anchored turn and optional tail row before eviction. It rebuilds its spacer before reveal if the turn is still at the end or was followed by a background continuation. If the reader had not released automatic anchoring, a new prompt delivered while away becomes the anchor before reveal. A failed answer clears its saved spacer.
  - A send from a draft or an empty session has no list yet, so it is recorded without a session and a last turn, and anchors the first turn of whichever list appears while it is pending. Without it the first turn had no space under it: once its work outgrew the screen and folded, the rest pin held the true end and cut the prompt's top.
  - The anchor lives on the list's DOM, not in the hook: the hook is shared by the column, and each kept-alive session list keeps its own anchor and spacer. A list mounted anew (a reload) has none and opens at its true end or remembered position.
  - The spacer follows the last group. A turn that starts without a send after the anchored one (a wake) takes over what is left of the space, so it fills the screen under the answer and the viewport stays put. Every pass clears the spacer on each earlier group it walks (`syncTurnAnchor`, up to 64 groups back), including groups above the anchor: a group that was last when it got its spacer and is not the anchor any more otherwise kept an empty band in the middle of the transcript. A send anchors only a turn that comes after the one that was last when it was sent, so an undo that makes an older turn the last one anchors nothing. A recorded send is matched only by a last turn that carries a prompt bubble (`lastTurnHasPrompt`), so a wake that opens a turn before a queued prompt drains neither moves the viewport nor uses up the send. The footer's height is read from the list's own footer, because the hook's footer metric belongs to whichever kept-alive list reported last.
  - A new last turn the hook recorded no send for (a prompt typed in another window, a card answered there) is anchored the same way when it opens with a prompt bubble or a card answer and no gesture took the reader away: they are on the end, or the running turn outgrew its space and left them behind (`takeNewPromptTurn`). A prompt from the queue arrives this way when the turn before it ends, and after a long turn the reader is nearly always the one left behind, so the rule for the end alone left a queued prompt below the screen with no space under it. The list remembers the last turn it has seen (`data-last-turn-seen`), so a list that just mounted anchors nothing. A reader who scrolled away keeps their place.
  - While the session works, the last group is also kept tall enough to reach the bottom of the reader's viewport (`keepReaderEnd` in `syncTurnAnchor`, recomputed on every data change and scroll). The live tail shows its newest rows and folds the earlier ones, so the content's end moves up and down while a turn runs (160 px every 100 to 200 ms in a 100-call turn). A reader on that end was clamped upward by the browser each time it shrank and stayed there when it grew back. The floor is rounded down, so it never lengthens the scroll range; it goes when the turn ends.
  - The spacer goes on the last turn group, which is not always the list's last child: a notice outside any turn can follow it. What follows the group counts as part of it. When the last child had to be the group, such a notice cleared every spacer and a reader on the anchored end was clamped up by what was left of the band.
  - A reader who leaves the session on the anchored prompt comes back to it. The reading-position memory holds nothing for a reader on the end, and every way into a session wrote the end, which is the anchored prompt only while the turn fits. Leaving marks the list (`markHeldAnchor`, `data-anchor-held`; the desktop memory carries the mark across eviction), and on entry `takeHeldAnchor` puts the viewport on the prompt and releases the follow when the turn outgrew its space meanwhile, as it would have for a reader who stayed.
  - Outside a pending send the style is written in an animation frame, never in the resize observer's callback: the write changes the size of the observed content, and Chromium then reports `ResizeObserver loop completed with undelivered notifications`.
- **Folded work above the reader closes without moving them.** When a turn folds (its answer finishes, or the reader closes its header), its work goes away above the answer. The fold's header is a row of its own and the work rows leave the list's data: the list keeps the reader's row in place when a row above it changes size, as it does for any row (see "A turn is several rows"). The close motion drawn over that change is the turn projection's (`hooks/useFoldMotion.ts`).
- **Answering a card keeps a strip of it in view.** Answering an `openui-lang` reply block (`uiBlocks/replyAnswer.ts`) or a waiting page (`lib/renderPageAnswer.ts`, an answer only: a declined or undrawn page announces nothing) calls `announceOwnTurn(sessionId, 'answered')` before the request goes out. For the session it shows, the hook calls `anchorAfterLastContent`: the last row of the last turn gets `data-anchor-tail`, its turn becomes the anchor, and the list gets `data-anchor-tailed`. The anchor line is then that row's bottom, and the viewport is placed 96 px (`ANSWER_PEEK_PX`) above it with the same spacer and the same single write as a sent prompt. The end of the answered card stays in the top 96 px and the continuation fills the space below.
  - Only the column the answer was given in moves. The announcement names a session, and the same session can be open in the main chat and a side column, so each hook asks `answeredIn`: the scroller that took the last pointer press within a second, or else the transcript holding the focused element (a page in a frame takes focus but its presses never reach this document). With neither signal every column of the session moves.
  - A failure is remembered per session (`hasFailedAnswer`) until a hook clears the tail anchor for it. The list that got the spacer may be kept alive behind another session when the request fails, and its hook then shows a different session; the next anchor pass that shows the failed session drops the spacer.
  - A send that fails announces `'failed'`, and `dropTailAnchor` removes the mark, the anchor and the spacer, so no empty band waits for a reply that will not come.
  - When the marked row leaves its turn (the turn folds once the final answer lands), the tail flag is dropped and the anchor is the turn's top, as for a prompt.
  - A reply block's answer opens a turn of its own (`data-own-answer-turn` on the group, set in `engine/transcriptList.ts` from the answer's metadata). That turn becomes the anchor like a sent prompt and keeps the 96 px gap above its top, which is the same strip of the card.
- **A gesture over a page frame releases the follow too.** The follow lets go only on gesture events the scroll node hears: a wheel up, a vertical swipe, a middle-button pan, an upward key. A wheel or swipe over an `openchamber_render` page scrolls the transcript around the frame, but its events stay inside the frame, so the hook still held the reader on the end and wrote them back to it on the next change. The page reports each such gesture's direction, and its frame raises it as an `openchamber:frame-scroll` event (`dispatchFrameScroll` / `onFrameScroll` in `timelineScrollIntent.ts`) that the hook reads like touch: up releases, down releases only away from the end.
- **Opening a row lets go of the end.** A tool, an agent task, a reasoning block or the folded work opens below its header, and a long user message opens below its start ("Show more", or a click on the clamped text). Held on the end, the reader saw the viewport slide down by the whole row as it grew, and the header they clicked went off the top. The row raises `openchamber:row-expand` (`dispatchRowExpand` / `onRowExpand` in `timelineScrollIntent.ts`) from its element as it opens, before its state changes, and the hook takes it as a gesture: the follow is released, the header stays where it was, and the content opens below it. That also holds while a turn runs, as a scroll up would. A prompt the sticky user header holds on the top edge raises nothing: it opens over its turn, which does not move, so there is nothing to keep in place. Two more pieces belong to it:
  - A release issues one scroll command to where the viewport already is, so a writer still aiming at the end stops.
  - Growth below a released reader fires no scroll event, so the list never reports them leaving the end. `onTimelineDataChange` measures it instead and offers the pill once the last row passes the visible bottom. Closing the row brings the end back to them just as silently, and the follow resumes once the content ends exactly at the viewport's bottom: a closing row animates, and within the usual 40 px band the follow came back mid-animation and pulled the closing header up for a few frames. That check, and any report of the end reaching a released reader (the list's scroll handler, the turn ending), waits for the frame after the list's pass (`confirmEndArrived`). Mid-pass the list can read as ending at the reader with screens still below: it reports its new total before it moves the viewport for rows above the reader that measured smaller than estimated, sometimes a frame later, and rows it has just added below count at their estimated height until measured. Judged at the report, scrolling up through short rows (a session of folded turns) jumped back 400 to 550 px every few screens, and a reader held at the start of a long answer was slid down to the end when the turn ended and the answer was cut into rows, short enough at their estimates that the browser clamped the scroll to them. A row that grew by less than the band never left the reader off the end, so no at-end change fires for it: the hook remembers that a row opening released the follow (`rowExpandReleaseRef`) and resumes it once that row has grown and the content ends at the viewport's bottom again. Without this the reader stayed released while sitting on the end, and the next turn that did not start from this composer got neither the anchor nor a pill.
  - Closing a row raises nothing: the content below its header shrinks, and only a reader on the end moves, by what the browser clamps.
- **A page waiting for the reader's answer comes into view.** An `openchamber_render` page with `awaitAnswer` blocks the turn until the reader answers. Once a turn outgrows its space the reader stays where they are, so a page at the end of a reply taller than the screen lands below the visible area and the reader does not see the question. The page's block raises `openchamber:page-waiting` (`dispatchPageWaiting` / `onPageWaiting` in `timelineScrollIntent.ts`) when it appears and whenever its height changes, and the hook brings it into view (`resolvePageRevealTarget` in `followScroll.ts`): whole, ending at the band the composer covers, when it fits, else its top under the top fade. This happens only for a reader no gesture released: one still at the end, or one the growing turn left behind with no gesture since (in another session does not count). A reader who scrolled away keeps their place, and the pill's status label says the agent waits. Each page comes once; its height arriving later moves it again for `PAGE_REVEAL_SETTLE_MS` unless the reader scrolls, because a frame off screen reports its size only once it is scrolled into view (measured in Chromium: it stayed at 48 px below the fold). The scroll is aimed in the next frame and again on the list's growth: aimed in the same pass as the height change, it stopped at the list's old end, short of the page's bottom. A page that ends the content (aimed within the 40 px band of the end, its top still in view there) is shown with the end, and the follow comes back as the pill would bring it, so no pill is left offering an end the reader is already on. One aimed further up releases the end, as a turn outgrowing its space does, so the rest pin does not carry it off again.
  - "Open session" on the page's toast asks for the page whatever the reader did before (`revealWaitingPage` in `sync/request-reveal.ts`). The timeline skips the remembered position on entry, returns to the end as the pill would, and brings the page in again even if it came once. Selecting the session alone reopened it at the remembered position, screens above the page. The request names the session, because the call id on the wire does not name the block in the chat. It goes to the end first, because a waiting page blocks the turn and so lies there, and a block far above the viewport is not mounted to be found. A question or a permission lives in a dock above the composer that shows at any scroll position, so its toast keeps the reader's place.
  - With questions set to show in the chat, each waiting form is a block at the end of the transcript too (`TranscriptForms`, named by session and form id, `formWaitingBlockId`, because a parent and its child can hold questions with one form id). The dock's line and the form's toast name that block with the session (`revealWaitingPage(sessionId, blockId)`), and the hook picks the block by name (`findWaitingPage`): the first block of the transcript can be an earlier waiting page or secret card, and revealing it would leave the question out of sight. A named card is the reader's own request, like Next on Tabs, so it comes into view for a reader who scrolled away too; an unnamed page request keeps the rule above.

- **Next on a waiting form's Tabs brings the next question's start into view.** Next sits at the end of a tab, and the form takes one screen or more, so after it the new tab's start could lie above the viewport or a growing tab could carry it off with the end. Tabs raise `openchamber:tab-step` (`dispatchTabStep` / `onTabStep` in `timelineScrollIntent.ts`) after the new tab has drawn, and the hook aims at their element through the waiting page's reveal: `resolvePageRevealTarget`, the same end and release rules, and the same settle window on the list's growth, which a gesture ends. The press is the reader's own request, so it moves a reader who scrolled away, unlike a page that appears. Like a row opening, it issues one scroll command to where the viewport is, so a writer still aiming at the end stops. The reveal carries no page id, so a height report from the page does not take the aim back to the whole page. Focus keeps `preventScroll`: the browser's own scroll would land on an edge of the tab and race this one.

- **The list header never changes height.** The "Load older" header in `ChatContainer.tsx` is a fixed 48 px slot that is always there; only the button inside it toggles (shown while older history exists and the viewport is within two viewport heights of the top, `nearContentStart` from the hook). The list compensates only rows that change size above the reader, never the header, so a header that came and went moved the whole transcript by its height (after a revert, the send hid it). Anything else rendered above the rows has to keep its height for the same reason.

- **A side column's width animation holds the end on every frame and defers the rest to its end.** While the session sidebar or the right slot animates its width (`lib/layoutAnimation.ts`, 180 ms), the chat's wrapper keeps one width (`usePinWidthThroughLayoutAnimation`, `components/layout/DOCUMENTATION.md`), so the transcript re-wraps once, on the click. The pinned-end write runs on every resize the animation brings, through the same measured end as a window resize, offset by where the reader sat relative to that end when the animation began (zero for a reader on the end once the list is measured; a list still on estimates differs): deferred to the end of the animation, as it once was, the end slid down out of view (over 1000 px as a 640 px panel opened beside a long reply) and jumped back when the animation ended. The check that offers the end to a reader whose last row went below the view (`offerEndIfLeftBehind`) waits out the animation too: the list reports the re-wrapped height before the resize reaches the scroll node, the check read the reader as left behind and released the end, and every write of the animation was skipped, so opening a panel showed the text a screen lower for its 180 ms. The measured end (`resolveRealContentEndOffset`) is the scroll node's own end computed from the rows: list header, rows, footer, minus the viewport. It once left the header out and counted the status row's reserve again on top of the footer, came out 8 px short, and the write 350 ms after a width change (window resize, toggle, drag held still) moved a reader on the end down by that much until the next write put them back. The active-turn spy and the scroll-shadow check each forced a transcript layout per frame; they queue with `runWhenLayoutSettled` and run once, at the final width, one frame after the animation ends, and the end is asserted once more then. Markdown tables refit their columns on every width change, from natural widths measured once (`MarkdownTable`), so they move with the prose; their cells re-render only when a column starts or stops being capped.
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
- **A Mermaid diagram lets the wheel through.** The diagram once stopped a plain wheel at its host, and the timeline's gesture handler never heard it: a reader who scrolled up over a diagram stayed pinned, and the next change to the content pulled them back to the end. The diagram's viewer zooms only on a modified wheel and stops that one itself.

### Why nothing follows the end while a turn runs

The maintainer's decision: the chat never scrolls on its own while a reply streams. The alternative was a follow that glided to the end on every landed block, limited by stops at the reply's start and the end of the prompt and switched by a setting. A follow, however smooth, moves text under the reader, and each stop left a case where the viewport still moved or the pill stayed up over a reader on the end. Anchoring the sent prompt at the top makes room for the reply in advance, so a turn whose work stays folded and whose answer fits needs no scroll at all, and a longer one is read at the reader's own pace. The only glide left is the mobile keyboard's.

### Why a jump ends in a slide and not an animated scroll

Placed in one write, the transcript was replaced in a single frame and read as the chat being wiped. A scroll animated over the whole distance ran together with the prompt's entrance and the first streamed rows and dropped frames: every step is a scroll event, a window pass and layout on the main thread. The slide is one transform animation on the list node, started after the write, so the compositor draws it and the main thread does nothing per frame; rows that mount during it lay out as usual and cannot stall it. It covers at most 240 px or a third of the viewport, whichever is less, and no more than the jump itself, in the jump's direction, so the reader sees the end of the previous turn leave upward. It is skipped under reduced motion.

While it runs, rectangles read from the list are off by the remaining translation. Differences between two rows are unaffected. The translation also lengthens the scroll range, so the hold of an anchored turn waits until the slide ends: held against that temporary end, the viewport scrolled past the prompt it had just placed. A gesture cancels the slide (`stopJumpSlide` in `onManualNavigation`) before the list takes its size anchor, which is read from those rectangles. The animation is on the list node, not on its parent: the parent's inline transform is the list's deferred touch correction.

### Why the spacer subtracts the composer's reserve in CSS

The footer ends with the reserve for the floating composer, whose height follows the composer's (`--chat-tail-reserve` on the timeline root, the one reader of the composer's insets). The spacer once subtracted the footer's measured height and was rewritten a frame after it changed. Sending a prompt of several lines shrinks the composer: for that frame the scroll range was shorter than the anchored position, the browser clamped the viewport, and with the hold waiting for the slide the prompt stopped about 70 px short of its place and snapped there 300 ms later. Subtracted in CSS, the reserve and the spacer change in the same layout. The rest of the footer (an error notice, forms shown in the chat) is still measured, and the hold runs once more when the slide ends.

### Why a release tells the list at once

The list keeps the reader's row in place only once the end is released, and it learned of a release from a prop, one render later. The rows that changed size in between (the previous answer cut into rows, shells built in idle time) moved the text, and the anchor taken afterwards made the shift permanent: a wheel up from the end skipped several messages, and a turn outgrowing its space two seconds after a send moved the chat by up to two screens. A gesture and `releaseFollowAtStop` call the list's `releaseEnd`, which takes the anchor then.

### Why the answer anchor is a marked row and not a pixel offset

The answered page or card collapses to its summary after the click, so an offset recorded at the click is stale by the next layout. The mark stays on the row, and every pass reads that row's bottom again (`syncTurnAnchor`), so the anchor follows the row as it shrinks and the spacer is sized from where the row ends now.

### Why the unread start is a row target and not a message link

The first unread reply can be a fold or an exchange line with no message row of its own, so the target names the row as well as a message. The entry effect still decides once, before it scrolls: it compares the row's position to the last row's bottom through the list's own offsets, subtracts the footer and tail reserve below that row from the band, and only then chooses between the unread start, the remembered position and the end, so an unread landing is never followed by a second scroll to the end.

### Why an answered card leaves a strip of itself in view

An answer has no user bubble. Anchored at the very top like a sent prompt, the viewport showed nothing until the first row of the continuation arrived, and the chat looked emptied. The last 96 px of the answered card stay above the space, so the reader sees what they answered and where the reply will appear.

## Connected scroll work

Effect cleanup cancels the pending anchor, page-reveal and end-arrival frames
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
- **The gap under an answer belongs to the turn, not to the answer.** The 8 px between an answer and the row after it is the bottom padding of the turn's last row (`gapBelow` in `timelineRows.ts`), on every turn except one a hidden prompt continues, from the moment the turn is sent. It used to be the bottom padding of the answer's last step, and the last step changes while a turn runs: Claude opens a step's text block empty and the first paragraph is held until it ends (`lib/streamTextCommit.ts`), so a new step row added 8 px with nothing on screen and the sent message moved up; dropping it on such a row instead shrank the transcript by 8 px whenever a step after tool calls began, moving the whole chat down. Giving the gap only once a next row exists made the settled turn above a new prompt grow, and the list measured that a frame late: the sent message dropped 8 px for a frame. So the live turn carries it too, at the content's end, and so does a turn that got no answer. Lists without turns (the BTW panel) keep it under the answer.

## Measuring

Scroll measurements from a background or occluded tab lie: such a tab runs about one frame per 500 ms. Measure with a headless CDP probe that logs `scrollTop`, the maximum and the last row's bottom per frame (see `scripts/perf/DOCUMENTATION.md`, "Running An Isolated Copy"); a resize fix holds when `scrollTop` equals the maximum on every logged frame. For streaming cost, `profile:session` compares builds.

The mobile keyboard side (`keyboardFollowGlide.ts`) is documented with the composer: `components/chat/composer/DOCUMENTATION.md`, "Mobile".
