# Chat timeline

## Ownership

This module owns the transcript's projection glue, live-tail subscriptions and the navigation handle exposed by `MessageList`; the list and the row drawing belong to `../engine`. Turn projection and row construction belong to `../lib/turns`. Scroll intent, end-following and viewport persistence belong to `../lib/scroll` and the owning chat hooks. The [scroll documentation](../lib/scroll/DOCUMENTATION.md) describes their shared scroll contract.

## Invariants

- History and the live tail share one list on every surface. A separate small-list path remounts history when a prepend crosses its threshold.
- Rows keep their view when entering or leaving the live tail. A rebuild resets expansion state and leaves following rows misplaced by a transient height.
- While a reply streams, every row of the live turn receives the turn's new entry. A step row skips rendering when the props it would hand its message row compare equal under that row's own comparison and nothing else it draws changed (`turnMessageRows.ts`); the fold, the final answer, rows under the fold and prompts always render again. What a row derives from the whole turn is computed once per turn record and streaming message and shared by its rows. A new input to the message row's props needs the same in `messageRowInputs`, which the comparison and the renderer both use.
- A row's carrier is never reused for another row, because expanded tools and reveal animations hold row-local state.
- `useChatTimelineScroll` owns end-following. The list's automatic end-following stays disabled because concurrent writers compete against unsettled content lengths. The list keeps the reader's row in place through prepends always and through later size changes while end pinning is released; touch layouts defer size corrections until scrolling stops.
- Rows spanned by a selection stay built for the selection's lifetime. A sticky prompt leaves with its own turn, including when the next sticky prompt is further below.
- Scroll-container props expose presentation, focus and click handling only. The list retains ownership of scroll and layout callbacks. End-state callbacks report transitions so continuous scroll events do not propagate a callback every frame.
- Live parts overlay every assistant message in the tail, including completed steps whose base records can lag the part store. Otherwise a handoff to the next step can briefly unmount completed tool parts. The live entry is set during render before rows read it, and subscribers are notified after commit; only tail rows subscribe to this shared entry.
- The tail's rows are built from the live parts too, not from message records alone: a record lands after its call is on screen, and the call would first stand outside its group. Rows read only the parts' kinds and states (`liveRowParts.ts`), so streamed text does not rebuild them.
- History entries depend on the tail's stable first message so streaming updates do not recreate static entries. List-facing callback identities stay stable to avoid re-rendering every mounted row. A shell's height comes from the row's estimate, or a height measured in an earlier list while that estimate is unchanged.
- Duplicate messages retain the first occurrence's chronological position and the last occurrence's value, since prepended history can overlap newer live data.
- Activity expansion outlives the list so a restored reading position inside an open fold remains meaningful. Turn IDs are globally unique message IDs, so one bounded expansion cache serves every session.
- Navigation and anchor capture resolve only the list's own scroll container, including for retained hidden lists. Handle installation runs during layout so a parent's session-entry restore reaches the current list.
- A loaded reply can lack a row while its opening prompt remains in unloaded history. Navigation includes the live tail and maps folded messages to their fold or prompt. An anchor alignment (`alignViewportAnchor`) opens folds only when the anchor's row is not already in the row list: a message that already has a shown row (including a text slice after a closed activity group, as a completion notification's reply often is) aligns to that row and leaves its groups closed, while a message with no shown row opens its fold keys (`revealFoldedMessage`). Direct message scrolls (`scrollToMessageId`, used by quote reveal) still open folded Activity before aligning the source. Reasoning targets always reveal the reasoning block, including reasoning in the final assistant message. A report folded into a step (`readSessionReportPart`) keeps its own message id as a target: it maps to the step row whose slice holds it, or to its step's place and fold keys when no shown row holds it, and its inline row carries `data-folded-message-id`, which the handle finds when no row with `data-message-id` exists. A separate attribute keeps anchor capture and quote resolution, which read `data-message-id` as a message row, on the owning step.
- Anchors name a message slice when available and fall back to the message's first row if that slice disappears. Alignment reports `moved` after a scroll toward a potentially estimated position, `aligned` at the requested position or a clamped boundary, and `missing` when no row or container is available. `restoreViewportAnchor` accepts both available alignment states. `isHistoryVirtualized` remains available for callers that branch on it.
- Height estimates use the chat column's text content width and the layout's tool-line height. The fallback width calculation must track `.chat-message-column` in `typography.css`, and touch line heights must track the raised targets in `mobile.css`.

## Decisions

### Why navigation settles across frames and not in one scroll

Unmounted rows start at estimated offsets, and mounted targets can move when neighbours finish measuring. Navigation re-aligns until layout stabilizes within its frame limit and yields immediately to user input or a navigation-release event; scrolling an unmounted index is unanimated because a smooth scroll would finish at a stale estimate.

### Why the end fallback overshoots and not uses scrollHeight exactly

`scrollHeight` is integer-rounded while the true maximum can be fractional. Overshooting lets the browser clamp to the exact end.

### Why send animation is detected during render and not in an effect

A new user message needs its animation flag on its first render so it starts at zero opacity. An effect sets the flag after a visible frame and causes a flash.

### Why the variant comes from an early assistant step and not the prompt

The assistant message carries the variant used to run the turn. The first available assistant variant represents the selection shared by later steps and is available before the final answer exists.

### Why folds move a height and not rows

A fold's content is separate list rows, and the list wraps the ones that open
or leave in one box whose height springs (`engine/rowMotion.ts`). The rejected
alternative moved the rows instead: it compared row positions before and after
the change, slid the rows below with transforms and faded inert copies of the
closed rows in an overlay outside the scroller. The maintainer wants the
transcript to move like opencode-rune's, where a fold glides open and closed.
The motion is decided before the rows change: a toggle names its line, and a
group or turn that closes by itself is found by `RowsSnapshot` in
`getSnapshotBeforeUpdate`, the only point after the new rows are known and
before the list applies them.

### Why the nesting indent is an inherited property and not a descendant selector

A row that becomes nested while mounted changed only its wrapper's class, and
Chrome left the column inside at its old indent.

## Conversation Timeline actions

Each prompt in the Timeline dialog shows both rewind actions inline. Choosing
one stages that mode and closes the Timeline on success. The transcript's
subagent report puts both choices in one list at the rewind arrow.
