# Chat turn controls

## Ownership

This module owns turn headers, activity-fold presentation and motion, prompt navigation, and the scroll-to-bottom pill. [Turn projection](../lib/turns/DOCUMENTATION.md) owns row construction and final-answer selection. [Chat scroll](../lib/scroll/DOCUMENTATION.md) owns viewport positioning, and [chat column](../column/DOCUMENTATION.md) owns session binding and placement around the composer.

## Invariants

- The prompt header alone names the turn in the DOM and supplies its sticky row. The fold and final answer occupy separate list rows, so the fold's `aria-controls` includes both content IDs when an answer exists.
- Final-answer identity comes from the projected rows. Live parts can finish an answer before the turn record supplies its row, so independently detecting completion here can fold content before an answer row exists.
- Shown pages remain visible through folding, including turns that end without an answer. Hoisted pages suppress their original tool rows to avoid duplicates; the final answer's text stays in the answer. While work continues, steps after the last page remain below it, even when trimming removes the page's original message from the preview.
- The collapsed preview uses one latest-row window across the content above and below shown pages. Expanding the fold keeps its header at the reader's click position.
- The sticky header's fade stays inside the user row's reserved gap so it cannot wash over following assistant content. The page and header background tokens agree; the desktop fade fits the 44 px reply gap and leaves 8 px of solid background below the bubble, while the mobile fade clears the always-visible actions.
- Mobile sticky-header spacing lets taps reach content underneath the gap. Header data variants restyle the user row so changing the sticky setting rerenders turns without rerendering every message.
- Pinned navigators leave the main chat's shortcut state unchanged. An open navigator retains browsing history because loading earlier prompts can otherwise trigger trimming while the reader uses the list.
- Opening the navigator centers the current prompt once. Later active-prompt updates leave the open list stationary, and prepending history preserves the previous first row's screen position and the highlighted prompt.
- Navigator row offsets are relative to its positioned list. Keyboard movement scrolls that list directly because `scrollIntoView` can also move the chat; loading earlier prompts preserves list focus.
- Picking a prompt suppresses hover reopening until the pointer leaves the corner. Pointer departure leaves a keyboard-opened panel available until selection, Escape, or blur.
- The navigator overlay lets pointer events through outside its indicator and panel so unused navigation space cannot block the transcript.
- The scroll pill shares the composer's input column and replaces the hidden status row away from the live edge. Its background-work action remains a sibling of the scroll button so the actions remain separate buttons, and both status presentations share the action label and shortcut.
- The pill's desktop height includes its border and matches the 28 px status row. Minimum height permits the mobile 36 px touch-target floor to grow the pill, and the flexible arrow container keeps a bare widened button's icon centered. The status label keeps a 20 px line box because truncation at 16 px clips tall font descenders.

