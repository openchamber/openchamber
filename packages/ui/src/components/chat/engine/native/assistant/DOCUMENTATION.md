# Native assistant message

## Ownership

The native row owns the message and answer wrappers, slice attributes, live
reply text, reasoning disclosure, tool ordering, final activity, session notices, error content,
attachment tiles, footer layout, and changed-file pills. The row input carries the timeline's slice and activity
state. The native timeline notice view handles notices outside assistant
messages. The native fold passes its trimming and hoisting state to the
assistant view.

React mounts selection menus and checkboxes, expanded reasoning bodies,
expanded notice details, shown cards, attachment thumbnails, and
provider logos that require an authenticated image load. The action buttons
and footer facts are native. Menus, the touch action sheet and dialogs use
React primitives in list overlays. Tool bodies, attachments, and Markdown
send preview requests through the message's list overlay.

## Invariants

- A live part shows completed blocks (`lib/streamTextCommit.ts`) and checks
  for a newly completed one at most once per animation frame; its first block
  paints at once, because the turn's work folds when it exists (`lib/turns`)
  and the text lands with it. A block that lands while the part is on screen
  does not appear at its full height: the part grows from its old height to
  the new one on the row spring (`HeightMotion`, 0.32 s, its bottom edge
  feathered), and blocks landing meanwhile extend the same motion. A part
  whose text was still invisible when it entered (a hosted model that waits
  seconds for its first token) grows from nothing when its first text shows:
  the motion its row slot started ran out at zero height while it waited, and
  the text then landed in one frame and threw the following transcript up. The end
  follow pins the scroll to the end each frame, so the transcript rises with
  the growing part (`lib/scroll`, *Why the follow pins and the content
  moves*). While a selection touches the part, it does not repaint (a
  repaint rebuilds the last block and would drop the selection); the
  selection ending paints what arrived meanwhile. Its displayed source does
  not get shorter before settlement. A part end, message finish, or completed
  phase releases the full text immediately, growing the same way. A slice
  boundary change resets the view to the new range.
- Stable part keys keep text, tool rows, and their disclosure state in place.
  Plain token growth does not write outside the streaming text part. Expanded
  reasoning uses its own 100 ms body throttle, shared with the React renderer.
- An explicit reasoning choice outlasts live auto-expansion while the part is
  built. Search opens the matching message's reasoning once per request, including
  a request that was already active when the part was built. Clearing search
  leaves it open.
- The answer selection mark is a direct child of the export source; the
  selection tint and export code look for that relationship.
- The row draws every part of its slice; which messages and slices get a row
  is the row build's decision (`lib/turns/timelineRows.ts`). The native
  expanded-tools cache restores each tool's own open state.
- A cached assistant answer keeps the same action availability as a loaded
  assistant answer. The pending-steer and cached history action restrictions
  belong to prompt rows.
- Error disclosures use row-local state, as in the React message. Long text
  expands for the exact error string. Response details stay open when their
  body changes and reset when the response disappears.
- The attachment grid appears on the last slice. A refreshed file part with
  the same id and attachment data keeps its tile, focus and thumbnail state.

## Decisions

### Why action state comes from the transcript environment

Pin state, guest actions, project eligibility, selection scope and read-aloud
state are read once for the list. Direct listeners handle the buttons and keep
pending and copied feedback on the row that started the action. The action
strip mounts no idle island. The existing selection-menu island remains until
selection ownership moves to the list.

The native triggers keep the React classes, ARIA and slot names. The list
tooltip uses `data-row-tooltip` in place of Base UI's trigger IDs and marker.
It uses the list's shared offset and pointer/focus policy. The same sheet
action builder supplies both renderers, so the native trigger can open the
existing sheet and menu primitives only when requested.

A peek row's Forward to main chat action reaches the native views through
`btwForward` on the native user and assistant environments, since native rows
cannot read React context directly. The React message body and native row both
hide the action when no forward provider is present, so parity holds on every
surface.

### Why most model marks are native

The native footer draws bundled and custom marks directly. It subscribes to
`providerLogoCache` for decoded remote marks, so rows share the React renderer's
retry and recovery work without mounting an island. Uploaded and guest marks
keep `ProviderLogo` for its runtime asset loader, object URL lifetime and
fallback behavior. Both renderers refit facts when text, size or fonts change.

### Why some island hosts use `display: contents`

The engine needs a stable portal target for a component that owns its root
element, such as a reasoning body, a page, an attachment
thumbnail. These hosts add no layout box.
Selection checkboxes can render directly into their native containers.

### Why changed-file pills keep browser titles

The React pills show their full path through the browser's `title`, interactive
or not, and only the +N overflow has a styled tooltip; the native pills keep
exactly that, so the footer looks the same. The overflow keeps one native
button through expand and collapse, carries its label in `data-row-tooltip`
for the list tooltip, and scrolls the focused button into view after collapse,
matching the React footer.

### Why only expanded session notice details mount React

Plain lines, repository links, and disclosure headers are native. The assistant
environment supplies the repository matcher and the chat link opener so notice
links follow provider terminology and the same effective-directory routing as
the React notice. Opening details mounts the shared measured scroller and its
Markdown body. The body stays mounted through the closing animation, then the
row drops the island. The header stays in place, including keyboard focus.
`SessionNoticeBlock` remains the parity oracle and the timeline notice caller
continues to use it until that caller is ported.

### Why error scrollbars mount only for expanded content

The long-error preview has no height cap. It keeps the scroller's gutter and
hidden thumb markup without mounting an observer. Expanded text and an open
response body keep the shared measured scrollbar for scrolling and dragging.
The disclosure buttons and the text remain native throughout.

### Why only the expanded reasoning body mounts React

The native header uses the same summary, ARIA and shared busy-dot clock as the
React header. The body needs `ScrollableOverlay`, height motion and stream
following, so both renderers share it. The native island stays through the
200 ms closing motion, then unmounts. Unlike the React transcript, a folded
live trace does not keep a hidden Markdown body mounted. Reopening a live
trace starts with the latest text and restores the reader's scroll position
when they had left the end.

### Why there is no assistant header element

The current React assistant body does not render a header. The native view
keeps the model, provider, and agent display values sticky for the footer.

A footer that appears on a message already drawn (the turn ends while it is
on screen) grows in on the row spring (`HeightMotion`) instead of landing at
full height, so the pinned end is not pushed by one jump. It moves inside a
temporary `flow-root` box that holds its margins, so the clip covers them
too, and is put back in place when it lands. A long answer is cut into slice
rows when it completes, so its footer lands in a slice row built in that same
pass: a drawn view that sees its message stop marks the message id
for its own list (`finishedOnScreen`, keyed by the list's island sink and
cleared in a microtask), and a view built in that pass
grows its footer too. A footer built with the row otherwise appears at once.

### Why only attachment thumbnails mount React

`StatusImage` keeps lazy loading, the shared loading blink, and localized
failure feedback. The image tile remains display-only, as in the React grid.
File buttons use the existing message overlay and keep the same preview
payload, including the fallback for other URL-backed files. Diagram and
tracker buttons still route through their existing actions.

File buttons carry `data-row-tooltip` for the list singleton. The attachment
parity test compares the rest of the DOM with the React grid and checks the
delegated labels separately. The singleton uses its list offset and supports
mouse and keyboard focus; the React triggers use a zero offset and also
support touch and pen long press.
