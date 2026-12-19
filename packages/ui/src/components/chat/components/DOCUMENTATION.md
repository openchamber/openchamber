# Chat turn controls

## Ownership

This module owns turn headers, activity-fold presentation and motion, prompt navigation, and the scroll-to-bottom pill. [Turn projection](../lib/turns/DOCUMENTATION.md) owns row construction and final-answer selection. [Chat scroll](../lib/scroll/DOCUMENTATION.md) owns viewport positioning, and [chat column](../column/DOCUMENTATION.md) owns session binding and placement around the composer.

## Invariants

- The prompt header alone names the turn in the DOM and supplies its sticky row. The fold's header is a list row of its own (`engine/native/rows/turnFold.ts`), and the work it opens and the final answer are separate rows.
- Final-answer identity comes from the projected rows. Live parts can finish an answer before the turn record supplies its row, so independently detecting completion here can fold content before an answer row exists.
- Shown pages remain visible through folding, including turns that end without an answer. A page is drawn once, in the row of the message that made it; [turn projection](../lib/turns/DOCUMENTATION.md) decides which rows stay out of the fold.
- Expanding the fold keeps its header at the reader's click position.
- The sticky header's fade stays inside the user row's reserved gap so it cannot wash over following assistant content. The page and header background tokens agree; the desktop fade fits the 44 px reply gap and leaves 8 px of solid background below the bubble, while the mobile fade clears the always-visible actions.
- Mobile sticky-header spacing lets taps reach content underneath the gap. Header data variants restyle the user row so changing the sticky setting rerenders turns without rerendering every message.
- Pinned navigators leave the main chat's shortcut state unchanged. An open navigator retains browsing history because loading earlier prompts can otherwise trigger trimming while the reader uses the list.
- Opening the navigator centers the current prompt once. Later active-prompt updates leave the open list stationary, and prepending history preserves the previous first row's screen position and the highlighted prompt.
- Above 20 prompts the panel pins a search field at its top. It filters on the full prompt text (not the truncated preview), and rows, the highlight, and the active prompt all index the filtered list while a query is live; the highlight sits on the first match, and the keystroke handler repeats the filter once to place it — a bounded duplicate of the memo's scan. While the field holds focus it is the combobox that owns navigation, carrying the active-descendant pointer and controlling the listbox; it takes the arrow keys and Ctrl+N/P like the list, and ignores keys during IME composition so the Enter that confirms composed text selects nothing. Loading earlier prompts keeps the highlight on the same prompt when it still matches. The query clears on every close, whoever caused it. Below the threshold the effective query is empty, so a hidden field can never leave the list filtered.
- Navigator row offsets are relative to its positioned list. Keyboard movement scrolls that list directly because `scrollIntoView` can also move the chat; loading earlier prompts preserves focus within the panel.
- Picking a prompt suppresses hover reopening until the pointer leaves the corner. Pointer departure leaves a keyboard-opened panel available until selection, Escape, or focus leaving the panel; focus moving between the search field and the list stays inside it.
- The navigator overlay lets pointer events through outside its indicator and panel so unused navigation space cannot block the transcript.
- The scroll pill shares the composer's input column and replaces the hidden status row away from the live edge. Its background-work action remains a sibling of the scroll button so the actions remain separate buttons, and both status presentations share the action label and shortcut.
- Under the animated indicators setting the working label in the status row and in the scroll pill shimmers and is followed by the session's elapsed time (`WorkingPillTimer`, a thin leaf over `SessionActivityDuration`, so it adds no clock of its own). With the setting off the leaf renders nothing and both presentations stay as they were. In the status row the timer is a sibling of the placeholder, outside its `role="status"` region, so a number that changes every second is never announced. The status row sits inside `PauseClock`, so its timer stops while the reader is scrolled away; the scroll pill is the presentation shown then, so its timer keeps running. While a permission waits for an answer, the status row keeps its label still and drops the timer: nothing is working. Both presentations stop with the transcript when the chat leaves the screen (`ChatContainer`'s `onScreen`: a page or a mobile workspace covers it, or the document is hidden).
- The pill's desktop height includes its border and matches the 28 px status row. Minimum height permits the mobile 36 px touch-target floor to grow the pill, and the flexible arrow container keeps a bare widened button's icon centered. The status label keeps a 20 px line box because truncation at 16 px clips tall font descenders.

## Decisions

### Why parse activity diffs after settling and not during streaming

The activity report appears only after the turn settles, so diff parsing stays off token-frequency updates. Later authoritative tool metadata can refine the settled report.

### Why collapse immediately and not animate row heights

The virtualized list preserves the reader's position when rows above change size. Immediate collapse leaves that positioning to the list.

### Why use a fixed navigator glyph and not scale it with prompt count

A bounded tick indicator gives approximate session position while the panel owns prompt selection. Its footprint stays stable as history grows, and a hover delay avoids opening it when the pointer merely crosses the corner.

### Why give the navigator an opaque backing and not blur

The backing keeps transcript text from crossing through the ticks. Blur would redraw as content streams beneath the indicator.

### Why filter over the full text and show plain previews, not snippets

The row is a jump target, not a reading surface: it is one truncated line whose title tooltip already carries the full text, and the timeline dialog remains the place that shows matched snippets. A snippet would also require exporting the timeline's private helper. Filtering still reads the full prompt text so a match past the 160-character preview is found and its row is selectable.

### Why the input appears only above 20 prompts

Below that count the whole list fits one screen of scanning, so the field would cost a row of height and a keyboard-open focus target for no benefit. The named constant makes the cutoff greppable, and forcing the effective query empty while the field is hidden keeps a stale query from filtering the list when the loaded window shrinks below the threshold.

### Why hover-open never focuses the input

Hovering is a pointer gesture; stealing focus would interrupt wherever the user was typing. Only the keyboard-open path, which is itself a keyboard gesture, moves focus into the field.

### Why mirror status text and not reuse status-row animation

The scroll pill keeps a compact one-line status presentation because the status row's animation machinery does not fit its 28 px height. Its label takes the shimmer through the shared `ShimmerText` leaf and nothing else from the status row.

### Why tie the pill timer to the animated indicators setting

The setting already decides whether the working surfaces move, and it is off by default. Showing the elapsed time with it leaves the default pill and its width as they were, where an unconditional timer would widen every working pill for everyone. The sidebar rows keep their own timer rule.

### Why delay the background-work tooltip and not show it immediately

The button sits beside status text the reader follows while the agent works. The delay keeps passing pointer movement from covering that text with a tooltip.