- The question card (`QuestionTurnHeader.tsx`) is the body of the message's own row (`ChatMessage`'s body slot): the row keeps the message's anchor, its error banner, its actions and its `model · duration` facts under the card, and the card takes the row's top gap rather than a reserve of its own. The card is the prompt bubble (`message/body/userBubbleStyle.ts`: radii with the tail at the inline end, padding, hairline) with the bubble's own fill. Its question rail, mark and option dots take the accent (`--primary`), as the dock's question icon and a quoted prompt's rail do, so the card reads as a question without a status tint. A pinned row passes taps through outside the card. The batch's bar stays the disclosure it was pressed as: `aria-expanded` follows the card it opens, and the card's Show less closes it, so whichever control closes it reports the same state. The opened card is drawn in the row under the bar, held open there rather than in the bar's overlay: an absolute card does not grow the row the list measures, so the reply below sat over the card and hid Show less, while the row's own flow grows to the card and the list measures it. The bar keeps the row's top inset in both states, so pressing it does not move it down and uncover a strip of transcript above. Focus moves to the card's Show less when the bar opens and back to the bar when it closes. The sticky prompt and the question card share one background (`stickyHeaderBackground.ts`).
- Every card has one shape, whatever the number of questions: each question is a line with the question mark icon (`data-context-icon="question"`, so it never reads as a collapsed quote) and its answer under it, each clamped to one line while collapsed. A collapsed card lists as many questions as fit in 15% of the screen's height and hides the rest behind "+N more" (`useRowsWithinScreenShare`), drawn outside the clipped list. Hidden rows stay laid out under a clipped list, so the next measure still sees them; a width change or a window resize measures again. Show more opens every question to its options at once, and to the header the call named above the question: a dot for a single-select question, a checkbox for a multi-select one, unchosen labels at `text-muted-foreground`, and a visually hidden "Chosen" on the chosen row, since the mark is a shape a screen reader cannot see. The header stays off the collapsed two-line shape. Every `dir="auto"` span carries `oc-ui-start-align`, so an answer in another script lines up with the interface.
- Each question shows its own state, not the call's (`unansweredQuestionState`): in an answered call, a question left blank reads "Not answered". Only when no question of an answered call has a readable answer does the card show the reply the tool returned.
- A closed fold's preview of a working turn draws the same card in step order (`FoldPreviewContext`, `preview`): without the column, the reserve or pinning, because the preview sits inside a message. It reads the same open state as the row.
- The prompt selector lists each prompt and then the answered questions it asked, as one flat run of rows for the keyboard and the screen reader when `listQuestionsInPromptSelector` is on. A question row jumps to its card's own transcript row (`holdQuestionRow` after the message scroll, which reveals any fold), a prompt row to its turn: a card after a preamble, or the second call of a message, sits below the message's start. The highlight follows a row id, so rows inserted above it (earlier prompts, a question that completes under an earlier prompt) leave it on the same row. The question and the answer are separate truncating lines, so a long question cannot hide the answer the row exists for. The current prompt carries the only fill; the row under the pointer or keyboard brightens.
- The timeline dialog draws the same flat run (`TimelineDialog.tsx`). Its search matches a prompt's text and the questions and answers its turn asked, and a prompt with no readable text keeps a row when its turn asked a question. Revert and fork stay on user prompts. A message the turn model does not place still scrolls into view on a question jump (`scrollToMessage` falls back to the list's message row). Load earlier keeps the first visible row in place by its row id (`data-timeline-row`), since every question of one call shares its message id.

## Decisions

### Why parse activity diffs after settling and not during streaming

The activity report appears only after the turn settles, so diff parsing stays off token-frequency updates. Later authoritative tool metadata can refine the settled report.

### Why collapse immediately and not animate row heights

The virtualized list preserves the reader's position when rows above change size. Immediate collapse leaves that positioning to the list.

### Why glide transforms and not layout positions

Transform-only motion replays rows moving upward without changing layout or scroll following. The last child supplies a growing, persistent anchor; relative rectangles cancel the shared running transform, and a disconnected anchor cannot establish a reliable movement delta.

### Why hold preview height and not follow every row shrink

Different row heights otherwise make an end-following reader alternate between moving down and being pulled up. The height floor leaves spare space below the latest row, grows before paint, resets after width changes, and releases shrinkage beyond 96 px so a departing large row cannot leave hundreds of empty pixels.

### Why use a fixed navigator glyph and not scale it with prompt count

A bounded tick indicator gives approximate session position while the panel owns prompt selection. Its footprint stays stable as history grows, and a hover delay avoids opening it when the pointer merely crosses the corner.

### Why give the navigator an opaque backing and not blur

The backing keeps transcript text from crossing through the ticks. Blur would redraw as content streams beneath the indicator.

### Why mirror status text and not reuse status-row animation

The scroll pill keeps a compact one-line status presentation because the status row's animation machinery does not fit its 28 px height.

### Why delay the background-work tooltip and not show it immediately

The button sits beside status text the reader follows while the agent works. The delay keeps passing pointer movement from covering that text with a tooltip.
