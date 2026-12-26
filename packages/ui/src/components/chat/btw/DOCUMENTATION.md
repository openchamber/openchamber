# BTW panel

## Ownership

This module owns the `/btw` peek panel, its composer dock priority, and its parent-scoped live identity. Session creation, promotion, deletion, and inherited-history filtering belong to `@/lib/btw`; transient panel state belongs to `useBtwStore`. The transcript body is the shared `MessageList`; this module owns only the fork tail, the footer cards and the body height.

## Invariants

- The main composer is also the BTW input. The panel docks above it on desktop and mobile and leaves it uncovered.
- Messages in the peek panel keep their text actions: copy for the prompt and the answer, Save as snippet on the prompt, and the answer's image export. The final answer keeps the turn footer with its model, agent, duration and changed-file facts; its menu keeps only actions that belong to the message itself. While the panel shows its sheet, a completed prompt and answer with text also offer Forward to main chat. Actions that target the parent transcript or the hidden fork stay out: copy link, fork and start a new session, context pin, rewind and guest actions. Selection mode is available in the panel as well, bound to the fork session; its bar carries Forward to main chat next to the export buttons. A prompt with no text keeps its reserved bottom gap.
- Forward to main chat copies the message as plain text into a `chat-quote` draft in the parent session's composer bucket, keeping whether the source was the user's question or the AI answer, then collapses the panel and focuses the composer. It never sends. The draft uses the parent's directory, not the fork's, and is refused without collapsing when the draft store reports no room. The forward text drops context parts from a prompt and joins an answer's text parts; a pending, cached or empty message offers no action. The panel header's Forward all to main chat button forwards every completed prompt and answer in the shown tail the same way, in order; it is shown only while the sheet is expanded and disabled until a forwardable message exists and the parent column resolves. Batch forwarding from the selection bar writes one draft per selected unit in order, collapses the panel, ends the selection and focuses the composer; if the draft store has no room, the drafts already added are removed and the panel stays open. Escape ends the selection before it can exit the panel.
- Panel identity comes from the parent's authoritative metadata and requires the linked fork to exist in the live stores. Deletion from another client or the sidebar removes the panel without separate deletion tracking. The fork's directory can be server-canonicalized.
- Live data uses the fork's identity, and the transcript shows only messages after its inherited-history boundary. That tail is rendered through the shared `MessageList`, so the turn projection, activity fold, row window and live tail are the main chat's, not a panel copy.
- Collapse returns the composer to the parent while the fork continues running. Promotion makes the fork a normal session and navigates to it. Destruction leaves the parent conversation untouched.
- A collapsed panel yields the dock to a parent permission or question so the parent cannot wait on an invisible request.
- Composer and popup Escape handlers have priority. The panel owner decides whether exiting cancels or collapses.
- The working indicator keeps its row reserved to prevent a line-height layout shift. Its clock pauses while the row is invisible because the mounted clock otherwise continues stepping.
- The session error notice remains available when a turn fails before producing an assistant reply, so a lone question still has a visible failure explanation.

## Decisions

### Why primitive subscriptions and memoization and not whole-session updates

Live session readers return primitives, and the panel-state object keeps its identity until a field changes. Status and timestamp updates arrive throughout a turn without changing the BTW link; the memoized panel also avoids rerendering for composer keystrokes because it does not depend on draft text.

### Why the last conversation message and not the last record

Plumbing roles can trail an assistant message. Working-state completion follows the last conversation message so those records cannot hide an incomplete assistant turn.

### Why the shared MessageList and not a per-panel transcript

Rendering each tail message through `ChatMessage` skipped the main chat's turn projection: no phase group lines, no fold header, no row window, and the Activity setting never applied here. A per-panel copy would drift from every later change to the turn projection and activity view.

The shared `MessageList` already owns the turn projection, the row window, the fold and the live tail. The panel supplies the tail records, the footer cards and the body height.

### Who follows the answer

The panel owns following (`hooks/useBtwTranscriptFollow.ts`); the transcript engine only reports content growth and keeps a released reader's position. Following hooks the engine's total-size listeners, not row changes alone: streamed text grows the live tail without adding a row, and footer cards grow below the rows. Growth never releases following. Only the reader does: scrolling up, or opening a folded row while the panel overflows. Returning to the end resumes it.

### Why one scroller with the overlay scrollbar

The transcript's own scroller is the only scroller in the panel; a wrapper scroller would fight the engine's window and anchoring. The panel keeps the overlay scrollbar and edge fades the panel had before it moved to `MessageList`, attached to that scroller, so crossing the overflow threshold does not shift the text. The body is a flex column whose scroller shrinks, so the frame's measured maximum reaches the scroller and the last row and footer cards stay reachable inside the frame. The body carries `data-selection-menu-boundary` so the text selection menu still clamps and hides within the panel.

### Why measured mobile room and not a viewport-height cap

The on-screen keyboard raises the composer anchor, so a viewport-height cap can push the panel under the app header. The frame's max height is the measured room above the anchor, bounded by the lowest strip above the transcript when one is on screen (the lead digest row, the phone's pinned row) and by the app header otherwise; it only tightens the scroll body's `min(55vh, 520px)` cap. The scroll body has no minimum height: when room runs short it shrinks first, and when even the header has no room the frame clips from the bottom, so the close button's top stays below the digest instead of sliding under it (the digest stacks above the composer slot). Resize observers on the transcript and the composer slot keep that bound current: the panel is memoized, so a strip that appears after mount or a draft that grows the floating composer does not re-render it. A strip takes its height from the transcript, so the transcript's observer sees it come and go.

The frame's bottom stays anchored as the cap changes. The height clamp subtracts the distance to the body bottom measured while the body still had height. The spacer below the body keeps its height while the transcript shrinks. At zero height the body's own bottom moves with the cap; reading that edge directly can recalculate the cap indefinitely and crash the chat.

### Why separate keyed panels and not one changing frame

Separate keyed stages and collapsed/expanded panels allow cross-fades. Exit propagation lets the whole sheet's exit reach whichever panel is visible.
